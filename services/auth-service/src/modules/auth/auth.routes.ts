import { Router } from 'express';
import { authController } from './auth.controller.js';
import { requireAuth, requireRole } from '../../middlewares/authGuard.js';
import {
  loginRateLimiter,
  registerRateLimiter,
  sensitiveActionRateLimiter,
} from '../../middlewares/rateLimiter.js';
import { sendSuccess } from '@fitvision3d/service-kit';

export const authRouter = Router();

// =============================================================================
// PUBLIC AUTH ENDPOINTS (Bảo vệ bằng Rate Limiting & Honeypot)
// =============================================================================

// 1. Đăng ký Khách Hàng (User)
authRouter.post('/register', registerRateLimiter, authController.register);

// 2. Đăng ký Chủ Shop (Shop Owner)
authRouter.post('/register-shop', registerRateLimiter, authController.registerShop);

// 3. Kích hoạt Email / OTP (Mục 3.3 Contract)
authRouter.post('/verify-email', loginRateLimiter, authController.verifyEmail);

// 4. Gửi lại mã kích hoạt (Mục 3.4 Contract)
authRouter.post('/resend-verification', registerRateLimiter, authController.resendVerification);

// 5. Đăng nhập
authRouter.post('/login', loginRateLimiter, authController.login);

// 6. Quên & Đặt lại mật khẩu (Forgot / Verify Reset OTP / Reset Password)
authRouter.post('/forgot-password', registerRateLimiter, authController.forgotPassword);
authRouter.post('/verify-reset-otp', loginRateLimiter, authController.verifyResetOtp);
authRouter.post('/reset-password', registerRateLimiter, authController.resetPassword);

// 7. Đăng nhập / Đăng ký Google (Google OAuth Social Login)
authRouter.post('/google', loginRateLimiter, authController.googleLogin);

// 4. Cấp mới Access Token (Refresh Token Rotation)
authRouter.post('/refresh-token', authController.refreshToken);

// 5. Đăng xuất
authRouter.post('/logout', authController.logout);

// =============================================================================
// PROTECTED ENDPOINTS (Yêu cầu Access Token)
// =============================================================================

// 6. Lấy thông tin phiên hiện tại
authRouter.get('/me', requireAuth, authController.getMe);

// 6b. Đổi / Tạo mật khẩu & Đăng xuất khỏi tất cả thiết bị (bảo vệ bằng Rate Limiter)
authRouter.post('/change-password', requireAuth, registerRateLimiter, sensitiveActionRateLimiter, authController.changePassword);
authRouter.post('/logout-all', requireAuth, registerRateLimiter, authController.logoutAll);

// 7. Endpoint Demo kiểm tra phân quyền ADMIN
authRouter.get('/admin-dashboard', requireAuth, requireRole('ADMIN'), (req, res) => {
  sendSuccess(res, {
    message: 'Chào mừng Quản trị viên! Bạn có toàn quyền truy cập hệ thống.',
    user: req.user,
  });
});

// 7b. Cấu hình bảo mật Quản trị viên (2FA Admin, giới hạn đăng nhập sai)
authRouter.get('/admin/security-settings', requireAuth, requireRole('ADMIN'), authController.getAdminSecuritySettings);
authRouter.put('/admin/security-settings', requireAuth, requireRole('ADMIN'), authController.updateAdminSecuritySettings);

// 8. Endpoint Demo kiểm tra phân quyền SHOP_OWNER
authRouter.get('/shop-studio', requireAuth, requireRole('SHOP_OWNER', 'ADMIN'), (req, res) => {
  sendSuccess(res, {
    message: 'Chào mừng Chủ shop! Bạn có quyền quản lý kho đồ và sản phẩm 3D.',
    user: req.user,
  });
});

// 10. Xóa toàn bộ dữ liệu số đo 3D cá nhân (GDPR & Zero-Retention)
authRouter.delete('/my-3d-data', requireAuth, sensitiveActionRateLimiter, authController.deleteMy3DData);

// 11. Yêu cầu khóa tài khoản (chỉ khách hàng)
authRouter.post('/request-lock', requireAuth, sensitiveActionRateLimiter, authController.requestAccountLock);

