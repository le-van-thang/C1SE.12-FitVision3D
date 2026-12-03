/**
 * FitVision 3D - Auth API Client
 * Kết nối qua API Gateway (/api/v1/auth) sử dụng shared apiClient
 */

import {
  apiRequest,
  getAccessToken,
  getServiceBaseUrl,
  refreshAuthSession,
  setAccessToken,
  type ApiEnvelope,
} from './apiClient';
import type { RefundBankAccount, UserAddress, UserPreferences } from '@/types/settings.types';

const API_BASE_URL = getServiceBaseUrl('/api/v1/auth', import.meta.env.VITE_AUTH_API_URL);
const SETTINGS_API_BASE_URL = getServiceBaseUrl(
  '/api/v1/user-settings',
  import.meta.env.VITE_AUTH_API_URL?.replace(/\/auth\/?$/, '/user-settings')
);

export { getAccessToken, setAccessToken };

export interface ApiResponse<T = any> extends ApiEnvelope<T> {
  timestamp: string;
}

async function request<T = any>(
  endpoint: string,
  options: RequestInit = {},
  baseUrl: string = API_BASE_URL
): Promise<ApiResponse<T>> {
  const skipAuthRefresh =
    endpoint === '/login' || endpoint === '/refresh-token' || endpoint === '/register';
  const res = await apiRequest<T>(baseUrl, endpoint, {
    ...options,
    skipAuthRefresh,
    networkErrorMessage: 'Không thể kết nối đến máy chủ xác thực.',
  });
  return {
    ...res,
    timestamp: res.timestamp || new Date().toISOString(),
  };
}

