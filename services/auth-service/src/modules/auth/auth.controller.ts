import type { Request, Response, NextFunction } from 'express';
import { authService } from './auth.service.js';
import {
  RegisterDto,
  RegisterShopDto,
  LoginDto,
  VerifyEmailDto,
  ResendVerificationDto,
  ForgotPasswordDto,
  VerifyResetOtpDto,
  ResetPasswordDto,
  GoogleAuthDto,
  ChangePasswordDto,
} from './auth.dto.js';
import { sendSuccess } from '@fitvision3d/service-kit';
import { env } from '../../config/env.js';

export const authController = {
  /**
   * POST /api/v1/auth/register
   */
  async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = RegisterDto.parse(req.body);
      const result = await authService.registerUser(validatedData);
      sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/register-shop
   */
  async registerShop(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = RegisterShopDto.parse(req.body);
      const result = await authService.registerShop(validatedData);
      sendSuccess(res, result, 201);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/verify-email
   */
  async verifyEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = VerifyEmailDto.parse(req.body);
      const result = await authService.verifyEmail(validatedData);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/resend-verification
   */
  async resendVerification(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = ResendVerificationDto.parse(req.body);
      const result = await authService.resendVerification(validatedData.email);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/login
   */
  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = LoginDto.parse(req.body);
      const result = await authService.login(validatedData);

      if ('requiresAdmin2fa' in result && result.requiresAdmin2fa) {
        sendSuccess(res, result, 200);
        return;
      }

      // Thiết lập Cookie HttpOnly bảo mật cho Refresh Token
      res.cookie('refreshToken', result.refreshToken, {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: result.maxAgeMs,
      });

      // Trả về JSON Body chứa Access Token (15m) và User Profile
      sendSuccess(
        res,
        {
          accessToken: result.accessToken,
          expiresIn: result.expiresIn,
          user: result.user,
        },
        200
      );
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/refresh-token
   */
  async refreshToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = req.cookies?.refreshToken;
      const result = await authService.refreshToken(token);

      // Cập nhật Cookie với Refresh Token mới (Rotation)
      res.cookie('refreshToken', result.newRefreshToken, {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: result.maxAgeMs,
      });

      sendSuccess(
        res,
        {
          accessToken: result.newAccessToken,
          expiresIn: result.expiresIn,
        },
        200
      );
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/logout
   */
  async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = req.cookies?.refreshToken;
      const result = await authService.logout(token);

      // Xóa Cookie Refresh Token
      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: 0,
      });

      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/auth/me
   */
  async getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.sub;
      const profile = await authService.getProfile(userId);
      sendSuccess(res, profile, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/change-password
   */
  async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.sub;
      const validatedData = ChangePasswordDto.parse(req.body);
      const currentRefreshToken = req.cookies?.refreshToken as string | undefined;
      const result = await authService.changePassword(userId, validatedData, currentRefreshToken);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/logout-all
   */
  async logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.sub;
      const result = await authService.logoutAll(userId);
      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: 0,
      });
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/forgot-password
   */
  async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = ForgotPasswordDto.parse(req.body);
      const result = await authService.forgotPassword(validatedData.email);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/verify-reset-otp
   */
  async verifyResetOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = VerifyResetOtpDto.parse(req.body);
      const result = await authService.verifyResetOtp(validatedData);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/reset-password
   */
  async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = ResetPasswordDto.parse(req.body);
      const result = await authService.resetPassword(validatedData);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/google
   */
  async googleLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const validatedData = GoogleAuthDto.parse(req.body);
      const result = await authService.loginWithGoogle(validatedData);

      // Thiết lập Cookie HttpOnly
      res.cookie('refreshToken', result.refreshToken, {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      sendSuccess(
        res,
        {
          accessToken: result.accessToken,
          expiresIn: result.expiresIn,
          user: result.user,
        },
        200
      );
    } catch (error) {
      next(error);
    }
  },

  /**
   * DELETE /api/v1/auth/my-3d-data
   */
  async deleteMy3DData(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.sub;
      const result = await authService.deleteMy3DData(userId, req.ip);
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * POST /api/v1/auth/request-lock
   */
  async requestAccountLock(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.sub;
      const result = await authService.requestAccountLock(userId, req.ip);
      res.clearCookie('refreshToken', {
        httpOnly: true,
        secure: env.isProduction,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: 0,
      });
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * GET /api/v1/auth/admin/security-settings
   */
  async getAdminSecuritySettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const settings = await authService.getAdminSecuritySettings();
      sendSuccess(res, settings, 200);
    } catch (error) {
      next(error);
    }
  },

  /**
   * PUT /api/v1/auth/admin/security-settings
   */
  async updateAdminSecuritySettings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const adminUserId = req.user!.sub;
      const b = req.body || {};
      const updated = await authService.updateAdminSecuritySettings(
        adminUserId,
        {
          admin2faEnabled: typeof b.admin2faEnabled === 'boolean' ? b.admin2faEnabled : undefined,
          maxFailedLoginAttempts:
            b.maxFailedLoginAttempts !== undefined ? Number(b.maxFailedLoginAttempts) : undefined,
          lockoutDurationMinutes:
            b.lockoutDurationMinutes !== undefined ? Number(b.lockoutDurationMinutes) : undefined,
        },
        req.ip
      );
      sendSuccess(res, updated, 200);
    } catch (error) {
      next(error);
    }
  },
};
