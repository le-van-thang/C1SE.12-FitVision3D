import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { getSharedEnv } from './env.js';
import { AppError, ErrorCode } from './response.js';

export interface TokenPayload {
  sub: string;
  email: string;
  role: 'ADMIN' | 'SHOP_OWNER' | 'USER';
  status: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE' | 'LOCKED' | 'BANNED';
}

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export function generateAccessToken(payload: TokenPayload): string {
  const shared = getSharedEnv();
  return jwt.sign(payload, shared.JWT_ACCESS_SECRET, {
    expiresIn: shared.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function generateRefreshTokenString(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, getSharedEnv().JWT_ACCESS_SECRET) as TokenPayload;
}

const SALT_ROUNDS = 12;

export async function hashPassword(plainText: string): Promise<string> {
  const salt = await bcrypt.genSalt(SALT_ROUNDS);
  return bcrypt.hash(plainText, salt);
}

export async function verifyPassword(plainText: string, hashed: string): Promise<boolean> {
  return bcrypt.compare(plainText, hashed);
}

export function isGoogleOAuthHash(hashed?: string | null): boolean {
  if (!hashed) return false;
  return (
    hashed.includes('google_oauth_no_direct_password') ||
    hashed.startsWith('GOOGLE_OAUTH')
  );
}

export function resolveAuthProvider(hashed?: string | null): 'google' | 'password' {
  return isGoogleOAuthHash(hashed) ? 'google' : 'password';
}

export type AccountStatusChecker = (userId: string) => Promise<string | null | undefined>;

export function createRequireAuth(statusChecker?: AccountStatusChecker) {
  return async function requireAuthMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next(
          new AppError(
            401,
            ErrorCode.AUTH_UNAUTHORIZED,
            'Yêu cầu xác thực. Vui lòng gửi kèm Access Token hợp lệ.'
          )
        );
      }

      const token = authHeader.split(' ')[1];
      let payload: TokenPayload;
      try {
        payload = verifyAccessToken(token);
      } catch {
        return next(
          new AppError(
            401,
            ErrorCode.AUTH_UNAUTHORIZED,
            'Access Token không hợp lệ hoặc đã hết hạn.'
          )
        );
      }

      if (statusChecker) {
        try {
          const status = await statusChecker(payload.sub);
          if (status === 'LOCKED') {
            return next(
              new AppError(
                403,
                ErrorCode.AUTH_ACCOUNT_LOCKED,
                'Tài khoản đã bị khóa. Vui lòng liên hệ Quản trị viên để mở khóa.'
              )
            );
          }
          if (status === 'BANNED') {
            return next(
              new AppError(
                403,
                ErrorCode.AUTH_ACCOUNT_BANNED,
                'Tài khoản đã bị đình chỉ do vi phạm quy định.'
              )
            );
          }
        } catch {
          // Fallback to signed payload if status lookup is temporarily unavailable
        }
      }

      req.user = payload;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth = createRequireAuth();

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      req.user = verifyAccessToken(token);
    } catch {
      // Guest fallback
    }
  }
  next();
}

export function requireRole(...allowedRoles: Array<'ADMIN' | 'SHOP_OWNER' | 'USER'>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Chưa xác thực danh tính.');
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Bạn không có quyền truy cập vào tài nguyên này.'
      );
    }
    next();
  };
}