export const authApi = {
  // 1. Đăng ký Khách Hàng
  async register(data: { fullName: string; email: string; password: string; confirmPassword?: string; extraNotes?: string }) {
    return request('/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: data.fullName,
        email: data.email,
        password: data.password,
        confirmPassword: data.confirmPassword || data.password,
        termsAgreed: true,
        extraNotes: data.extraNotes || '',
      }),
    });
  },

  // 2. Đăng ký Chủ Shop (SHOP_OWNER - gọn nhẹ kèm Email PayPal nhận tiền)
  async registerShop(data: {
    shopName: string;
    phoneNumber: string;
    shopAddress: string;
    fullName: string;
    email: string;
    password: string;
    confirmPassword?: string;
    paypalPayoutEmail?: string;
    tagline?: string;
  }) {
    return request<{
      userId: string;
      shopId: string;
      brandSlug: string;
      email: string;
      role: string;
      status: string;
      shopStatus: string;
      message: string;
    }>('/register-shop', {
      method: 'POST',
      body: JSON.stringify({
        ...data,
        confirmPassword: data.confirmPassword || data.password,
        termsAgreed: true,
        extraNotes: '',
      }),
    });
  },

  // 3. Đăng nhập (hỗ trợ bước 2FA OTP cho Quản trị viên)
  async login(email: string, password: string, rememberMe = true, adminOtp?: string) {
    const res = await request<{
      requiresAdmin2fa?: boolean;
      email?: string;
      message?: string;
      accessToken?: string;
      expiresIn?: number;
      user?: {
        id: string;
        email: string;
        fullName: string;
        role: 'USER' | 'SHOP_OWNER' | 'ADMIN';
        status: string;
        authProvider?: 'google' | 'password';
      };
    }>('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, rememberMe, ...(adminOtp ? { adminOtp } : {}) }),
    });

    if (res.success && res.data?.accessToken) {
      setAccessToken(res.data.accessToken);
    }
    return res;
  },

  // 4. Kích hoạt Email OTP
  async verifyEmail(email: string, otp: string) {
    return request('/verify-email', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
  },

  // 4b. Gửi lại mã OTP kích hoạt email
  async resendVerification(email: string) {
    return request<{ message: string; devOtp?: string }>('/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  // 5. Silent Refresh Token (Deduplicated singleton via apiClient)
  async refreshToken(): Promise<ApiResponse<{ accessToken: string; expiresIn: number }>> {
    const res = await refreshAuthSession();
    return {
      ...res,
      timestamp: res.timestamp || new Date().toISOString(),
    };
  },

  // 6. Đăng xuất
  async logout() {
    const res = await request('/logout', { method: 'POST' });
    setAccessToken(null);
    return res;
  },

  // 7. Lấy Profile hiện tại (GET /me)
  async getProfile() {
    return request<{
      id: string;
      email: string;
      fullName: string;
      role: 'USER' | 'SHOP_OWNER' | 'ADMIN';
      status: string;
      authProvider?: 'google' | 'password';
      createdAt: string;
    }>('/me', { method: 'GET' });
  },

  // 8. Quên mật khẩu
  async forgotPassword(email: string) {
    return request<{ message: string; devOtp?: string }>('/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  // 8b. Xác thực mã OTP đặt lại mật khẩu (Bước 2 trước khi nhập mật khẩu mới)
  async verifyResetOtp(email: string, otp: string) {
    return request<{ verified: boolean; message: string }>('/verify-reset-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
  },

  // 9. Đặt lại mật khẩu
  async resetPassword(data: { email: string; otp: string; newPassword: string; confirmNewPassword?: string }) {
    return request<{ message: string }>('/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: data.email,
        otp: data.otp,
        newPassword: data.newPassword,
        confirmNewPassword: data.confirmNewPassword || data.newPassword,
      }),
    });
  },

  // 10. Đăng nhập với Google
  async googleLogin(data: {
    accessToken?: string;
    email?: string;
    fullName?: string;
    credential?: string;
    googleId?: string;
    avatarUrl?: string;
    mode?: 'signin' | 'register';
  }) {
    const res = await request<{
      accessToken: string;
      expiresIn: number;
      user: {
        id: string;
        email: string;
        fullName: string;
        role: 'USER' | 'SHOP_OWNER' | 'ADMIN';
        status: string;
        authProvider?: 'google' | 'password';
      };
    }>('/google', {
      method: 'POST',
      body: JSON.stringify(data),
    });

    if (res.success && res.data?.accessToken) {
      setAccessToken(res.data.accessToken);
    }
    return res;
  },

  // 11. Đổi / Tạo mật khẩu cho tài khoản đang đăng nhập (thu hồi các phiên cũ)
  async changePassword(data: { currentPassword?: string; newPassword: string; confirmNewPassword: string }) {
    return request<{
      revokedSessions?: number;
      message: string;
      createdFirstPassword?: boolean;
      authProvider?: 'google' | 'password';
    }>('/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // 12. Đăng xuất khỏi tất cả thiết bị
  async logoutAll() {
    const res = await request<{ revokedSessions: number; message: string }>('/logout-all', {
      method: 'POST',
    });
    if (res.success) {
      setAccessToken(null);
    }
    return res;
  },

  // 13. Xóa dữ liệu 3D nhân trắc học (Zero-Retention & GDPR)
  async deleteMy3DData() {
    return request<{ deletedMeasurements: number; message: string }>('/my-3d-data', {
      method: 'DELETE',
    });
  },

  // 14. Yêu cầu khóa tài khoản (chỉ khách hàng)
  async requestAccountLock() {
    const res = await request<{ revokedSessions: number; message: string }>('/request-lock', {
      method: 'POST',
    });
    if (res.success) {
      setAccessToken(null);
    }
    return res;
  },

  // 15. Cấu hình bảo mật Quản trị viên (2FA Admin & giới hạn đăng nhập sai)
  async getAdminSecuritySettings() {
    return request<{
      admin2faEnabled: boolean;
      maxFailedLoginAttempts: number;
      lockoutDurationMinutes: number;
      updatedAt: string | null;
    }>('/admin/security-settings', { method: 'GET' });
  },

  async updateAdminSecuritySettings(payload: {
    admin2faEnabled: boolean;
    maxFailedLoginAttempts: number;
    lockoutDurationMinutes: number;
  }) {
    return request<{
      admin2faEnabled: boolean;
      maxFailedLoginAttempts: number;
      lockoutDurationMinutes: number;
      updatedAt: string;
    }>('/admin/security-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};

export interface UserProfileServerData {
  fullName?: string;
  avatarUrl?: string;
  phone: string;
  city: string;
  address: string;
  gender: 'male' | 'female' | 'other' | null;
  birthDate: string | null;
  notes: string;
}

export interface UserSettingsBundle {
  profile: UserProfileServerData;
  addresses: UserAddress[];
  refundBank: RefundBankAccount | null;
  paypalAccount: { paypalEmail: string; verifiedViaCheckout?: boolean; linkedAt?: string } | null;
  preferences: UserPreferences;
}

type AddressInput = Omit<UserAddress, 'id' | 'createdAt' | 'isDefault'> & { isDefault?: boolean };

const settingsRequest = <T>(endpoint: string, options: RequestInit = {}) =>
  request<T>(endpoint, options, SETTINGS_API_BASE_URL);

export const settingsApi = {
  getAll: () => settingsRequest<UserSettingsBundle>(''),

  saveProfile: (data: UserProfileServerData) =>
    settingsRequest<UserProfileServerData>('/profile', { method: 'PUT', body: JSON.stringify(data) }),

  createAddress: (data: AddressInput) =>
    settingsRequest<{ addresses: UserAddress[] }>('/addresses', { method: 'POST', body: JSON.stringify(data) }),

  updateAddress: (id: string, data: AddressInput) =>
    settingsRequest<{ addresses: UserAddress[] }>(`/addresses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  setDefaultAddress: (id: string) =>
    settingsRequest<{ addresses: UserAddress[] }>(`/addresses/${id}/default`, { method: 'POST' }),

  deleteAddress: (id: string) =>
    settingsRequest<{ addresses: UserAddress[] }>(`/addresses/${id}`, { method: 'DELETE' }),

  saveRefundBank: (data: Pick<RefundBankAccount, 'bankCode' | 'bankName' | 'accountNumber' | 'accountHolderName'>) =>
    settingsRequest<RefundBankAccount>('/refund-bank', { method: 'PUT', body: JSON.stringify(data) }),

  deleteRefundBank: () => settingsRequest<{ message: string }>('/refund-bank', { method: 'DELETE' }),

  savePayPalAccount: (data: { paypalEmail: string; verifiedViaCheckout?: boolean }) =>
    settingsRequest<{ paypalEmail: string; verifiedViaCheckout?: boolean; linkedAt?: string }>('/paypal-account', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deletePayPalAccount: () => settingsRequest<{ message: string }>('/paypal-account', { method: 'DELETE' }),

  savePreferences: (data: UserPreferences) =>
    settingsRequest<UserPreferences>('/preferences', { method: 'PUT', body: JSON.stringify(data) }),
};

