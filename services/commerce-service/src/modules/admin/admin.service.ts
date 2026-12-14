import { query } from '../../config/database.js';
import { adminRepository } from './admin.repository.js';
import {
  assertAdminCanDeleteUser,
  assertAdminCanModifyUserRole,
  resolveNextUserStatusOnAdminUpdate,
} from './admin.rbac.js';
import { AppError, ErrorCode } from '@fitvision3d/service-kit';
import { notifyShopReviewed } from '../commerce/notification.helper.js';

export const adminService = {
  async getDashboardStats() {
    return await adminRepository.getStats();
  },

  async getAllStores() {
    return await adminRepository.getAllShops();
  },

  async approveStore(storeId: string, adminUserId?: string) {
    const shop = await adminRepository.approveShop(storeId, adminUserId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ cửa hàng để duyệt.');
    }

    await adminRepository.logAction({
      userId: adminUserId,
      actionType: 'STORE_APPROVED',
      executionTimeMs: 12,
    });

    void notifyShopReviewed(shop, 'APPROVED').catch(() => undefined);

    return shop;
  },

  async rejectStore(storeId: string, reason: string, adminUserId?: string) {
    if (!reason || reason.trim().length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Vui lòng cung cấp lý do từ chối hồ sơ.');
    }

    const shop = await adminRepository.rejectShop(storeId, reason.trim(), adminUserId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ cửa hàng để từ chối.');
    }

    await adminRepository.logAction({
      userId: adminUserId,
      actionType: 'STORE_REJECTED',
      executionTimeMs: 15,
    });

    void notifyShopReviewed(shop, 'REJECTED', reason.trim()).catch(() => undefined);

    return shop;
  },

  async suspendStore(storeId: string, reason: string, adminUserId?: string) {
    if (!reason || reason.trim().length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Vui lòng cung cấp lý do tạm đình chỉ cửa hàng.');
    }
    const shop = await adminRepository.suspendShop(storeId, reason.trim(), adminUserId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy cửa hàng để tạm đình chỉ.');
    }
    await adminRepository.logAction({
      userId: adminUserId,
      actionType: 'STORE_SUSPENDED',
      executionTimeMs: 15,
    });
    return shop;
  },

  async toggleShopMall(shopId: string, isMall: boolean, adminUserId?: string) {
    const shop = await adminRepository.setShopMall(shopId, isMall);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy cửa hàng để cập nhật trạng thái Mall.');
    }
    await adminRepository.logAction({
      userId: adminUserId,
      actionType: isMall ? 'STORE_MALL_GRANTED' : 'STORE_MALL_REVOKED',
      executionTimeMs: 10,
    });
    return shop;
  },

  async getAllUsers() {
    return await adminRepository.getAllUsers();
  },

  async updateUserStatus(userId: string, status: string, adminUserId?: string) {
    // Bảo vệ tài khoản ADMIN & chống bypass PENDING_VERIFY / PENDING_APPROVAL -> LOCKED -> ACTIVE
    const all = await adminRepository.getAllUsers();
    const target = all.find((u) => u.id === userId);
    const effectiveStatus = resolveNextUserStatusOnAdminUpdate(target, status, adminUserId);

    const updated = await adminRepository.updateUserStatus(userId, effectiveStatus);
    if (!updated) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng.');
    }

    // Cascade: Locking or banning a SHOP_OWNER suspends their active storefront in commerce.shops
    if ((effectiveStatus === 'LOCKED' || effectiveStatus === 'BANNED') && target?.role === 'SHOP_OWNER') {
      await query(
        `UPDATE shops
         SET status = 'SUSPENDED', updated_at = NOW()
         WHERE owner_id = $1::uuid AND status = 'APPROVED'`,
        [userId]
      ).catch(() => undefined);
    }

    await adminRepository.logAction({
      userId: adminUserId,
      actionType: `USER_STATUS_${effectiveStatus}`,
      executionTimeMs: 8,
    });

    return updated;
  },

  async updateUserRole(userId: string, role: string, adminUserId?: string) {
    // Bảo vệ tài khoản ADMIN không bị tự thay đổi quyền hoặc hạ quyền lẫn nhau
    const all = await adminRepository.getAllUsers();
    const target = all.find((u) => u.id === userId);
    const normalizedRole = String(role || '').trim().toUpperCase();
    assertAdminCanModifyUserRole(target, normalizedRole, adminUserId);

    const updated = await adminRepository.updateUserRole(userId, normalizedRole);
    if (!updated) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng.');
    }

    await adminRepository.logAction({
      userId: adminUserId,
      actionType: `USER_ROLE_${normalizedRole}`,
      executionTimeMs: 9,
    });

    return updated;
  },

  async deleteUser(userId: string, adminUserId?: string) {
    const all = await adminRepository.getAllUsers();
    const target = all.find((u) => u.id === userId);
    assertAdminCanDeleteUser(target, adminUserId);

    // Chặn xóa chủ shop nếu gian hàng vẫn còn đơn đã thanh toán chưa hoàn tất hoặc tiền chưa giải ngân (fail-closed)
    if (target?.role === 'SHOP_OWNER') {
      const activeShopOrders = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM orders o
         INNER JOIN shops s ON s.id = o.shop_id
         WHERE s.owner_id = $1::uuid
           AND o.payment_status = 'paid'
           AND (
             o.status NOT IN ('completed', 'cancelled')
             OR COALESCE(o.payout_status, 'PENDING_DELIVERY') NOT IN ('PAID_OUT', 'EXCLUDED')
           )`,
        [userId]
      );
      if (Number(activeShopOrders[0]?.cnt || 0) > 0) {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Không thể xóa Chủ gian hàng đang có đơn hàng đã thanh toán chưa hoàn tất hoặc tiền ký quỹ chưa giải ngân. Hãy hoàn tất/giải ngân hoặc Khóa tài khoản trước.'
        );
      }

      // Cascade trước khi xóa tài khoản: ẩn toàn bộ sản phẩm & đình chỉ gian hàng để tránh shop/sản phẩm mồ côi
      await query(
        `UPDATE products
         SET is_hidden = TRUE, updated_at = NOW()
         WHERE shop_id IN (SELECT id FROM shops WHERE owner_id = $1::uuid)`,
        [userId]
      );
      await query(
        `UPDATE shops
         SET status = 'SUSPENDED', updated_at = NOW()
         WHERE owner_id = $1::uuid`,
        [userId]
      );
    }

    const deleted = await adminRepository.deleteUser(userId);
    if (!deleted) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy người dùng để xóa.');
    }

    await adminRepository.logAction({
      userId: adminUserId,
      actionType: 'USER_DELETED',
      executionTimeMs: 12,
    });

    return deleted;
  },

  async getAuditLogs(limit?: number) {
    return await adminRepository.getAuditLogs(limit || 50);
  },

  async getMyShop(ownerId: string) {
    return await adminRepository.getShopByOwnerId(ownerId);
  },

  async applyShop(ownerId: string, data: any) {
    const shop = await adminRepository.applyShop(ownerId, data);
    await adminRepository.logAction({
      userId: ownerId,
      actionType: 'STORE_KYC_RESUBMITTED',
      executionTimeMs: 14,
    });
    return shop;
  },

  async provisionShopForUser(targetUserId: string, payload: any, adminUserId?: string) {
    const result = await adminRepository.provisionShopForUser(targetUserId, payload, adminUserId);
    await adminRepository.logAction({
      userId: adminUserId,
      actionType: 'ADMIN_PROVISIONED_SHOP',
      executionTimeMs: 18,
    });
    return result;
  },
};

