-- Migration: Ephemeral pending_registrations staging table with strict TTL (15 minutes).
-- Prevents unverified / SMTP-failed / abandoned registrations from polluting auth.users
-- or leaking names into independent Google OAuth logins.

CREATE TABLE IF NOT EXISTS auth.pending_registrations (
  email VARCHAR(255) PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pending_registrations_expires_at
  ON auth.pending_registrations (expires_at);
