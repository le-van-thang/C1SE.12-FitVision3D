import { query, pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { AppError, ErrorCode, callInternalService } from '@fitvision3d/service-kit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../../.data');
const DATA_FILE = path.join(DATA_DIR, 'dev_store.json');

export interface UserEntity {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: 'ADMIN' | 'SHOP_OWNER' | 'USER';
  status: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE' | 'LOCKED' | 'BANNED';
  failed_login_attempts: number;
  lockout_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ShopEntity {
  id: string;
  owner_id: string;
  shop_name: string;
  brand_slug?: string | null;
  phone_number: string;
  shop_address: string;
  paypal_payout_email?: string | null;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  rejection_reason?: string | null;
  operational_mode?: 'ACTIVE' | 'VACATION';
  logo_url: string | null;
  approved_at: Date | null;
}

export interface RefreshTokenEntity {
  id: string;
  user_id: string;
  token_hash: string;
  token_family: string;
  is_revoked: boolean;
  expires_at: Date;
  created_at: Date;
}

export interface PendingRegistrationEntity {
  email: string;
  full_name: string;
  password_hash: string;
  expires_at: Date;
}

// In-Memory Fallback Cache Store (Active if DB server is offline during dev)
const memUsers = new Map<string, UserEntity>();
const memShops = new Map<string, ShopEntity>();
const memTokens = new Map<string, RefreshTokenEntity>();
const memPendingRegistrations = new Map<string, PendingRegistrationEntity>();

function saveStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const data = {
      users: Array.from(memUsers.entries()),
      shops: Array.from(memShops.entries()),
      tokens: Array.from(memTokens.entries()),
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    // ignore
  }
}

function loadStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (data.users) {
        for (const [k, v] of data.users) {
          memUsers.set(k, {
            ...v,
            created_at: new Date(v.created_at),
            updated_at: new Date(v.updated_at),
            lockout_until: v.lockout_until ? new Date(v.lockout_until) : null,
            last_login_at: v.last_login_at ? new Date(v.last_login_at) : null,
          });
        }
      }
      if (data.shops) {
        for (const [k, v] of data.shops) memShops.set(k, v);
      }
      if (data.tokens) {
        for (const [k, v] of data.tokens) memTokens.set(k, v);
      }
    }
  } catch (err) {
    // ignore
  }

  // Pre-seed Admin
  if (!Array.from(memUsers.values()).some((u) => u.email.toLowerCase() === 'admin@fitvision3d.com')) {
    const adminId = '11111111-1111-1111-1111-111111111111';
    memUsers.set(adminId, {
      id: adminId,
      email: 'admin@fitvision3d.com',
      password_hash: '$2a$12$eYTjkn9GeVvRJdXHfyk0J.5FsAfjQ521Q50RGNV/Uz34AtGawH2la',
      full_name: 'Super Admin',
      role: 'ADMIN',
      status: 'ACTIVE',
      failed_login_attempts: 0,
      lockout_until: null,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
  }

  // Pre-seed Lê Văn Thắng là Super Administrator (ADMIN)
  let thangUser = Array.from(memUsers.values()).find((u) => u.email.toLowerCase() === 'levanthang0166@gmail.com');
  if (!thangUser) {
    const thangId = '708f1bd6-f6fa-4bfe-b7d2-ad1c260d6625';
    memUsers.set(thangId, {
      id: thangId,
      email: 'levanthang0166@gmail.com',
      password_hash: '$2a$12$eYTjkn9GeVvRJdXHfyk0J.5FsAfjQ521Q50RGNV/Uz34AtGawH2la',
      full_name: 'Lê Văn Thắng',
      role: 'ADMIN',
      status: 'ACTIVE',
      failed_login_attempts: 0,
      lockout_until: null,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
  } else {
    thangUser.role = 'ADMIN';
    thangUser.status = 'ACTIVE';
  }

  // Pre-seed Thái Anh Tài luôn ACTIVE để kiểm thử mượt mà không lo bị mất
  let taiUser = Array.from(memUsers.values()).find((u) => u.email.toLowerCase() === 'taithai27052005@gmail.com');
  if (!taiUser) {
    const taiId = '7638de6c-de6d-4144-9965-eb3a60eafcc8';
    memUsers.set(taiId, {
      id: taiId,
      email: 'taithai27052005@gmail.com',
      password_hash: '$2a$12$idhuh3Or5KI26CR/mdtRR./Ywj3S9QmHxsulwDJZADnjpyGL5ypq6',
      full_name: 'Thái Anh Tài',
      role: 'USER',
      status: 'ACTIVE',
      failed_login_attempts: 0,
      lockout_until: null,
      last_login_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
  } else {
    taiUser.status = 'ACTIVE'; // Luôn đảm bảo ACTIVE
    taiUser.password_hash = '$2a$12$idhuh3Or5KI26CR/mdtRR./Ywj3S9QmHxsulwDJZADnjpyGL5ypq6';
  }
  saveStore();
}
loadStore();

let dbConnected = false;

async function isDbAvailable(): Promise<boolean> {
  if (dbConnected) return true;
  try {
    const res = await pool.query('SELECT 1');
    dbConnected = res.rowCount !== null;
    return dbConnected;
  } catch {
    dbConnected = false;
    console.warn('[Database]: PostgreSQL offline. Using in-memory store for instant testing.');
    return false;
  }
}

export function canonicalizeEmail(email: string): string {
  const cleanEmail = email.toLowerCase().trim();
  const atIndex = cleanEmail.indexOf('@');
  if (atIndex === -1) return cleanEmail;
  let local = cleanEmail.slice(0, atIndex);
  let domain = cleanEmail.slice(atIndex + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') {
    const plusIndex = local.indexOf('+');
    if (plusIndex !== -1) local = local.slice(0, plusIndex);
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export const authRepository = {
  async findUserByEmail(email: string): Promise<UserEntity | null> {
    const cleanEmail = email.toLowerCase().trim();
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        'SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [cleanEmail]
      );
      return rows[0] || null;
    }
    for (const u of memUsers.values()) {
      if (u.email.toLowerCase() === cleanEmail) return u;
    }
    return null;
  },

  async findUserByEmailOrCanonical(email: string): Promise<UserEntity | null> {
    const exact = await this.findUserByEmail(email);
    if (exact) return exact;

    const canonical = canonicalizeEmail(email);
    const domain = canonical.split('@')[1];
    if (domain !== 'gmail.com') return null;

    if (await isDbAvailable()) {
      const gmailRows = await query<UserEntity>(
        "SELECT * FROM users WHERE LOWER(email) LIKE '%@gmail.com' OR LOWER(email) LIKE '%@googlemail.com'"
      );
      return gmailRows.find((u) => canonicalizeEmail(u.email) === canonical) || null;
    }
    for (const u of memUsers.values()) {
      if (canonicalizeEmail(u.email) === canonical) return u;
    }
    return null;
  },

  async findUserById(id: string): Promise<UserEntity | null> {
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
      return rows[0] || null;
    }
    return memUsers.get(id) || null;
  },

  async createUser(data: {
    email: string;
    passwordHash: string;
    fullName: string;
    role: 'ADMIN' | 'SHOP_OWNER' | 'USER';
    status: 'PENDING_VERIFY' | 'PENDING_APPROVAL' | 'ACTIVE';
  }): Promise<UserEntity> {
    const id = crypto.randomUUID();
    const now = new Date();

    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        `INSERT INTO users (id, email, password_hash, full_name, role, status, failed_login_attempts, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8)
         RETURNING *`,
        [id, data.email.toLowerCase(), data.passwordHash, data.fullName, data.role, data.status, now, now]
      );
      return rows[0];
    }

    const newUser: UserEntity = {
      id,
      email: data.email.toLowerCase(),
      password_hash: data.passwordHash,
      full_name: data.fullName,
      role: data.role,
      status: data.status,
      failed_login_attempts: 0,
      lockout_until: null,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    memUsers.set(id, newUser);
    saveStore();
    return newUser;
  },

  async findShopByOwnerId(ownerId: string): Promise<ShopEntity | null> {
    if (await isDbAvailable()) {
      try {
        return await callInternalService<ShopEntity | null>(
          env.COMMERCE_SERVICE_URL,
          `/internal/shops/by-owner/${encodeURIComponent(ownerId)}`
        );
      } catch {
        return null;
      }
    }
    for (const s of memShops.values()) {
      if (s.owner_id === ownerId) return s;
    }
    return null;
  },

  async findShopDuplicate(params: {
    shopName?: string;
    phoneNumber?: string;
  }): Promise<{ field: string; value: string } | null> {
    if (await isDbAvailable()) {
      return await callInternalService<{ field: string; value: string } | null>(
        env.COMMERCE_SERVICE_URL,
        '/internal/shops/check-duplicate',
        { method: 'POST', body: params }
      );
    }
    return null;
  },

  async createShop(data: {
    ownerId: string;
    shopName: string;
    brandSlug?: string;
    phoneNumber: string;
    shopAddress: string;
    paypalPayoutEmail?: string;
    tagline?: string;
  }): Promise<ShopEntity> {
    if (await isDbAvailable()) {
      return await callInternalService<ShopEntity>(
        env.COMMERCE_SERVICE_URL,
        '/internal/shops',
        { method: 'POST', body: data }
      );
    }
    const id = crypto.randomUUID();
    const newShop: ShopEntity = {
      id,
      owner_id: data.ownerId,
      shop_name: data.shopName,
      brand_slug: `shop-${id.slice(0, 6)}`,
      phone_number: data.phoneNumber,
      shop_address: data.shopAddress,
      paypal_payout_email: data.paypalPayoutEmail || null,
      status: 'PENDING',
      operational_mode: 'ACTIVE',
      logo_url: null,
      approved_at: null,
    };
    memShops.set(id, newShop);
    saveStore();
    return newShop;
  },

  async incrementFailedLogin(userId: string): Promise<number> {
    if (await isDbAvailable()) {
      const rows = await query<{ failed_login_attempts: number }>(
        `UPDATE users 
         SET failed_login_attempts = failed_login_attempts + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING failed_login_attempts`,
        [userId]
      );
      return rows[0]?.failed_login_attempts || 1;
    }
    const u = memUsers.get(userId);
    if (u) {
      u.failed_login_attempts += 1;
      return u.failed_login_attempts;
    }
    return 1;
  },

  async lockUser(userId: string, lockoutMinutes = 15): Promise<void> {
    const lockoutUntil = new Date(Date.now() + lockoutMinutes * 60 * 1000);
    if (await isDbAvailable()) {
      await query('UPDATE users SET lockout_until = $1, updated_at = NOW() WHERE id = $2', [
        lockoutUntil,
        userId,
      ]);
      return;
    }
    const u = memUsers.get(userId);
    if (u) u.lockout_until = lockoutUntil;
  },

  async updatePendingUser(email: string, fullName: string, passwordHash: string): Promise<UserEntity | null> {
    const cleanEmail = email.toLowerCase().trim();
    const now = new Date();
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        `UPDATE users SET full_name = $1, password_hash = $2, updated_at = $3
         WHERE LOWER(email) = LOWER($4) AND status = 'PENDING_VERIFY'
         RETURNING *`,
        [fullName, passwordHash, now, cleanEmail]
      );
      return rows[0] || null;
    }
    for (const u of memUsers.values()) {
      if (u.email.toLowerCase() === cleanEmail && u.status === 'PENDING_VERIFY') {
        u.full_name = fullName;
        u.password_hash = passwordHash;
        u.updated_at = now;
        saveStore();
        return u;
      }
    }
    return null;
  },

  async activateUser(email: string): Promise<UserEntity | null> {
    const cleanEmail = email.toLowerCase().trim();
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        `UPDATE users SET status = 'ACTIVE', updated_at = NOW() 
         WHERE LOWER(email) = LOWER($1) AND status = 'PENDING_VERIFY'
         RETURNING *`,
        [cleanEmail]
      );
      return rows[0] || null;
    }
    for (const u of memUsers.values()) {
      if (u.email.toLowerCase() === cleanEmail) {
        u.status = 'ACTIVE';
        saveStore();
        return u;
      }
    }
    return null;
  },

  async updatePassword(email: string, passwordHash: string): Promise<boolean> {
    const cleanEmail = email.toLowerCase().trim();
    const now = new Date();
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        `UPDATE users SET password_hash = $1, failed_login_attempts = 0, lockout_until = NULL, updated_at = $2
         WHERE LOWER(email) = LOWER($3)
         RETURNING *`,
        [passwordHash, now, cleanEmail]
      );
      return rows.length > 0;
    }
    for (const u of memUsers.values()) {
      if (u.email.toLowerCase() === cleanEmail) {
        u.password_hash = passwordHash;
        u.failed_login_attempts = 0;
        u.lockout_until = null;
        u.updated_at = now;
        saveStore();
        return true;
      }
    }
    return false;
  },

  async savePendingRegistration(data: {
    email: string;
    fullName: string;
    passwordHash: string;
    ttlMs?: number;
  }): Promise<PendingRegistrationEntity> {
    const cleanEmail = data.email.toLowerCase().trim();
    const expiresAt = new Date(Date.now() + (data.ttlMs ?? 15 * 60 * 1000));
    const entry: PendingRegistrationEntity = {
      email: cleanEmail,
      full_name: data.fullName.trim(),
      password_hash: data.passwordHash,
      expires_at: expiresAt,
    };
    memPendingRegistrations.set(cleanEmail, entry);

    if (await isDbAvailable()) {
      await query('DELETE FROM pending_registrations WHERE expires_at < NOW()').catch(() => undefined);
      await query(
        `INSERT INTO pending_registrations (email, full_name, password_hash, expires_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT (email)
         DO UPDATE SET
           full_name = EXCLUDED.full_name,
           password_hash = EXCLUDED.password_hash,
           expires_at = EXCLUDED.expires_at,
           updated_at = NOW()`,
        [cleanEmail, entry.full_name, entry.password_hash, expiresAt]
      );
    }
    return entry;
  },

  async findPendingRegistration(email: string): Promise<PendingRegistrationEntity | null> {
    const cleanEmail = email.toLowerCase().trim();
    if (await isDbAvailable()) {
      const rows = await query<PendingRegistrationEntity>(
        `SELECT email, full_name, password_hash, expires_at
         FROM pending_registrations
         WHERE email = $1
         LIMIT 1`,
        [cleanEmail]
      );
      if (rows.length > 0) {
        const row = rows[0];
        if (Date.now() > new Date(row.expires_at).getTime()) {
          await query('DELETE FROM pending_registrations WHERE email = $1', [cleanEmail]).catch(() => undefined);
          memPendingRegistrations.delete(cleanEmail);
          return null;
        }
        return row;
      }
      return null;
    }

    const mem = memPendingRegistrations.get(cleanEmail);
    if (!mem) return null;
    if (Date.now() > new Date(mem.expires_at).getTime()) {
      memPendingRegistrations.delete(cleanEmail);
      return null;
    }
    return mem;
  },

  async deletePendingRegistration(email: string): Promise<void> {
    const cleanEmail = email.toLowerCase().trim();
    memPendingRegistrations.delete(cleanEmail);
    if (await isDbAvailable()) {
      await query('DELETE FROM pending_registrations WHERE email = $1', [cleanEmail]).catch(() => undefined);
    }
  },

  async findOrCreateGoogleUser(data: {
    email: string;
    fullName: string;
    avatarUrl?: string;
  }): Promise<UserEntity> {
    const cleanEmail = data.email.toLowerCase().trim();
    // Đăng nhập Google hoàn toàn độc lập với bản nháp đăng ký OTP chưa xác thực
    await this.deletePendingRegistration(cleanEmail);

    const existing = await this.findUserByEmail(cleanEmail);
    if (existing) {
      if (existing.status === 'PENDING_VERIFY') {
        // Không kế thừa tên/mật khẩu từ form đăng ký chưa xác thực OTP: dùng tên & danh tính Google thật
        const googleHash = '$2a$12$google_oauth_no_direct_password_' + crypto.randomUUID();
        const googleName = data.fullName?.trim() || 'Google User';
        if (await isDbAvailable()) {
          const rows = await query<UserEntity>(
            `UPDATE users
             SET status = 'ACTIVE',
                 full_name = $2,
                 password_hash = $3,
                 updated_at = NOW()
             WHERE LOWER(email) = LOWER($1)
             RETURNING *`,
            [cleanEmail, googleName, googleHash]
          );
          if (rows[0]) return rows[0];
        } else {
          existing.status = 'ACTIVE';
          existing.full_name = googleName;
          existing.password_hash = googleHash;
          existing.updated_at = new Date();
          saveStore();
          return existing;
        }
      }
      return existing;
    }

    // Tạo mới tài khoản Google: luôn là USER thường (không bao giờ tự phong ADMIN qua Google OAuth)
    return this.createUser({
      email: cleanEmail,
      fullName: data.fullName || 'Google User',
      passwordHash: '$2a$12$google_oauth_no_direct_password_' + crypto.randomUUID(),
      role: 'USER',
      status: 'ACTIVE',
    });
  },

  async resetLoginAttempts(userId: string): Promise<void> {
    const now = new Date();
    if (await isDbAvailable()) {
      await query(
        'UPDATE users SET failed_login_attempts = 0, lockout_until = NULL, last_login_at = $1, updated_at = $1 WHERE id = $2',
        [now, userId]
      );
      return;
    }
    const u = memUsers.get(userId);
    if (u) {
      u.failed_login_attempts = 0;
      u.lockout_until = null;
      u.last_login_at = now;
    }
  },

  async saveRefreshToken(data: {
    userId: string;
    tokenHash: string;
    tokenFamily: string;
    expiresAt: Date;
  }): Promise<void> {
    const id = crypto.randomUUID();
    const now = new Date();
    if (await isDbAvailable()) {
      await query(
        `INSERT INTO refresh_tokens (id, user_id, token_hash, token_family, is_revoked, expires_at, created_at)
         VALUES ($1, $2, $3, $4, FALSE, $5, $6)`,
        [id, data.userId, data.tokenHash, data.tokenFamily, data.expiresAt, now]
      );
      return;
    }
    memTokens.set(data.tokenHash, {
      id,
      user_id: data.userId,
      token_hash: data.tokenHash,
      token_family: data.tokenFamily,
      is_revoked: false,
      expires_at: data.expiresAt,
      created_at: now,
    });
    saveStore();
  },

  async findRefreshToken(tokenHash: string): Promise<RefreshTokenEntity | null> {
    if (await isDbAvailable()) {
      const rows = await query<RefreshTokenEntity>(
        'SELECT * FROM refresh_tokens WHERE token_hash = $1 LIMIT 1',
        [tokenHash]
      );
      return rows[0] || null;
    }
    return memTokens.get(tokenHash) || null;
  },

  async revokeToken(tokenHash: string): Promise<void> {
    if (await isDbAvailable()) {
      await query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token_hash = $1', [tokenHash]);
      return;
    }
    const t = memTokens.get(tokenHash);
    if (t) {
      t.is_revoked = true;
      saveStore();
    }
  },

  async revokeTokenFamily(tokenFamily: string): Promise<void> {
    if (await isDbAvailable()) {
      await query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token_family = $1', [tokenFamily]);
      return;
    }
    for (const t of memTokens.values()) {
      if (t.token_family === tokenFamily) t.is_revoked = true;
    }
    saveStore();
  },

  async revokeAllUserTokens(userId: string): Promise<number> {
    if (await isDbAvailable()) {
      const rows = await query<{ id: string }>(
        'UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND is_revoked = FALSE RETURNING id',
        [userId]
      );
      return rows.length;
    }
    let count = 0;
    for (const t of memTokens.values()) {
      if (t.user_id === userId && !t.is_revoked) {
        t.is_revoked = true;
        count += 1;
      }
    }
    saveStore();
    return count;
  },

  async revokeAllUserTokensExcept(userId: string, exceptTokenHash?: string): Promise<number> {
    if (!exceptTokenHash) {
      return this.revokeAllUserTokens(userId);
    }
    if (await isDbAvailable()) {
      const rows = await query<{ id: string }>(
        'UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND is_revoked = FALSE AND token_hash <> $2 RETURNING id',
        [userId, exceptTokenHash]
      );
      return rows.length;
    }
    let count = 0;
    for (const t of memTokens.values()) {
      if (t.user_id === userId && !t.is_revoked && t.token_hash !== exceptTokenHash) {
        t.is_revoked = true;
        count += 1;
      }
    }
    saveStore();
    return count;
  },

  async lockUserStatus(userId: string): Promise<boolean> {
    const now = new Date();
    if (await isDbAvailable()) {
      const rows = await query<UserEntity>(
        `UPDATE users SET status = 'LOCKED', updated_at = $1 WHERE id = $2 RETURNING *`,
        [now, userId]
      );
      return rows.length > 0;
    }
    const u = memUsers.get(userId);
    if (u) {
      u.status = 'LOCKED';
      u.updated_at = now;
      saveStore();
      return true;
    }
    return false;
  },

  async deleteUser3DData(userId: string): Promise<number> {
    try {
      const data = await callInternalService<{ deletedMeasurements?: number }>(
        env.MEASUREMENT_SERVICE_URL,
        `/internal/users/${encodeURIComponent(userId)}/measurements`,
        {
          method: 'DELETE',
          timeoutMs: 10000,
        }
      );
      return Number(data?.deletedMeasurements || 0);
    } catch {
      throw new AppError(
        503,
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Dịch vụ số đo 3D chưa sẵn sàng. Không thể xóa dữ liệu 3D vào lúc này.'
      );
    }
  },

  /**
   * Ghi nhật ký hệ thống (system_audit_logs). Chỉ lưu băm SHA-256 của IP, không lưu IP thô / ảnh.
   */
  async logAuditAction(data: { userId: string; actionType: string; ipAddress?: string }): Promise<void> {
    if (!(await isDbAvailable())) return;
    const ipHash = crypto
      .createHash('sha256')
      .update(data.ipAddress || 'unknown-ip')
      .digest('hex');
    try {
      await query(
        `INSERT INTO system_audit_logs (user_id, action_type, execution_time_ms, zero_retention_flag, ip_address_hash, created_at)
         VALUES ($1, $2, 0, TRUE, $3, NOW())`,
        [data.userId, data.actionType, ipHash]
      );
    } catch (err) {
      console.warn('[auth audit] could not write audit log:', err);
    }
  },

  async getSecuritySettings(): Promise<{
    admin2faEnabled: boolean;
    maxFailedLoginAttempts: number;
    lockoutDurationMinutes: number;
    updatedAt: string | null;
  }> {
    const defaults = {
      admin2faEnabled: false,
      maxFailedLoginAttempts: 5,
      lockoutDurationMinutes: 15,
      updatedAt: null,
    };
    if (!(await isDbAvailable())) return defaults;
    try {
      const rows = await query<{
        admin_2fa_enabled: boolean;
        max_failed_login_attempts: number;
        lockout_duration_minutes: number;
        updated_at: Date;
      }>(
        `SELECT admin_2fa_enabled, max_failed_login_attempts, lockout_duration_minutes, updated_at
         FROM auth_security_settings
         WHERE id = 'default'
         LIMIT 1`
      );
      const r = rows[0];
      if (!r) return defaults;
      return {
        admin2faEnabled: Boolean(r.admin_2fa_enabled),
        maxFailedLoginAttempts: Math.max(3, Math.min(20, Number(r.max_failed_login_attempts) || 5)),
        lockoutDurationMinutes: Math.max(5, Math.min(120, Number(r.lockout_duration_minutes) || 15)),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
      };
    } catch {
      return defaults;
    }
  },

  async updateSecuritySettings(input: {
    admin2faEnabled: boolean;
    maxFailedLoginAttempts: number;
    lockoutDurationMinutes: number;
  }): Promise<{
    admin2faEnabled: boolean;
    maxFailedLoginAttempts: number;
    lockoutDurationMinutes: number;
    updatedAt: string;
  }> {
    const safeMaxAttempts = Math.max(3, Math.min(20, Math.round(Number(input.maxFailedLoginAttempts) || 5)));
    const safeLockoutMins = Math.max(5, Math.min(120, Math.round(Number(input.lockoutDurationMinutes) || 15)));
    const safe2fa = Boolean(input.admin2faEnabled);

    if (!(await isDbAvailable())) {
      return {
        admin2faEnabled: safe2fa,
        maxFailedLoginAttempts: safeMaxAttempts,
        lockoutDurationMinutes: safeLockoutMins,
        updatedAt: new Date().toISOString(),
      };
    }

    const rows = await query<{
      admin_2fa_enabled: boolean;
      max_failed_login_attempts: number;
      lockout_duration_minutes: number;
      updated_at: Date;
    }>(
      `INSERT INTO auth_security_settings (id, admin_2fa_enabled, max_failed_login_attempts, lockout_duration_minutes, updated_at)
       VALUES ('default', $1, $2, $3, NOW())
       ON CONFLICT (id) DO UPDATE SET
         admin_2fa_enabled = EXCLUDED.admin_2fa_enabled,
         max_failed_login_attempts = EXCLUDED.max_failed_login_attempts,
         lockout_duration_minutes = EXCLUDED.lockout_duration_minutes,
         updated_at = NOW()
       RETURNING admin_2fa_enabled, max_failed_login_attempts, lockout_duration_minutes, updated_at`,
      [safe2fa, safeMaxAttempts, safeLockoutMins]
    );
    const r = rows[0];
    return {
      admin2faEnabled: Boolean(r.admin_2fa_enabled),
      maxFailedLoginAttempts: Number(r.max_failed_login_attempts),
      lockoutDurationMinutes: Number(r.lockout_duration_minutes),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  },
};

