import { callInternalService } from '@fitvision3d/service-kit';
import { env } from '../config/env.js';

export interface InternalUserRecord {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  role: 'ADMIN' | 'SHOP_OWNER' | 'USER';
  status: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE' | 'LOCKED' | 'BANNED';
  status_before_lock?: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE' | null;
  last_login_at?: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const authInternalClient = {
  getStats: () => callInternalService<{ totalUsers: number }>(env.AUTH_SERVICE_URL, '/internal/stats'),
  listUsers: () => callInternalService<InternalUserRecord[]>(env.AUTH_SERVICE_URL, '/internal/users'),
  getUserById: (id: string) =>
    callInternalService<InternalUserRecord | null>(env.AUTH_SERVICE_URL, `/internal/users/${encodeURIComponent(id)}`),
  updateUserStatus: (id: string, status: string) =>
    callInternalService<InternalUserRecord | null>(env.AUTH_SERVICE_URL, `/internal/users/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: { status },
    }),
  updateUserRole: (id: string, role: string) =>
    callInternalService<InternalUserRecord | null>(env.AUTH_SERVICE_URL, `/internal/users/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: { role },
    }),
  deleteUser: (id: string) =>
    callInternalService<Pick<InternalUserRecord, 'id' | 'email' | 'full_name' | 'role' | 'status'> | null>(
      env.AUTH_SERVICE_URL,
      `/internal/users/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  promoteShopOwner: (id: string, payload: { status?: string; password?: string }) =>
    callInternalService<InternalUserRecord | null>(
      env.AUTH_SERVICE_URL,
      `/internal/users/${encodeURIComponent(id)}/promote-shop-owner`,
      { method: 'POST', body: payload }
    ),
  createShopOwner: (payload: {
    email: string;
    password: string;
    fullName: string;
    phone?: string | null;
    status: string;
  }) =>
    callInternalService<InternalUserRecord>(env.AUTH_SERVICE_URL, '/internal/users/create-shop-owner', {
      method: 'POST',
      body: payload,
    }),
  ensureDemoShopOwner: (payload: {
    email: string;
    fullName: string;
    phone: string;
    password: string;
  }) =>
    callInternalService<{ id: string }>(env.AUTH_SERVICE_URL, '/internal/users/ensure-demo-shop-owner', {
      method: 'POST',
      body: payload,
    }),
  verifyPassword: (userId: string, password: string) =>
    callInternalService<{ valid: boolean }>(env.AUTH_SERVICE_URL, '/internal/verify-password', {
      method: 'POST',
      body: { userId, password },
    }),
  getUserAuthInfo: (userId: string) =>
    callInternalService<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      status: string;
      authProvider: 'google' | 'password';
    } | null>(env.AUTH_SERVICE_URL, `/internal/users/${encodeURIComponent(userId)}/auth-info`),
  sendShopPayoutOtp: (userId: string) =>
    callInternalService<{
      sent: boolean;
      maskedEmail: string;
      expiresInSeconds: number;
      devOtp?: string;
    }>(env.AUTH_SERVICE_URL, '/internal/otp/shop-payout/send', {
      method: 'POST',
      body: { userId },
    }),
  verifyShopPayoutOtp: (userId: string, otpCode: string) =>
    callInternalService<{ valid: boolean }>(env.AUTH_SERVICE_URL, '/internal/otp/shop-payout/verify', {
      method: 'POST',
      body: { userId, otpCode },
    }),
  getUserRefundBank: (userId: string) =>
    callInternalService<{
      bankCode: string;
      bankName: string;
      accountNumber: string;
      accountHolderName: string;
      linkedAt: string;
    } | null>(env.AUTH_SERVICE_URL, `/internal/users/${encodeURIComponent(userId)}/refund-bank`),
  getAuditLogs: (limit = 50) =>
    callInternalService<any[]>(env.AUTH_SERVICE_URL, `/internal/audit-logs?limit=${encodeURIComponent(String(limit))}`),
  writeAuditLog: (payload: {
    userId?: string;
    actionType: string;
    executionTimeMs?: number;
    ipAddressHash?: string;
  }) =>
    callInternalService<{ logged: boolean }>(env.AUTH_SERVICE_URL, '/internal/audit-logs', {
      method: 'POST',
      body: payload,
    }),
  sendTransactionalEmail: (payload: {
    userId?: string;
    toEmail?: string;
    recipientName?: string;
    eventType:
      | 'ORDER_PAID_CUSTOMER'
      | 'ORDER_PAID_SHOP'
      | 'ORDER_STATUS_UPDATED'
      | 'ORDER_REFUNDED'
      | 'SHOP_REVIEWED'
      | 'SHOP_PAYOUT_DISBURSED';
    data: Record<string, any>;
  }) =>
    callInternalService<{ queued: boolean; eventType?: string; reason?: string }>(
      env.AUTH_SERVICE_URL,
      '/internal/notifications/email',
      {
        method: 'POST',
        body: payload,
      }
    ),
};

export const measurementInternalClient = {
  getStats: () =>
    callInternalService<{ totalMeasurements: number }>(env.MEASUREMENT_SERVICE_URL, '/internal/stats'),
};

