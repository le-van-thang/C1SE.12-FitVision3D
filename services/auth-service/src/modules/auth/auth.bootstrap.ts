import { query } from '../../config/database.js';

let authBootstrapPromise: Promise<void> | null = null;

export async function ensureAuthSchema(): Promise<void> {
  if (authBootstrapPromise) return authBootstrapPromise;

  authBootstrapPromise = (async () => {
    try {
      await query(`
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE EXTENSION IF NOT EXISTS "pgcrypto";

        CREATE TABLE IF NOT EXISTS users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          email VARCHAR(254) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          full_name VARCHAR(100) NOT NULL,
          phone VARCHAR(15) NULL,
          role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'SHOP_OWNER', 'USER')),
          status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING_VERIFY', 'PENDING_APPROVAL', 'ACTIVE', 'LOCKED', 'BANNED')),
          failed_login_attempts INT NOT NULL DEFAULT 0,
          lockout_until TIMESTAMPTZ NULL,
          last_login_at TIMESTAMPTZ NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS refresh_tokens (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash VARCHAR(64) NOT NULL,
          token_family UUID NOT NULL,
          is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_refresh_token_hash ON refresh_tokens (token_hash);

        CREATE TABLE IF NOT EXISTS system_audit_logs (
          id BIGSERIAL PRIMARY KEY,
          user_id UUID NULL,
          measurement_id UUID NULL,
          action_type VARCHAR(120) NOT NULL,
          execution_time_ms INT NOT NULL DEFAULT 0,
          zero_retention_flag BOOLEAN NOT NULL DEFAULT TRUE,
          ip_address_hash VARCHAR(64) NOT NULL DEFAULT '0',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS auth_security_settings (
          id VARCHAR(40) PRIMARY KEY DEFAULT 'default',
          admin_2fa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          max_failed_login_attempts INTEGER NOT NULL DEFAULT 5,
          lockout_duration_minutes INTEGER NOT NULL DEFAULT 15,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        INSERT INTO auth_security_settings (id, admin_2fa_enabled, max_failed_login_attempts, lockout_duration_minutes)
        VALUES ('default', FALSE, 5, 15)
        ON CONFLICT (id) DO NOTHING;

        ALTER TABLE users ADD COLUMN IF NOT EXISTS status_before_lock VARCHAR(20) NULL;

        CREATE TABLE IF NOT EXISTS pending_registrations (
          email VARCHAR(255) PRIMARY KEY,
          full_name VARCHAR(100) NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_pending_registrations_expires_at
          ON pending_registrations (expires_at);
      `);
    } catch (err: any) {
      console.warn('[auth-service] Schema bootstrap notice:', err?.message || err);
      authBootstrapPromise = null;
    }
  })();

  return authBootstrapPromise;
}

