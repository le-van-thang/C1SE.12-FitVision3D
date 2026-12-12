import type { Request, Response, NextFunction } from 'express';
import { ErrorCode } from '@fitvision3d/shared-contracts';
import { AppError } from './response.js';

interface WindowCounter {
  count: number;
  resetAt: number;
}

export interface SlidingRateLimiterOptions {
  /** Time window in milliseconds */
  windowMs: number;
  /** Maximum requests allowed per key in the window */
  maxAttempts: number;
  /** Key extraction strategy: 'ip' (default), 'user-or-ip', or 'user-and-path' */
  keyBy?: 'ip' | 'user-or-ip' | 'user-and-path';
  /** Optional prefix namespace to isolate buckets */
  bucket?: string;
  /** Optional predicate to bypass rate limiting for specific requests */
  skip?: (req: Request) => boolean;
  /** Send 429 JSON directly instead of forwarding AppError to Express error middleware */
  directJsonResponse?: boolean;
  /** Optional custom Vietnamese error template */
  messageFactory?: (maxAttempts: number, retryAfterSeconds: number) => string;
}

/**
 * Allows bypassing rate limits only in test environments, or via x-test-suite
 * when not running in production.
 */
export function isRateLimitTestBypass(req: Request): boolean {
  if (process.env.NODE_ENV === 'test') return true;
  return process.env.NODE_ENV !== 'production' && req.headers['x-test-suite'] === 'true';
}

/**
 * Creates a lightweight sliding-window in-memory rate limiter middleware
 * with automatic stale-entry cleanup, Retry-After headers, and test-suite bypass.
 */
export function createRateLimiter(options: SlidingRateLimiterOptions) {
  const store = new Map<string, WindowCounter>();
  const keyBy = options.keyBy ?? 'ip';
  const bucket = options.bucket ?? 'default';

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (isRateLimitTestBypass(req) || options.skip?.(req)) {
      return next();
    }

    const now = Date.now();
    if (store.size > 5000) {
      for (const [k, rec] of store.entries()) {
        if (now > rec.resetAt) store.delete(k);
      }
    }

    const ip = req.ip || req.socket?.remoteAddress || 'unknown-ip';
    const userId = req.user?.sub;
    const identity =
      keyBy === 'user-and-path'
        ? `${userId || ip}:${req.baseUrl}${req.path}`
        : keyBy === 'user-or-ip'
        ? userId
          ? `u:${userId}`
          : `ip:${ip}`
        : `ip:${ip}`;
    const key = `${bucket}:${identity}`;

    const record = store.get(key);
    if (!record || now > record.resetAt) {
      store.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxAttempts - 1)));
      return next();
    }

    if (record.count >= options.maxAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('X-RateLimit-Remaining', '0');

      const message = options.messageFactory
        ? options.messageFactory(options.maxAttempts, retryAfterSeconds)
        : `Bạn gửi yêu cầu quá nhanh (tối đa ${options.maxAttempts} lượt). Vui lòng thử lại sau ${retryAfterSeconds} giây.`;

      if (options.directJsonResponse) {
        res.status(429).json({
          success: false,
          data: null,
          error: {
            code: ErrorCode.AUTH_RATE_LIMIT_EXCEEDED,
            message,
          },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      return next(new AppError(429, ErrorCode.AUTH_RATE_LIMIT_EXCEEDED, message));
    }

    record.count += 1;
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxAttempts - record.count)));
    next();
  };
}

