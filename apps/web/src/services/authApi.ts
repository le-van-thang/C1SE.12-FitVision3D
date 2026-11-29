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

const API_BASE_URL = getServiceBaseUrl('/api/v1/auth', import.meta.env.VITE_AUTH_API_URL);

export { getAccessToken, setAccessToken };

export interface ApiResponse<T = any> extends ApiEnvelope<T> {
  timestamp: string;
}

async function request<T = any>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
  const skipAuthRefresh =
    endpoint === '/login' || endpoint === '/refresh-token' || endpoint === '/register';
  const res = await apiRequest<T>(API_BASE_URL, endpoint, {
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
};

