import type { Request, Response, NextFunction } from 'express';
import { AppError, ErrorCode, createRateLimiter, isRateLimitTestBypass } from '@fitvision3d/service-kit';

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const ipStore = new Map<string, RateLimitRecord>();

/**
 * Giới hạn tần suất thao tác nhạy cảm trên commerce-service: tối đa 5 lần / 30 giây trên 1 IP.
 */
export function registerRateLimiter(req: Request, res: Response, next: NextFunction): void {
  if (isRateLimitTestBypass(req)) {
    return next();
  }

  const ip = req.ip || req.socket.remoteAddress || 'unknown-ip';
  const now = Date.now();
  const windowMs = 30 * 1000;
  const maxAttempts = 5;

  const record = ipStore.get(ip);

  if (!record || now > record.resetAt) {
    ipStore.set(ip, { count: 1, resetAt: now + windowMs });
    res.setHeader('X-RateLimit-Remaining', maxAttempts - 1);
    return next();
  }

  if (record.count >= maxAttempts) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    res.setHeader('Retry-After', retryAfterSeconds);
    res.setHeader('X-RateLimit-Remaining', 0);
    throw new AppError(
      429,
      ErrorCode.AUTH_RATE_LIMIT_EXCEEDED,
      `Bạn đã gửi yêu cầu quá ${maxAttempts} lần. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
    );
  }

  record.count += 1;
  res.setHeader('X-RateLimit-Remaining', Math.max(0, maxAttempts - record.count));
  next();
}

export const checkoutRateLimiter = createRateLimiter({
  bucket: 'commerce-checkout',
  windowMs: 60_000,
  maxAttempts: 8,
  keyBy: 'user-or-ip',
});

export const reviewRateLimiter = createRateLimiter({
  bucket: 'commerce-review',
  windowMs: 60_000,
  maxAttempts: 10,
  keyBy: 'user-or-ip',
});

export const shopWriteRateLimiter = createRateLimiter({
  bucket: 'commerce-shop-write',
  windowMs: 60_000,
  maxAttempts: 25,
  keyBy: 'user-or-ip',
});

export const membershipRateLimiter = createRateLimiter({
  bucket: 'commerce-membership',
  windowMs: 60_000,
  maxAttempts: 15,
  keyBy: 'user-or-ip',
});

export const cartSyncRateLimiter = createRateLimiter({
  bucket: 'commerce-cart-sync',
  windowMs: 60_000,
  maxAttempts: 30,
  keyBy: 'user-or-ip',
});
