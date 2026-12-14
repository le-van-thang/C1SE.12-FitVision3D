import { Router } from 'express';
import crypto from 'node:crypto';
import {
  AppError,
  ErrorCode,
  hashPassword,
  isGoogleOAuthHash,
  requireInternalServiceKey,
  resolveAuthProvider,
  sendSuccess,
  verifyPassword,
} from '@fitvision3d/service-kit';
import { query } from '../../config/database.js';
import { ensureAuthSchema } from './auth.bootstrap.js';
import { emailService } from '../../services/email.service.js';
import type { TransactionalEmailEventType } from '../../services/transactionalEmailTemplates.js';
import { userSettingsRepository } from '../userSettings/userSettings.repository.js';

export const authInternalRouter = Router();

authInternalRouter.use(requireInternalServiceKey);

authInternalRouter.get('/stats', async (_req, res, next) => {
  try {
    await ensureAuthSchema();
    const rows = await query<{ count: string }>('SELECT COUNT(*) as count FROM users');
    sendSuccess(res, { totalUsers: parseInt(rows[0]?.count || '0', 10) });
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/users', async (_req, res, next) => {
  try {
    await ensureAuthSchema();
    const rows = await query(
      `SELECT id, email, full_name, phone, role, status, status_before_lock, last_login_at, created_at, updated_at
       FROM users
       ORDER BY created_at DESC`
    );
    sendSuccess(res, rows);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/users/by-email', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!email) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'email query param is required.');
    }
    const rows = await query(
      'SELECT id, email, full_name, phone, role, status FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/users/:id', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const rows = await query(
      'SELECT id, email, full_name, phone, role, status, status_before_lock, last_login_at FROM users WHERE id = $1 LIMIT 1',
      [req.params.id]
    );
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.patch('/users/:id/status', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const status = String(req.body?.status || '').trim().toUpperCase();
    const isLockAction = status === 'LOCKED' || status === 'BANNED';
    const rows = isLockAction
      ? await query(
          `UPDATE users
           SET status_before_lock = CASE
                 WHEN status IN ('PENDING_VERIFY', 'PENDING_APPROVAL', 'ACTIVE') THEN status
                 ELSE status_before_lock
               END,
               status = $2,
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, email, full_name, phone, role, status, status_before_lock, last_login_at, created_at, updated_at`,
          [req.params.id, status]
        )
      : await query(
          `UPDATE users
           SET status = $2,
               status_before_lock = NULL,
               failed_login_attempts = 0,
               lockout_until = NULL,
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, email, full_name, phone, role, status, status_before_lock, last_login_at, created_at, updated_at`,
          [req.params.id, status]
        );
    if (isLockAction) {
      await query(
        'UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND is_revoked = FALSE',
        [req.params.id]
      );
    }
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.patch('/users/:id/role', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const role = String(req.body?.role || '').trim().toUpperCase();
    const rows = await query(
      `UPDATE users
       SET role = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, email, full_name, phone, role, status, status_before_lock, last_login_at, created_at, updated_at`,
      [req.params.id, role]
    );
    // Revoke existing refresh tokens so stale role sessions cannot persist
    await query(
      'UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND is_revoked = FALSE',
      [req.params.id]
    );
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.delete('/users/:id', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    await query(
      'UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND is_revoked = FALSE',
      [req.params.id]
    );
    const rows = await query(
      `DELETE FROM users
       WHERE id = $1
       RETURNING id, email, full_name, role, status`,
      [req.params.id]
    );
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/users/:id/promote-shop-owner', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const status = String(req.body?.status || 'ACTIVE').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (password.length >= 6) {
      const passwordHash = await hashPassword(password);
      await query(
        `UPDATE users
         SET role = CASE WHEN role = 'ADMIN' THEN 'ADMIN' ELSE 'SHOP_OWNER' END,
             status = $2, password_hash = $3, updated_at = NOW()
         WHERE id = $1`,
        [req.params.id, status, passwordHash]
      );
    } else {
      await query(
        `UPDATE users
         SET role = CASE WHEN role = 'ADMIN' THEN 'ADMIN' ELSE 'SHOP_OWNER' END,
             status = $2, updated_at = NOW()
         WHERE id = $1`,
        [req.params.id, status]
      );
    }

    const rows = await query(
      'SELECT id, email, full_name, phone, role, status FROM users WHERE id = $1 LIMIT 1',
      [req.params.id]
    );
    sendSuccess(res, rows[0] || null);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/users/create-shop-owner', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = req.body?.phone ? String(req.body.phone).trim() : null;
    const status = String(req.body?.status || 'ACTIVE').trim();

    const existing = await query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    if (existing.length > 0) {
      throw new AppError(
        409,
        ErrorCode.AUTH_EMAIL_ALREADY_EXISTS,
        `Email Shop "${email}" đã tồn tại trên hệ thống. Vui lòng chọn email khác.`
      );
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const rows = await query(
      `INSERT INTO users (id, email, password_hash, full_name, phone, role, status, failed_login_attempts, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'SHOP_OWNER', $6, 0, NOW(), NOW())
       RETURNING id, email, full_name, phone, role, status`,
      [id, email, passwordHash, fullName, phone, status]
    );
    sendSuccess(res, rows[0], 201);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/users/ensure-demo-shop-owner', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || 'ShopFitVision@2026');

    const existing = await query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    if (existing[0]?.id) {
      sendSuccess(res, { id: existing[0].id });
      return;
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await query(
      `INSERT INTO users (id, email, password_hash, full_name, phone, role, status, failed_login_attempts, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'SHOP_OWNER', 'ACTIVE', 0, NOW(), NOW())
       ON CONFLICT DO NOTHING`,
      [id, email, passwordHash, fullName, phone]
    );
    const resolved = await query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );
    sendSuccess(res, { id: resolved[0]?.id || id }, 201);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/verify-password', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const userId = String(req.body?.userId || '').trim();
    const password = String(req.body?.password || '');
    if (!userId || !password) {
      sendSuccess(res, { valid: false });
      return;
    }
    const rows = await query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    const hash = rows[0]?.password_hash || '';
    const valid = hash ? await verifyPassword(password, hash) : false;
    sendSuccess(res, { valid });
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/audit-logs', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '50'), 10) || 50, 1), 200);
    const rows = await query(
      `SELECT
        l.id,
        l.user_id,
        l.measurement_id,
        l.action_type,
        l.execution_time_ms,
        l.zero_retention_flag,
        l.ip_address_hash,
        l.created_at,
        u.email as user_email,
        u.full_name as user_name
       FROM system_audit_logs l
       LEFT JOIN users u ON l.user_id = u.id
       ORDER BY l.created_at DESC
       LIMIT $1`,
      [limit]
    );
    sendSuccess(res, rows);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/audit-logs', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const userId = req.body?.userId || null;
    const measurementId = req.body?.measurementId || null;
    const actionType = String(req.body?.actionType || 'SYSTEM_EVENT').slice(0, 120);
    const executionTimeMs = Math.round(Number(req.body?.executionTimeMs || 0));
    const zeroRetentionFlag = req.body?.zeroRetentionFlag !== false;
    const ipAddressHash = String(req.body?.ipAddressHash || 'local-loopback').slice(0, 64);

    await query(
      `INSERT INTO system_audit_logs (user_id, measurement_id, action_type, execution_time_ms, zero_retention_flag, ip_address_hash, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [userId, measurementId, actionType, executionTimeMs, zeroRetentionFlag, ipAddressHash]
    );
    sendSuccess(res, { logged: true }, 201);
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/users/:id/auth-info', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const rows = await query<{
      id: string;
      email: string;
      full_name: string;
      role: string;
      status: string;
      password_hash: string;
    }>(
      'SELECT id, email, full_name, role, status, password_hash FROM users WHERE id = $1 LIMIT 1',
      [req.params.id]
    );
    const user = rows[0];
    if (!user) {
      sendSuccess(res, null);
      return;
    }
    sendSuccess(res, {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      status: user.status,
      authProvider: resolveAuthProvider(user.password_hash),
    });
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/otp/shop-payout/send', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const userId = String(req.body?.userId || '').trim();
    if (!userId) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'userId is required.');
    }
    const rows = await query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
    }>(
      'SELECT id, email, full_name, password_hash FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    const user = rows[0];
    if (!user) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy tài khoản.');
    }
    if (!isGoogleOAuthHash(user.password_hash)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Tài khoản này sử dụng mật khẩu đăng nhập. Vui lòng nhập mật khẩu hiện tại để xác thực.'
      );
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    await emailService.saveOtp(user.email, otpCode, 'BANK_CHANGE', 5 * 60 * 1000);
    await emailService.sendShopBankChangeOtpEmail(user.email, user.full_name, otpCode);

    const [localPart, domainPart] = user.email.split('@');
    const maskedLocal =
      localPart.length <= 2 ? `${localPart[0] || '*'}*` : `${localPart.slice(0, 2)}***${localPart.slice(-1)}`;
    const maskedEmail = `${maskedLocal}@${domainPart || '***'}`;

    const isDevMock = process.env.NODE_ENV !== 'production' && !emailService.isSmtpConfigured();
    sendSuccess(res, {
      sent: true,
      maskedEmail,
      expiresInSeconds: 300,
      ...(isDevMock ? { devOtp: otpCode } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authInternalRouter.post('/otp/shop-payout/verify', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const userId = String(req.body?.userId || '').trim();
    const cleanOtp = String(req.body?.otpCode || '').trim();
    if (!userId || !/^\d{6}$/.test(cleanOtp)) {
      sendSuccess(res, { valid: false });
      return;
    }
    const rows = await query<{ email: string }>(
      'SELECT email FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    const email = rows[0]?.email;
    if (!email) {
      sendSuccess(res, { valid: false });
      return;
    }
    const valid = await emailService.verifyOtp(email, cleanOtp, 'BANK_CHANGE');
    sendSuccess(res, { valid });
  } catch (err) {
    next(err);
  }
});

authInternalRouter.get('/users/:id/refund-bank', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const bank = await userSettingsRepository.getRefundBank(req.params.id);
    sendSuccess(res, bank);
  } catch (err) {
    next(err);
  }
});

const ALLOWED_TRANSACTIONAL_EVENTS = new Set<TransactionalEmailEventType>([
  'ORDER_PAID_CUSTOMER',
  'ORDER_PAID_SHOP',
  'ORDER_STATUS_UPDATED',
  'ORDER_REFUNDED',
  'SHOP_REVIEWED',
  'SHOP_PAYOUT_DISBURSED',
]);

authInternalRouter.post('/notifications/email', async (req, res, next) => {
  try {
    await ensureAuthSchema();
    const userId = req.body?.userId ? String(req.body.userId).trim() : '';
    let toEmail = req.body?.toEmail ? String(req.body.toEmail).trim() : '';
    let recipientName = req.body?.recipientName ? String(req.body.recipientName).trim() : '';
    const eventType = String(req.body?.eventType || '').trim() as TransactionalEmailEventType;
    const data = req.body?.data && typeof req.body.data === 'object' ? req.body.data : {};

    if (!ALLOWED_TRANSACTIONAL_EVENTS.has(eventType)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Unsupported transactional email eventType: ${eventType}`);
    }

    if (userId && (!toEmail || !recipientName)) {
      const rows = await query<{ email: string; full_name: string | null }>(
        'SELECT email, full_name FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
      const user = rows[0];
      if (user) {
        if (!toEmail) toEmail = user.email;
        if (!recipientName) recipientName = user.full_name || '';
      }
    }

    if (!toEmail) {
      sendSuccess(res, { queued: false, reason: 'RECIPIENT_NOT_FOUND' });
      return;
    }

    // Fire-and-forget SMTP delivery so caller API latency is unaffected
    void emailService
      .sendTransactionalEmail({
        toEmail,
        recipientName,
        eventType,
        data,
      })
      .catch((err) => {
        console.error(`[InternalEmail] Failed to send ${eventType} to ${toEmail}:`, err);
      });

    sendSuccess(res, { queued: true, eventType });
  } catch (err) {
    next(err);
  }
});

