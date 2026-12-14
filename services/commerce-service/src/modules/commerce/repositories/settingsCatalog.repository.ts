import { query } from '../../../config/database.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { AppError, ErrorCode } from '@fitvision3d/service-kit';
import {
  DEFAULT_PANT_SPECS,
  DEFAULT_TOP_SPECS,
  OFFER_COST_MAP,
  SHOP_MAX_PRODUCTS_QUOTA,
  assertShopAntiSpam,
  buildStableColorToken,
  isValidProductVideoUrl,
  isValidShopImageUrl,
  parseStockValue,
  resolveShopSizeSpec,
} from './commerce.shared.js';
import { calculateCouponDiscount } from '../payout.helpers.js';
import {
  assertVoucherApprovedAndActive,
  computeScopedVoucherSubtotal,
  type VoucherApprovalStatus,
  type VoucherCartItemInput,
} from '../voucher.helpers.js';
import { membershipRepository } from './membership.repository.js';
import { shopRepository } from './shop.repository.js';
import { resolveProductQuotaForTier, type ShopTier } from '../shopTier.helpers.js';
import { resolveProductEnglishFields } from '../productLocalization.helpers.js';
import { invalidateMaintenanceCache } from '../../../middlewares/maintenanceGuard.js';

export const settingsCatalogRepository = {
  async getSettings() {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `SELECT id, marquee_enabled, marquee_items_vi, marquee_items_en,
              hero_badge_vi, hero_title_vi, hero_highlight_vi,
              COALESCE(standard_shipping_fee_vnd, 30000) AS standard_shipping_fee_vnd,
              COALESCE(freeship_threshold_vnd, 1000000) AS freeship_threshold_vnd,
              COALESCE(return_window_days, 14) AS return_window_days,
              COALESCE(shop_max_products_quota, 50) AS shop_max_products_quota,
              COALESCE(tier_silver_min_spend, 2000000)::bigint AS tier_silver_min_spend,
              COALESCE(tier_gold_min_spend, 5000000)::bigint AS tier_gold_min_spend,
              COALESCE(tier_vip_min_spend, 15000000)::bigint AS tier_vip_min_spend,
              COALESCE(paypal_vnd_rate, 25400) AS paypal_vnd_rate,
              COALESCE(paypal_platform_fee_rate, 0.05)::float AS paypal_platform_fee_rate,
              COALESCE(paypal_hold_days, 0) AS paypal_hold_days,
              COALESCE(maintenance_mode, FALSE) AS maintenance_mode,
              COALESCE(maintenance_message_vi, 'Hệ thống FitVision 3D đang nâng cấp định kỳ để phục vụ bạn tốt hơn. Vui lòng quay lại sau ít phút!') AS maintenance_message_vi,
              COALESCE(maintenance_message_en, 'FitVision 3D is undergoing scheduled maintenance. Please check back in a few minutes!') AS maintenance_message_en,
              COALESCE(ai_measurement_enabled, TRUE) AS ai_measurement_enabled,
              updated_at
       FROM platform_settings WHERE id = 'default' LIMIT 1`
    );
    return rows[0] || null;
  },

  async saveSystemSettings(input: {
    standardShippingFeeVnd: number;
    freeshipThresholdVnd: number;
    returnWindowDays: number;
    shopMaxProductsQuota: number;
    tierSilverMinSpend: number;
    tierGoldMinSpend: number;
    tierVipMinSpend: number;
    paypalVndRate: number;
    paypalPlatformFeeRate: number;
    paypalHoldDays: number;
    maintenanceMode: boolean;
    maintenanceMessageVi: string;
    maintenanceMessageEn: string;
    aiMeasurementEnabled?: boolean;
  }) {
    await ensureCommerceTablesAndSeed();
    const fee = Math.round(Number(input.standardShippingFeeVnd));
    const freeship = Math.round(Number(input.freeshipThresholdVnd));
    const returnDays = Math.round(Number(input.returnWindowDays));
    const quota = Math.round(Number(input.shopMaxProductsQuota));
    const silver = Math.round(Number(input.tierSilverMinSpend));
    const gold = Math.round(Number(input.tierGoldMinSpend));
    const vip = Math.round(Number(input.tierVipMinSpend));
    const paypalRate = Math.round(Number(input.paypalVndRate));
    const paypalFeeRate = Number(input.paypalPlatformFeeRate);
    const paypalHoldDays = Math.round(Number(input.paypalHoldDays));

    if (!Number.isFinite(fee) || fee < 0 || fee > 500_000) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Phí giao hàng tiêu chuẩn phải từ 0₫ đến 500.000₫.');
    }
    if (!Number.isFinite(freeship) || freeship < 0 || freeship > 50_000_000) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Ngưỡng miễn phí vận chuyển không hợp lệ.');
    }
    if (!Number.isFinite(returnDays) || returnDays < 1 || returnDays > 90) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thời hạn đổi trả phải từ 1 đến 90 ngày.');
    }
    if (!Number.isFinite(quota) || quota < 1 || quota > 1000) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn mức sản phẩm mỗi Shop phải từ 1 đến 1.000.');
    }
    if (!Number.isFinite(silver) || !Number.isFinite(gold) || !Number.isFinite(vip) || silver < 0 || gold <= silver || vip <= gold) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Ngưỡng chi tiêu Hội viên phải tăng dần: Bạc < Vàng < VIP.');
    }
    if (!Number.isFinite(paypalRate) || paypalRate < 15_000 || paypalRate > 40_000) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Tỷ giá PayPal phải nằm trong khoảng 15.000 – 40.000 ₫/USD.');
    }
    if (!Number.isFinite(paypalFeeRate) || paypalFeeRate < 0 || paypalFeeRate > 0.3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Tỷ lệ hoa hồng sàn PayPal phải từ 0% đến 30%.');
    }
    if (!Number.isFinite(paypalHoldDays) || paypalHoldDays < 0 || paypalHoldDays > 30) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Số ngày tạm giữ ký quỹ PayPal phải từ 0 đến 30 ngày.');
    }

    const msgVi =
      String(input.maintenanceMessageVi || '').trim().slice(0, 500) ||
      'Hệ thống FitVision 3D đang nâng cấp định kỳ để phục vụ bạn tốt hơn. Vui lòng quay lại sau ít phút!';
    const msgEn =
      String(input.maintenanceMessageEn || '').trim().slice(0, 500) ||
      'FitVision 3D is undergoing scheduled maintenance. Please check back in a few minutes!';

    await query(
      `INSERT INTO platform_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING`
    );

    const rows = await query(
      `UPDATE platform_settings SET
         standard_shipping_fee_vnd = $1,
         freeship_threshold_vnd = $2,
         return_window_days = $3,
         shop_max_products_quota = $4,
         tier_silver_min_spend = $5,
         tier_gold_min_spend = $6,
         tier_vip_min_spend = $7,
         paypal_vnd_rate = $8,
         paypal_platform_fee_rate = $9,
         paypal_hold_days = $10,
         maintenance_mode = $11,
         maintenance_message_vi = $12,
         maintenance_message_en = $13,
         ai_measurement_enabled = $14,
         updated_at = NOW()
       WHERE id = 'default'
       RETURNING *`,
      [
        fee,
        freeship,
        returnDays,
        quota,
        silver,
        gold,
        vip,
        paypalRate,
        Number(paypalFeeRate.toFixed(4)),
        paypalHoldDays,
        Boolean(input.maintenanceMode),
        msgVi,
        msgEn,
        input.aiMeasurementEnabled !== undefined ? Boolean(input.aiMeasurementEnabled) : true,
      ]
    );
    invalidateMaintenanceCache();
    return rows[0];
  },

  async saveSettings(input: {
    marqueeEnabled: boolean;
    marqueeItemsVi: string[];
    marqueeItemsEn?: string[];
    heroBadgeVi: string;
    heroTitleVi: string;
    heroHighlightVi: string;
  }) {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `INSERT INTO platform_settings (
         id, marquee_enabled, marquee_items_vi, marquee_items_en,
         hero_badge_vi, hero_title_vi, hero_highlight_vi, updated_at
       ) VALUES ('default', $1, $2::jsonb, COALESCE($3::jsonb, '[]'::jsonb), $4, $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         marquee_enabled = EXCLUDED.marquee_enabled,
         marquee_items_vi = EXCLUDED.marquee_items_vi,
         marquee_items_en = CASE
           WHEN jsonb_array_length(EXCLUDED.marquee_items_en) > 0 THEN EXCLUDED.marquee_items_en
           ELSE platform_settings.marquee_items_en
         END,
         hero_badge_vi = EXCLUDED.hero_badge_vi,
         hero_title_vi = EXCLUDED.hero_title_vi,
         hero_highlight_vi = EXCLUDED.hero_highlight_vi,
         updated_at = NOW()
       RETURNING *`,
      [
        input.marqueeEnabled,
        JSON.stringify(input.marqueeItemsVi),
        input.marqueeItemsEn ? JSON.stringify(input.marqueeItemsEn) : '[]',
        input.heroBadgeVi,
        input.heroTitleVi,
        input.heroHighlightVi,
      ]
    );
    invalidateMaintenanceCache();
    return rows[0];
  },

  async listVouchers(options?: { onlyApproved?: boolean; shopId?: string }) {
    await ensureCommerceTablesAndSeed();
    const where: string[] = [];
    const params: any[] = [];
    if (options?.onlyApproved) {
      where.push(`COALESCE(approval_status, 'APPROVED') = 'APPROVED'`);
    }
    if (options?.shopId) {
      params.push(options.shopId);
      where.push(`shop_id = $${params.length}::uuid`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return query(
      `SELECT code, discount_type, discount_value, title_vi, title_en,
              sub_vi, sub_en, is_active, show_on_storefront,
              starts_at, expires_at,
              COALESCE(min_order_amount, 0) AS min_order_amount,
              max_discount_amount,
              usage_limit,
              COALESCE(used_count, 0) AS used_count,
              shop_id,
              shop_name,
              COALESCE(approval_status, 'APPROVED') AS approval_status,
              rejection_reason,
              reviewed_by,
              reviewed_at,
              created_at, updated_at
       FROM vouchers
       ${whereSql}
       ORDER BY
         CASE WHEN COALESCE(approval_status, 'APPROVED') = 'PENDING' THEN 0 ELSE 1 END ASC,
         created_at DESC`,
      params
    );
  },

  async createVoucher(v: {
    code: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    titleVi: string;
    titleEn: string;
    subVi: string;
    subEn: string;
    active: boolean;
    showOnStorefront: boolean;
    startsAt?: string | null;
    expiresAt?: string | null;
    minOrderAmount?: number;
    maxDiscountAmount?: number | null;
    usageLimit?: number | null;
    shopId?: string | null;
    shopName?: string | null;
    approvalStatus?: VoucherApprovalStatus;
  }) {
    await ensureCommerceTablesAndSeed();
    const cleanCode = v.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
    if (cleanCode.length < 3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã voucher phải có tối thiểu 3 ký tự (chữ và số).');
    }
    const cleanVal = Math.round(Number(v.discountValue));
    if (!Number.isFinite(cleanVal) || cleanVal <= 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giá trị giảm phải lớn hơn 0.');
    }
    if (v.discountType === 'percent' && cleanVal > 100) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Phần trăm giảm giá không được vượt quá 100%.');
    }
    const startsAt = v.startsAt ? new Date(v.startsAt) : null;
    const expiresAt = v.expiresAt ? new Date(v.expiresAt) : null;
    if (startsAt && Number.isNaN(startsAt.getTime())) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thời gian bắt đầu không hợp lệ.');
    }
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng không hợp lệ.');
    }
    if (startsAt && expiresAt && expiresAt <= startsAt) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng phải sau thời gian bắt đầu.');
    }
    const minOrderAmount = Math.max(0, Math.round(Number(v.minOrderAmount || 0)));
    const maxDiscountAmount =
      v.maxDiscountAmount !== undefined && v.maxDiscountAmount !== null && Number(v.maxDiscountAmount) > 0
        ? Math.round(Number(v.maxDiscountAmount))
        : null;
    const usageLimit =
      v.usageLimit !== undefined && v.usageLimit !== null && Number(v.usageLimit) > 0
        ? Math.round(Number(v.usageLimit))
        : null;
    const approvalStatus: VoucherApprovalStatus = v.approvalStatus || 'APPROVED';

    const rows = await query(
      `INSERT INTO vouchers (
         code, discount_type, discount_value, title_vi, title_en,
         sub_vi, sub_en, is_active, show_on_storefront,
         starts_at, expires_at, min_order_amount, max_discount_amount, usage_limit, used_count,
         shop_id, shop_name, approval_status, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 0, $15::uuid, $16, $17::varchar, NOW())
       RETURNING *`,
      [
        cleanCode,
        v.discountType,
        cleanVal,
        v.titleVi,
        v.titleEn,
        v.subVi,
        v.subEn,
        approvalStatus === 'APPROVED' ? v.active : false,
        approvalStatus === 'APPROVED' ? v.showOnStorefront : false,
        startsAt ? startsAt.toISOString() : null,
        expiresAt ? expiresAt.toISOString() : null,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit,
        v.shopId || null,
        v.shopName || null,
        approvalStatus,
      ]
    );
    invalidateMaintenanceCache();
    return rows[0];
  },

  async listShopVouchers(ownerId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query<{ id: string; shop_name: string; status: string }>(
      'SELECT id, shop_name, status FROM shops WHERE owner_id = $1::uuid LIMIT 1',
      [ownerId]
    );
    const shop = shopRows[0];
    if (!shop) return [];
    return settingsCatalogRepository.listVouchers({ shopId: String(shop.id) });
  },

  async createShopVoucher(
    ownerId: string,
    v: {
      code: string;
      discountType: 'fixed' | 'percent';
      discountValue: number;
      titleVi: string;
      titleEn: string;
      subVi: string;
      subEn: string;
      startsAt?: string | null;
      expiresAt?: string | null;
      minOrderAmount?: number;
      maxDiscountAmount?: number | null;
      usageLimit?: number | null;
    }
  ) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query<{ id: string; shop_name: string; status: string }>(
      'SELECT id, shop_name, status FROM shops WHERE owner_id = $1::uuid LIMIT 1',
      [ownerId]
    );
    const shop = shopRows[0];
    if (!shop || shop.status !== 'APPROVED') {
      throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Gian hàng chưa được phê duyệt để tạo mã giảm giá.');
    }
    return settingsCatalogRepository.createVoucher({
      ...v,
      active: false,
      showOnStorefront: false,
      shopId: String(shop.id),
      shopName: String(shop.shop_name),
      approvalStatus: 'PENDING',
    });
  },

  async updateShopVoucher(
    ownerId: string,
    code: string,
    patch: { is_active?: boolean; show_on_storefront?: boolean }
  ) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query<{ id: string; shop_name: string; status: string }>(
      'SELECT id, shop_name, status FROM shops WHERE owner_id = $1::uuid LIMIT 1',
      [ownerId]
    );
    const shop = shopRows[0];
    if (!shop || shop.status !== 'APPROVED') {
      throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Gian hàng chưa được phê duyệt.');
    }
    const existing = await query<{ code: string; approval_status: string; shop_id: string | null }>(
      `SELECT code, COALESCE(approval_status, 'APPROVED') AS approval_status, shop_id
       FROM vouchers
       WHERE UPPER(code) = UPPER($1) AND shop_id = $2::uuid
       LIMIT 1`,
      [code, shop.id]
    );
    if (existing.length === 0) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy mã giảm giá thuộc gian hàng của bạn.');
    }
    if (existing[0].approval_status !== 'APPROVED') {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Voucher chưa được Quản trị viên duyệt nên chưa thể bật/tắt hiển thị.'
      );
    }
    const rows = await query(
      `UPDATE vouchers SET
         is_active = COALESCE($3, is_active),
         show_on_storefront = COALESCE($4, show_on_storefront),
         updated_at = NOW()
       WHERE UPPER(code) = UPPER($1) AND shop_id = $2::uuid
       RETURNING *`,
      [code, shop.id, patch.is_active ?? null, patch.show_on_storefront ?? null]
    );
    return rows[0] || null;
  },

  async deleteShopVoucher(ownerId: string, code: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query<{ id: string; shop_name: string; status: string }>(
      'SELECT id, shop_name, status FROM shops WHERE owner_id = $1::uuid LIMIT 1',
      [ownerId]
    );
    const shop = shopRows[0];
    if (!shop) {
      throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Không tìm thấy gian hàng của bạn.');
    }
    const res = await query(
      `DELETE FROM vouchers WHERE UPPER(code) = UPPER($1) AND shop_id = $2::uuid RETURNING code`,
      [code, shop.id]
    );
    if (res.length === 0) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy mã giảm giá thuộc gian hàng của bạn.');
    }
  },

  async approveVoucher(code: string, adminUserId?: string) {
    await ensureCommerceTablesAndSeed();
    const reviewer = adminUserId && /^[0-9a-f-]{36}$/i.test(adminUserId) ? adminUserId : null;
    const rows = await query(
      `UPDATE vouchers SET
         approval_status = 'APPROVED',
         is_active = TRUE,
         show_on_storefront = TRUE,
         rejection_reason = NULL,
         reviewed_by = $2::uuid,
         reviewed_at = NOW(),
         updated_at = NOW()
       WHERE UPPER(code) = UPPER($1)
       RETURNING *`,
      [code, reviewer]
    );
    return rows[0] || null;
  },

  async rejectVoucher(code: string, reason: string, adminUserId?: string) {
    await ensureCommerceTablesAndSeed();
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập lý do từ chối voucher (tối thiểu 3 ký tự).');
    }
    const reviewer = adminUserId && /^[0-9a-f-]{36}$/i.test(adminUserId) ? adminUserId : null;
    const rows = await query(
      `UPDATE vouchers SET
         approval_status = 'REJECTED',
         is_active = FALSE,
         show_on_storefront = FALSE,
         rejection_reason = $2,
         reviewed_by = $3::uuid,
         reviewed_at = NOW(),
         updated_at = NOW()
       WHERE UPPER(code) = UPPER($1)
       RETURNING *`,
      [code, cleanReason, reviewer]
    );
    return rows[0] || null;
  },

  async updateVoucher(
    code: string,
    patch: {
      is_active?: boolean;
      show_on_storefront?: boolean;
      starts_at?: string | null;
      expires_at?: string | null;
      min_order_amount?: number;
      max_discount_amount?: number | null;
      usage_limit?: number | null;
    }
  ) {
    await ensureCommerceTablesAndSeed();
    const hasStartsAt = patch.starts_at !== undefined;
    const hasExpiresAt = patch.expires_at !== undefined;
    const hasMaxDiscount = patch.max_discount_amount !== undefined;
    const hasUsageLimit = patch.usage_limit !== undefined;

    if (hasStartsAt || hasExpiresAt) {
      const existingRows = await query<{ starts_at: string | null; expires_at: string | null }>(
        'SELECT starts_at, expires_at FROM vouchers WHERE code = $1 LIMIT 1',
        [code.toUpperCase()]
      );
      if (existingRows.length === 0) return null;
      const nextStart = hasStartsAt ? patch.starts_at : existingRows[0].starts_at;
      const nextEnd = hasExpiresAt ? patch.expires_at : existingRows[0].expires_at;
      const startDate = nextStart ? new Date(nextStart) : null;
      const endDate = nextEnd ? new Date(nextEnd) : null;
      if (startDate && Number.isNaN(startDate.getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thời gian bắt đầu không hợp lệ.');
      }
      if (endDate && Number.isNaN(endDate.getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng không hợp lệ.');
      }
      if (startDate && endDate && endDate <= startDate) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng phải sau thời gian bắt đầu.');
      }
    }

    const rows = await query(
      `UPDATE vouchers SET
         is_active = COALESCE($2, is_active),
         show_on_storefront = COALESCE($3, show_on_storefront),
         starts_at = CASE WHEN $4 THEN $5::timestamptz ELSE starts_at END,
         expires_at = CASE WHEN $6 THEN $7::timestamptz ELSE expires_at END,
         min_order_amount = COALESCE($8, min_order_amount),
         max_discount_amount = CASE WHEN $9 THEN $10::integer ELSE max_discount_amount END,
         usage_limit = CASE WHEN $11 THEN $12::integer ELSE usage_limit END,
         updated_at = NOW()
       WHERE code = $1
       RETURNING *`,
      [
        code.toUpperCase(),
        patch.is_active ?? null,
        patch.show_on_storefront ?? null,
        hasStartsAt,
        patch.starts_at || null,
        hasExpiresAt,
        patch.expires_at || null,
        patch.min_order_amount !== undefined ? Math.max(0, Math.round(Number(patch.min_order_amount) || 0)) : null,
        hasMaxDiscount,
        patch.max_discount_amount && Number(patch.max_discount_amount) > 0
          ? Math.round(Number(patch.max_discount_amount))
          : null,
        hasUsageLimit,
        patch.usage_limit && Number(patch.usage_limit) > 0 ? Math.round(Number(patch.usage_limit)) : null,
      ]
    );
    return rows[0] || null;
  },

  async validateVoucherForCheckout(params: {
    code: string;
    subtotalVnd: number;
    discountBaseSubtotalVnd?: number;
    userId?: string | null;
    items?: VoucherCartItemInput[];
  }) {
    await ensureCommerceTablesAndSeed();
    const cleanCode = String(params.code || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập mã giảm giá.');
    }
    const rows = await query<{
      code: string;
      discount_type: 'fixed' | 'percent';
      discount_value: number;
      title_vi: string;
      title_en: string;
      sub_vi: string;
      sub_en: string;
      is_active: boolean;
      show_on_storefront: boolean;
      starts_at: string | null;
      expires_at: string | null;
      min_order_amount: number;
      max_discount_amount: number | null;
      usage_limit: number | null;
      used_count: number;
      shop_id: string | null;
      shop_name: string | null;
      approval_status: string;
    }>(
      `SELECT code, discount_type, discount_value, title_vi, title_en, sub_vi, sub_en,
              is_active, show_on_storefront, starts_at, expires_at,
              COALESCE(min_order_amount, 0) AS min_order_amount,
              max_discount_amount, usage_limit, COALESCE(used_count, 0) AS used_count,
              shop_id, shop_name, COALESCE(approval_status, 'APPROVED') AS approval_status
       FROM vouchers
       WHERE UPPER(code) = UPPER($1)
       LIMIT 1`,
      [cleanCode]
    );
    const voucher = rows[0];
    assertVoucherApprovedAndActive(voucher, cleanCode);

    const now = Date.now();
    if (voucher.starts_at && new Date(voucher.starts_at).getTime() > now) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã "${cleanCode}" chưa đến thời gian áp dụng.`);
    }
    if (voucher.expires_at && new Date(voucher.expires_at).getTime() < now) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCode}" đã hết hạn sử dụng.`);
    }
    if (voucher.usage_limit !== null && Number(voucher.used_count || 0) >= Number(voucher.usage_limit)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCode}" đã hết lượt sử dụng.`);
    }

    const { eligibleSubtotalVnd, isShopScoped } = computeScopedVoucherSubtotal(
      voucher,
      params.items,
      params.subtotalVnd
    );

    const minOrder = Math.max(
      Number(voucher.min_order_amount || 0),
      cleanCode === 'FITVISION50' ? 600_000 : 0
    );
    if (minOrder > 0 && eligibleSubtotalVnd < minOrder) {
      const scopeHint = isShopScoped && voucher.shop_name ? ` thuộc gian hàng "${voucher.shop_name}"` : '';
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Mã ${cleanCode} yêu cầu giá trị sản phẩm${scopeHint} tối thiểu ${minOrder.toLocaleString('vi-VN')}₫.`
      );
    }

    const requiresMemberAuth = Boolean(OFFER_COST_MAP[cleanCode] || cleanCode === 'FITSILVER5');
    if (requiresMemberAuth && !params.userId) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Mã ưu đãi hội viên ${cleanCode} yêu cầu đăng nhập tài khoản để xác thực điều kiện áp dụng.`
      );
    }

    if (params.userId) {
      const wallet = await membershipRepository.getMembershipWallet(params.userId);
      if (OFFER_COST_MAP[cleanCode] && !wallet.unlockedCodes.includes(cleanCode)) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Mã ${cleanCode} cần đổi bằng FitPoints trong mục Hội Viên trước khi sử dụng.`
        );
      }
      if (cleanCode === 'FITSILVER5' && wallet.tierId === 'member') {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã FITSILVER5 chỉ áp dụng từ hạng Hội Viên Bạc trở lên.');
      }
    }

    const discountBase = isShopScoped
      ? eligibleSubtotalVnd
      : params.discountBaseSubtotalVnd !== undefined
        ? Math.max(0, Math.round(Number(params.discountBaseSubtotalVnd) || 0))
        : eligibleSubtotalVnd;
    const discountAmount = calculateCouponDiscount(
      discountBase,
      voucher.discount_type,
      Number(voucher.discount_value || 0),
      voucher.max_discount_amount
    );

    return {
      valid: true,
      voucher,
      discountAmount,
      eligibleSubtotalVnd,
      shopId: voucher.shop_id || null,
      shopName: voucher.shop_name || null,
      remainingUses:
        voucher.usage_limit !== null ? Math.max(0, Number(voucher.usage_limit) - Number(voucher.used_count || 0)) : null,
      checkedAt: new Date().toISOString(),
    };
  },

  async deleteVoucher(code: string) {
    await ensureCommerceTablesAndSeed();
    await query('DELETE FROM vouchers WHERE code = $1', [code.toUpperCase()]);
  },

  async listProducts(includeHidden = true) {
    await ensureCommerceTablesAndSeed();
    const whereClause = includeHidden ? '' : 'WHERE p.is_hidden = FALSE';
    const [products, stores] = await Promise.all([
      query<any>(
        `SELECT p.id, p.brand_name, p.shop_id, COALESCE(p.is_mall, FALSE) AS is_mall, p.name, p.name_en, p.slug, p.category, p.gender_target,
                p.price, p.sale_price,
                COALESCE(rev.avg_rating, 0)::float AS rating,
                COALESCE(rev.reviews_count, 0)::int AS reviews_count,
                COALESCE(sales.sold_count, 0)::int AS sold_count,
                p.fabric_material, p.fabric_material_en,
                p.stretch_type, p.image_url, p.secondary_image_url, p.video_url, p.description, p.description_en,
                p.is_bestseller, p.is_hidden, p.variants, p.created_at, p.updated_at
         FROM products p
         LEFT JOIN (
           SELECT product_id,
                  ROUND(AVG(rating)::numeric, 2)::float AS avg_rating,
                  COUNT(*)::int AS reviews_count
           FROM product_reviews
           GROUP BY product_id
         ) rev ON rev.product_id = p.id
         LEFT JOIN (
           SELECT el->'product'->>'id' AS product_id,
                  SUM(GREATEST(1, COALESCE((el->>'quantity')::int, 1))) AS sold_count
           FROM orders o,
                LATERAL jsonb_array_elements(o.items) AS el
           WHERE o.status <> 'cancelled'
             AND (o.payment_status = 'paid' OR o.status = 'completed')
           GROUP BY el->'product'->>'id'
         ) sales ON sales.product_id = p.id
         ${whereClause}
         ORDER BY p.created_at DESC, p.id ASC`
      ),
      shopRepository.listPublicStores().catch(() => [] as any[]),
    ]);

    const tierByShopId = new Map<string, ShopTier>();
    const tierByBrand = new Map<string, ShopTier>();
    for (const s of stores) {
      const tier: ShopTier = s?.reputation?.tier || (s?.is_mall ? 'MALL' : 'REGULAR');
      if (s?.id) tierByShopId.set(String(s.id), tier);
      if (s?.shop_name) tierByBrand.set(String(s.shop_name).trim().toLowerCase(), tier);
    }

    return products.map((p: any) => {
      const resolvedTier: ShopTier = p.is_mall
        ? 'MALL'
        : (p.shop_id && tierByShopId.get(String(p.shop_id))) ||
          tierByBrand.get(String(p.brand_name || '').trim().toLowerCase()) ||
          'REGULAR';
      return { ...p, shop_tier: resolvedTier };
    });
  },

  async moderateProduct(
    id: string,
    patch: { is_hidden: boolean }
  ) {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `UPDATE products SET
         is_hidden = $2,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *, rating::float`,
      [id, patch.is_hidden]
    );
    return rows[0] || null;
  },

  async createShopProduct(userId: string, payload: any) {
    const shop = await shopRepository.ensureShopForUser(userId);
    if (!shop) {
      throw new Error('Tài khoản chưa có quyền Chủ Shop hợp lệ.');
    }

    const name = String(payload.name || '').trim();
    const price = Number(payload.price);
    const salePrice = payload.salePrice ? Number(payload.salePrice) : null;
    if (name.length < 3) throw new Error('Tên sản phẩm phải có tối thiểu 3 ký tự.');
    if (!Number.isFinite(price) || price < 1_000) throw new Error('Giá bán phải tối thiểu 1.000₫.');
    if (salePrice !== null && (salePrice < 1_000 || salePrice >= price)) {
      throw new Error('Giá khuyến mãi phải từ 1.000₫ trở lên và thấp hơn giá gốc.');
    }

    const rawImg = String(payload.imageUrl || '').trim();
    if (rawImg && !isValidShopImageUrl(rawImg)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Ảnh đại diện sản phẩm không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).'
      );
    }
    const rawVideo = String(payload.videoUrl || '').trim();
    if (rawVideo && !isValidProductVideoUrl(rawVideo)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Định dạng hoặc dung lượng video không hợp lệ (chỉ hỗ trợ URL http/https hoặc video MP4/WebM tối đa 15MB).'
      );
    }

    assertShopAntiSpam(userId);

    const quotaRows = await query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM products WHERE shop_id = $1',
      [shop.id]
    );
    const platformSettings = await settingsCatalogRepository.getSettings();
    const baseQuota = Math.max(1, Number(platformSettings?.shop_max_products_quota ?? SHOP_MAX_PRODUCTS_QUOTA));
    const shopReputation = await shopRepository.computeShopReputation(shop.id, shop.shop_name, Boolean(shop.is_mall));
    const maxQuota = resolveProductQuotaForTier(baseQuota, shopReputation.tier);
    if (parseInt(quotaRows[0]?.cnt || '0', 10) >= maxQuota) {
      throw new Error(`Hạn mức tối đa cho hạng ${shopReputation.tier} là ${maxQuota} sản phẩm để đảm bảo chất lượng sàn.`);
    }

    const category = ['shirt', 'polo', 'pants', 'chinos', 'dress', 'blazer'].includes(payload.category)
      ? payload.category
      : 'shirt';
    const genderTarget = ['male', 'female', 'unisex'].includes(payload.genderTarget)
      ? payload.genderTarget
      : 'unisex';
    const isPants = category === 'pants' || category === 'chinos';
    const stockMap: Record<string, unknown> = payload.stockMap || {};

    const allowedSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
    const requestedSizes: string[] = Array.isArray(payload.sizes) && payload.sizes.length > 0
      ? payload.sizes.filter((s: string) => allowedSizes.includes(s))
      : ['S', 'M', 'L', 'XL'];
    const selectedSizes = requestedSizes.length > 0 ? requestedSizes : ['S', 'M', 'L', 'XL'];

    const fallbackImg =
      rawImg ||
      'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80';

    const rawColors: { colorName: string; colorHex: string; imageUrl?: string }[] =
      Array.isArray(payload.colorVariants) && payload.colorVariants.length > 0
        ? payload.colorVariants.slice(0, 6).map((c: any) => ({
            colorName: String(c?.colorName || 'Màu Tiêu Chuẩn').trim(),
            colorHex: String(c?.colorHex || '#1E293B').trim(),
            imageUrl: String(c?.imageUrl || fallbackImg).trim(),
          }))
        : [
            {
              colorName: String(payload.colorName || 'Đen Obsidian').trim(),
              colorHex: String(payload.colorHex || '#1E293B').trim(),
              imageUrl: fallbackImg,
            },
          ];

    for (const c of rawColors) {
      if (c.imageUrl && !isValidShopImageUrl(c.imageUrl)) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Ảnh của màu "${c.colorName}" không hợp lệ hoặc vượt quá 500KB.`
        );
      }
    }

    const id = `prod-${Date.now()}`;
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;

    const usedTokens = new Set<string>();
    const variants = rawColors.flatMap((c) => {
      const baseToken = buildStableColorToken(c.colorHex, c.colorName);
      let colorToken = baseToken;
      let suffix = 1;
      while (usedTokens.has(colorToken)) {
        colorToken = `${baseToken}${suffix++}`;
      }
      usedTokens.add(colorToken);
      const colorKey = `${c.colorHex.toLowerCase()}|${c.colorName.toLowerCase()}`;
      return selectedSizes.map((sz) => ({
        id: `${id}-${colorToken}-${sz.toLowerCase()}`,
        size_label: sz,
        color_name: c.colorName,
        color_hex: c.colorHex,
        image_url: c.imageUrl || fallbackImg,
        sku: `${id.toUpperCase()}-${colorToken.toUpperCase()}-${sz}`,
        stock: parseStockValue(stockMap[`${colorKey}|${sz}`] ?? stockMap[sz], 20),
        spec: resolveShopSizeSpec(
          shop.size_specs,
          category,
          sz,
          isPants ? DEFAULT_PANT_SPECS[sz] : DEFAULT_TOP_SPECS[sz]
        ),
      }));
    });

    const imageUrl = rawColors[0]?.imageUrl || fallbackImg;
    const secondaryImageUrl =
      rawColors[1]?.imageUrl && rawColors[1].imageUrl !== imageUrl ? rawColors[1].imageUrl : null;

    const fabricMaterial = String(payload.fabricMaterial || '100% Cotton cao cấp thoáng mát').trim();
    const description = String(
      payload.description ||
        'Thiết kế thời trang chuẩn phom dáng, hỗ trợ chọn size chính xác bằng AI quét vóc dáng 3D FitVision.'
    ).trim();
    const localizedEn = resolveProductEnglishFields({
      name,
      nameEn: payload.nameEn ?? payload.name_en,
      fabricMaterial,
      fabricMaterialEn: payload.fabricMaterialEn ?? payload.fabric_material_en,
      description,
      descriptionEn: payload.descriptionEn ?? payload.description_en,
      category,
    });

    const rows = await query(
      `INSERT INTO products (
         id, brand_name, shop_id, is_mall, name, name_en, slug, category, gender_target,
         price, sale_price, rating, reviews_count, fabric_material, fabric_material_en,
         stretch_type, image_url, secondary_image_url, video_url, description, description_en, is_bestseller, is_hidden, variants
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9,
         $10, $11, 0.0, 0, $12, $13,
         $14, $15, $16, $17, $18, $19, FALSE, FALSE, $20::jsonb
       ) RETURNING *, rating::float`,
      [
        id,
        shop.shop_name,
        shop.id,
        Boolean(shop.is_mall),
        name,
        localizedEn.nameEn,
        slug,
        category,
        genderTarget,
        price,
        salePrice && salePrice > 0 && salePrice < price ? salePrice : null,
        fabricMaterial,
        localizedEn.fabricMaterialEn,
        String(payload.stretchType || 'Co giãn nhẹ (2-3%)'),
        imageUrl,
        secondaryImageUrl,
        rawVideo || null,
        description,
        localizedEn.descriptionEn,
        JSON.stringify(variants),
      ]
    );
    invalidateMaintenanceCache();
    return rows[0];
  },

  suggestProductDescription(payload: any): string {
    const name = String(payload.name || 'Sản phẩm thời trang mới').trim();
    const catMap: Record<string, string> = {
      shirt: 'áo sơ mi thanh lịch, đứng phom vai và thoáng khí suốt ngày dài',
      polo: 'áo polo/thun cổ bẻ trẻ trung, năng động phù hợp cả đi làm và dạo phố',
      pants: 'quần phom chuẩn hiện đại, tôn dáng đôi chân và thoải mái vận động',
      chinos: 'quần kaki / chinos dáng hiện đại, co giãn nhẹ thoải mái, dễ phối đồ hằng ngày',
      dress: 'thiết kế đầm tôn đường nét cơ thể nhẹ nhàng, thanh thoát',
      blazer: 'áo khoác/blazer phom dáng thanh lịch, chuẩn công sở & sự kiện',
    };
    const genderMap: Record<string, string> = {
      male: 'nam giới',
      female: 'nữ giới',
      unisex: 'cả nam và nữ (Unisex)',
    };
    const catDesc = catMap[payload.category] || 'trang phục thiết kế chuẩn phom hiện đại';
    const genderDesc = genderMap[payload.genderTarget] || 'mọi vóc dáng';
    const material = String(payload.fabricMaterial || 'Cotton cao cấp').trim();
    const stretch = String(payload.stretchType || 'Co giãn nhẹ (2-3%)').trim();
    const colors: string[] = Array.isArray(payload.colors) && payload.colors.length > 0
      ? payload.colors.filter(Boolean)
      : ['Màu tiêu chuẩn'];
    const sizes: string[] = Array.isArray(payload.sizes) && payload.sizes.length > 0
      ? payload.sizes
      : ['S', 'M', 'L', 'XL'];
    const toneHint = payload.visualTone?.dominantColor
      ? ` Sắc độ chủ đạo ${payload.visualTone.dominantColor}${payload.visualTone?.brightness === 'light' ? ' tươi sáng, dễ phối đồ' : payload.visualTone?.brightness === 'dark' ? ' trầm sang trọng, che khuyết điểm tốt' : ' hài hòa hiện đại'}.`
      : '';
    const videoLine = payload.hasVideo ? ' Có video quay cận chất vải & lên phom thực tế tại gian hàng.' : '';

    return [
      `${name} — mẫu ${catDesc}, thiết kế dành riêng cho ${genderDesc}.${toneHint}`,
      `• Chất liệu: ${material} kết hợp đặc tính ${stretch.toLowerCase()}, bề mặt vải mềm mịn, ít nhăn và giữ phom bền đẹp sau nhiều lần giặt.`,
      `• Bảng màu đa dạng (${colors.length} phiên bản): ${colors.join(', ')}.${videoLine}`,
      `• Đủ kích cỡ: ${sizes.join(' / ')} — Hỗ trợ công nghệ Quét AI 3D FitVision chỉ với 1 bức ảnh để chọn đúng size vừa vặn nhất theo chiều cao, cân nặng & 13 số đo cơ thể của bạn.`,
    ].join('\n');
  },

  async updateShopProduct(userId: string, isAdmin: boolean, productId: string, patch: any) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query('SELECT id, shop_name, size_specs FROM shops WHERE owner_id = $1 LIMIT 1', [userId]);
    const shop = shopRows[0];
    if (!shop && !isAdmin) return null;

    const ownerFilter = isAdmin ? 'TRUE' : '(shop_id = $2 OR LOWER(brand_name) = LOWER($3))';
    const lookupParams: any[] = isAdmin ? [productId] : [productId, shop.id, shop.shop_name];
    const existingRows = await query<any>(
      `SELECT * FROM products WHERE id = $1 AND ${ownerFilter} LIMIT 1`,
      lookupParams
    );
    const existing = existingRows[0];
    if (!existing) return null;

    const nextName =
      patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (nextName.length < 3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Tên sản phẩm phải có tối thiểu 3 ký tự.');
    }
    const nextCategory =
      ['shirt', 'polo', 'pants', 'chinos', 'dress', 'blazer'].includes(patch.category)
        ? patch.category
        : existing.category;
    const nextGender =
      ['male', 'female', 'unisex'].includes(patch.genderTarget)
        ? patch.genderTarget
        : existing.gender_target;
    const nextPrice =
      patch.price !== undefined ? Math.max(1000, Number(patch.price) || existing.price) : existing.price;
    const nextSalePrice =
      patch.salePrice !== undefined
        ? patch.salePrice !== null && Number(patch.salePrice) >= 1000 && Number(patch.salePrice) < nextPrice
          ? Number(patch.salePrice)
          : null
        : existing.sale_price;
    const nextHidden =
      typeof patch.isHidden === 'boolean' ? patch.isHidden : Boolean(existing.is_hidden);
    const nextFabric =
      patch.fabricMaterial !== undefined
        ? String(patch.fabricMaterial).trim() || existing.fabric_material
        : existing.fabric_material;
    const nextStretch =
      patch.stretchType !== undefined
        ? String(patch.stretchType).trim() || existing.stretch_type
        : existing.stretch_type;
    const nextDesc =
      patch.description !== undefined ? String(patch.description).trim() : existing.description;
    const resolvedEn = resolveProductEnglishFields({
      name: nextName,
      nameEn: patch.nameEn !== undefined ? patch.nameEn : existing.name_en,
      fabricMaterial: nextFabric,
      fabricMaterialEn: patch.fabricMaterialEn !== undefined ? patch.fabricMaterialEn : existing.fabric_material_en,
      description: nextDesc,
      descriptionEn: patch.descriptionEn !== undefined ? patch.descriptionEn : existing.description_en,
      category: nextCategory,
    });
    const nextNameEn = resolvedEn.nameEn;
    const nextFabricEn = resolvedEn.fabricMaterialEn;
    const nextDescEn = resolvedEn.descriptionEn;
    const nextVideoUrl =
      patch.videoUrl !== undefined ? (String(patch.videoUrl || '').trim() || null) : existing.video_url;
    if (nextVideoUrl && !isValidProductVideoUrl(nextVideoUrl)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Đường dẫn hoặc định dạng video sản phẩm không hợp lệ.'
      );
    }

    let nextVariants = existing.variants || [];
    let nextImageUrl =
      patch.imageUrl !== undefined
        ? String(patch.imageUrl || '').trim() || existing.image_url
        : existing.image_url;
    if (patch.imageUrl !== undefined && nextImageUrl && !isValidShopImageUrl(nextImageUrl)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Ảnh đại diện sản phẩm không hợp lệ hoặc vượt quá 500KB.'
      );
    }
    let nextSecondaryImageUrl = existing.secondary_image_url;

    const hasVariantRebuild =
      Array.isArray(patch.colorVariants) ||
      Array.isArray(patch.sizes) ||
      (patch.stockMap && typeof patch.stockMap === 'object');

    if (hasVariantRebuild) {
      const isPants = nextCategory === 'pants' || nextCategory === 'chinos';
      const rawColors =
        Array.isArray(patch.colorVariants) && patch.colorVariants.length > 0
          ? patch.colorVariants.slice(0, 6).map((c: any) => ({
              colorName: String(c?.colorName || 'Default').trim(),
              colorHex: String(c?.colorHex || '#14171C').trim(),
              imageUrl: String(c?.imageUrl || nextImageUrl).trim(),
            }))
          : Array.from(
              new Map(
                (existing.variants || []).map((v: any) => [
                  `${String(v.color_hex || '#14171C').toLowerCase()}|${String(v.color_name || '').toLowerCase()}`,
                  {
                    colorName: v.color_name || 'Default',
                    colorHex: v.color_hex || '#14171C',
                    imageUrl: v.image_url || nextImageUrl,
                  },
                ])
              ).values()
            );

      for (const c of rawColors as any[]) {
        if (c.imageUrl && !isValidShopImageUrl(c.imageUrl)) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Ảnh của màu "${c.colorName}" không hợp lệ hoặc vượt quá 500KB.`
          );
        }
      }

      const validSizes: string[] =
        Array.isArray(patch.sizes) && patch.sizes.length > 0
          ? patch.sizes.filter((s: string) => ['XS', 'S', 'M', 'L', 'XL', 'XXL'].includes(s))
          : Array.from(new Set((existing.variants || []).map((v: any) => v.size_label).filter(Boolean)));
      const finalSizes = validSizes.length > 0 ? validSizes : ['S', 'M', 'L', 'XL'];
      const stockMap: Record<string, unknown> = patch.stockMap || {};

      const existingByExact = new Map<string, any>();
      const existingByHexSize = new Map<string, any>();
      for (const v of existing.variants || []) {
        const hex = String(v.color_hex || '#14171C').toLowerCase();
        const cname = String(v.color_name || '').toLowerCase();
        const sz = String(v.size_label || '').toUpperCase();
        existingByExact.set(`${hex}|${cname}|${sz}`, v);
        if (!existingByHexSize.has(`${hex}|${sz}`)) {
          existingByHexSize.set(`${hex}|${sz}`, v);
        }
      }

      const usedTokens = new Set<string>();
      nextVariants = (rawColors as any[]).flatMap((c) => {
        const baseToken = buildStableColorToken(c.colorHex, c.colorName);
        let colorToken = baseToken;
        let suffix = 1;
        while (usedTokens.has(colorToken)) {
          colorToken = `${baseToken}${suffix++}`;
        }
        usedTokens.add(colorToken);
        const colorKey = `${c.colorHex.toLowerCase()}|${c.colorName.toLowerCase()}`;

        return finalSizes.map((sz) => {
          const prevVariant =
            existingByExact.get(`${colorKey}|${sz}`) ||
            existingByHexSize.get(`${c.colorHex.toLowerCase()}|${sz}`);
          const prevStock =
            prevVariant && typeof prevVariant.stock === 'number' ? prevVariant.stock : 20;
          const explicitStock =
            stockMap[`${colorKey}|${sz}`] !== undefined
              ? stockMap[`${colorKey}|${sz}`]
              : stockMap[sz];

          return {
            id: prevVariant?.id || `${productId}-${colorToken}-${sz.toLowerCase()}`,
            size_label: sz,
            color_name: c.colorName,
            color_hex: c.colorHex,
            image_url: c.imageUrl || nextImageUrl,
            sku: prevVariant?.sku || `${productId.toUpperCase()}-${colorToken.toUpperCase()}-${sz}`,
            stock: parseStockValue(explicitStock, prevStock),
            spec: resolveShopSizeSpec(
              shop?.size_specs,
              nextCategory,
              sz,
              isPants ? DEFAULT_PANT_SPECS[sz] : DEFAULT_TOP_SPECS[sz]
            ),
          };
        });
      });

      if ((rawColors as any[])[1]?.imageUrl && (rawColors as any[])[1].imageUrl !== nextImageUrl) {
        nextSecondaryImageUrl = (rawColors as any[])[1].imageUrl;
      } else {
        nextSecondaryImageUrl = null;
      }
    }

    const rows = await query(
      `UPDATE products SET
         name = $2,
         name_en = $3,
         category = $4,
         gender_target = $5,
         price = $6,
         sale_price = $7,
         is_hidden = $8,
         fabric_material = $9,
         fabric_material_en = $10,
         stretch_type = $11,
         image_url = $12,
         secondary_image_url = $13,
         video_url = $14,
         description = $15,
         description_en = $16,
         variants = $17::jsonb,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *, rating::float`,
      [
        productId,
        nextName,
        nextNameEn,
        nextCategory,
        nextGender,
        nextPrice,
        nextSalePrice,
        nextHidden,
        nextFabric,
        nextFabricEn,
        nextStretch,
        nextImageUrl,
        nextSecondaryImageUrl,
        nextVideoUrl,
        nextDesc,
        nextDescEn,
        JSON.stringify(nextVariants),
      ]
    );
    return rows[0] || null;
  },

  async deleteShopProduct(userId: string, isAdmin: boolean, productId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query('SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1', [userId]);
    const shop = shopRows[0];
    if (!shop && !isAdmin) return false;

    const ownerFilter = isAdmin ? 'TRUE' : '(shop_id = $2 OR LOWER(brand_name) = LOWER($3))';
    const params: any[] = isAdmin ? [productId] : [productId, shop.id, shop.shop_name];
    const rows = await query(`DELETE FROM products WHERE id = $1 AND ${ownerFilter} RETURNING id`, params);
    return rows.length > 0;
  },

  async listProductReviews(productId: string) {
    await ensureCommerceTablesAndSeed();
    return query(
      `SELECT id, product_id, user_id, user_name, rating, comment, is_verified_purchase, shop_reply, created_at
       FROM product_reviews
       WHERE product_id = $1
       ORDER BY created_at DESC`,
      [productId]
    );
  },

  async createProductReview(input: {
    productId: string;
    userId: string;
    userName: string;
    rating: number;
    comment: string;
  }) {
    await ensureCommerceTablesAndSeed();
    const purchased = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM orders
       WHERE customer_id = $1
         AND status <> 'cancelled'
         AND (status = 'completed' OR buyer_confirmed_at IS NOT NULL)
         AND COALESCE(return_status, 'NONE') NOT IN ('REQUESTED', 'SHOP_APPROVED', 'REFUNDED')
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(items) AS el
           WHERE el->'product'->>'id' = $2
         )`,
      [input.userId, input.productId]
    );
    const isVerifiedPurchase = parseInt(purchased[0]?.cnt || '0', 10) > 0;
    if (!isVerifiedPurchase) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Chỉ khách hàng đã mua và xác nhận nhận sản phẩm này mới có thể gửi đánh giá & bình luận.'
      );
    }

    const dupReview = await query<{ id: number }>(
      `SELECT id FROM product_reviews WHERE product_id = $1 AND user_id = $2 LIMIT 1`,
      [input.productId, input.userId]
    );
    if (dupReview.length > 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Bạn đã đánh giá sản phẩm này rồi.');
    }

    const inserted = await query(
      `INSERT INTO product_reviews (product_id, user_id, user_name, rating, comment, is_verified_purchase)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [input.productId, input.userId, input.userName, input.rating, input.comment, isVerifiedPurchase]
    );

    const stats = await query<{ avg_rating: string; total_cnt: string }>(
      `SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 5.0)::text AS avg_rating,
              COUNT(*)::text AS total_cnt
       FROM product_reviews
       WHERE product_id = $1`,
      [input.productId]
    );

    const newRating = parseFloat(stats[0]?.avg_rating || '5.0');
    const newCount = parseInt(stats[0]?.total_cnt || '1', 10);

    await query(
      `UPDATE products SET rating = $2, reviews_count = $3, updated_at = NOW() WHERE id = $1`,
      [input.productId, newRating, newCount]
    );

    return {
      review: inserted[0],
      rating: newRating,
      reviews_count: newCount,
    };
  },

  async replyProductReview(
    reviewId: number,
    shopReply: string,
    actor?: { sub: string; role: string }
  ) {
    await ensureCommerceTablesAndSeed();

    const reviewRows = await query<{
      id: number;
      product_id: string;
      shop_id: string | null;
      brand_name: string;
    }>(
      `SELECT r.id, r.product_id, p.shop_id, p.brand_name
       FROM product_reviews r
       INNER JOIN products p ON p.id = r.product_id
       WHERE r.id = $1
       LIMIT 1`,
      [reviewId]
    );
    const reviewRow = reviewRows[0];
    if (!reviewRow) return null;

    if (actor && actor.role !== 'ADMIN') {
      const shopRows = await query<{ id: string; shop_name: string }>(
        'SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1',
        [actor.sub]
      );
      const shop = shopRows[0];
      const ownsProduct =
        Boolean(shop) &&
        (String(reviewRow.shop_id || '') === String(shop.id) ||
          String(reviewRow.brand_name || '').toLowerCase() === String(shop.shop_name || '').toLowerCase());

      if (!ownsProduct) {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Bạn không có quyền phản hồi đánh giá thuộc sản phẩm của cửa hàng khác.'
        );
      }
    }

    const rows = await query(
      `UPDATE product_reviews SET shop_reply = $2 WHERE id = $1 RETURNING *`,
      [reviewId, shopReply]
    );
    return rows[0] || null;
  },
};

