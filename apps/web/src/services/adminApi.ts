import { apiRequest, getServiceBaseUrl } from './apiClient';

const ADMIN_API_BASE_URL = getServiceBaseUrl('/api/v1/admin');

export interface AdminStats {
  totalUsers: number;
  totalStores: number;
  pendingStores: number;
  approvedStores: number;
  rejectedStores: number;
  totalMeasurements: number;
}

export interface AdminStoreItem {
  id: string;
  owner_id: string;
  shop_name: string;
  brand_slug?: string;
  phone_number: string;
  shop_address: string;
  city?: string;
  contact_email?: string;
  tagline?: string | null;
  paypal_payout_email?: string | null;
  is_verified: boolean;
  is_mall?: boolean;
  operational_mode?: 'ACTIVE' | 'VACATION';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  rejection_reason?: string | null;
  approved_at?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
  owner_name?: string;
  owner_email?: string;
  owner_role?: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  role: 'ADMIN' | 'SHOP_OWNER' | 'USER';
  status: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE' | 'LOCKED' | 'BANNED';
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditLogItem {
  id: string;
  user_id?: string;
  action_type: string;
  execution_time_ms: number;
  zero_retention_flag: boolean;
  ip_address_hash: string;
  created_at: string;
  user_email?: string;
  user_name?: string;
}

export interface AdminApiResponse<T = any> {
  success: boolean;
  data: T | null;
  message?: string;
  error?: {
    code: string;
    message: string;
  } | null;
}

async function adminRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<AdminApiResponse<T>> {
  return apiRequest<T>(ADMIN_API_BASE_URL, endpoint, {
    ...options,
    networkErrorMessage: 'Lỗi kết nối máy chủ Admin.',
  });
}

export const adminApi = {
  /**
   * Lấy chỉ số tổng quan từ PostgreSQL
   */
  async getStats(): Promise<AdminApiResponse<AdminStats>> {
    return await adminRequest<AdminStats>('/stats');
  },

  /**
   * Lấy toàn bộ danh sách hồ sơ nhà may / cửa hàng thực tế từ PostgreSQL
   */
  async getStores(): Promise<AdminApiResponse<AdminStoreItem[]>> {
    return await adminRequest<AdminStoreItem[]>('/stores');
  },

  /**
   * Duyệt hồ sơ nhà may
   */
  async approveStore(storeId: string): Promise<AdminApiResponse<AdminStoreItem>> {
    return await adminRequest<AdminStoreItem>(`/stores/${storeId}/approve`, {
      method: 'POST',
    });
  },

  /**
   * Từ chối hồ sơ kèm lý do
   */
  async rejectStore(storeId: string, reason: string): Promise<AdminApiResponse<AdminStoreItem>> {
    return await adminRequest<AdminStoreItem>(`/stores/${storeId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  /**
   * Tạm đình chỉ cửa hàng vi phạm
   */
  async suspendStore(storeId: string, reason: string): Promise<AdminApiResponse<AdminStoreItem>> {
    return await adminRequest<AdminStoreItem>(`/stores/${storeId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  /**
   * Cấp / Thu hồi huy hiệu FitVision Mall chính hãng cho Shop
   */
  async toggleStoreMall(storeId: string, isMall: boolean): Promise<AdminApiResponse<AdminStoreItem>> {
    return await adminRequest<AdminStoreItem>(`/stores/${storeId}/mall`, {
      method: 'PATCH',
      body: JSON.stringify({ isMall }),
    });
  },

  /**
   * Lấy danh sách toàn bộ người dùng thực tế từ PostgreSQL
   */
  async getUsers(): Promise<AdminApiResponse<AdminUserItem[]>> {
    return await adminRequest<AdminUserItem[]>('/users');
  },

  /**
   * Khóa / Mở khóa người dùng
   */
  async updateUserStatus(userId: string, status: string): Promise<AdminApiResponse<AdminUserItem>> {
    return await adminRequest<AdminUserItem>(`/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  /**
   * Thay đổi vai trò người dùng (USER, SHOP_OWNER, ADMIN)
   */
  async updateUserRole(userId: string, role: string): Promise<AdminApiResponse<AdminUserItem>> {
    return await adminRequest<AdminUserItem>(`/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  /**
   * Xóa vĩnh viễn tài khoản người dùng (cấm xóa ADMIN / chính mình)
   */
  async deleteUser(userId: string): Promise<AdminApiResponse<{ id: string; email: string; full_name: string; role: string; status: string }>> {
    return await adminRequest(`/users/${userId}`, {
      method: 'DELETE',
    });
  },

  /**
   * Admin cấp tài khoản & gian hàng Shop cho một User có sẵn (trả về Email + Mật khẩu đăng nhập Shop)
   */
  async provisionShopForUser(
    userId: string,
    payload: {
      mode?: 'SEPARATE_ACCOUNT' | 'PROMOTE_CURRENT';
      shopEmail?: string;
      temporaryPassword?: string;
      shopName?: string;
      phoneNumber?: string;
      shopAddress?: string;
      paypalPayoutEmail?: string;
      autoApprove?: boolean;
    }
  ): Promise<
    AdminApiResponse<{
      shop: AdminStoreItem;
      ownerUserId: string;
      credentials: {
        loginUrl: string;
        shopEmail: string;
        temporaryPassword: string;
        originalUserEmail: string;
        mode: 'SEPARATE_ACCOUNT' | 'PROMOTE_CURRENT';
        autoApproved: boolean;
        brandSlug: string;
      };
    }>
  > {
    return await adminRequest(`/users/${userId}/provision-shop`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Lấy nhật ký kiểm toán hệ thống
   */
  async getAuditLogs(limit = 50): Promise<AdminApiResponse<AdminAuditLogItem[]>> {
    return await adminRequest<AdminAuditLogItem[]>(`/audit-logs?limit=${limit}`);
  },

  /**
   * Lấy hồ sơ shop hiện tại của người dùng từ PostgreSQL
   */
  async getMyStore(): Promise<AdminApiResponse<AdminStoreItem | null>> {
    return await adminRequest<AdminStoreItem | null>('/stores/my-shop');
  },

  /**
   * Chủ Shop cập nhật / nộp lại hồ sơ gian hàng gọn nhẹ
   */
  async applyStore(payload: {
    shopName: string;
    phoneNumber: string;
    shopAddress: string;
    paypalPayoutEmail?: string;
    tagline?: string;
  }): Promise<AdminApiResponse<AdminStoreItem>> {
    return await adminRequest<AdminStoreItem>('/stores/my-shop/resubmit', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};

