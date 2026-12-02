-- ============================================================================
-- FitVision 3D - Cleanup Bespoke/Tailor Legacy & Add Missing Persistent Tables
-- 1. Drop unused bespoke/tailor columns from commerce.products & commerce.orders
-- 2. Add auth.otp_tokens for persistent OTP storage across service restarts
-- 3. Add commerce.cart_items & commerce.wishlists for cross-device persistence
-- ============================================================================

ALTER TABLE commerce.products DROP COLUMN IF EXISTS is_bespoke;
ALTER TABLE commerce.orders DROP COLUMN IF EXISTS has_bespoke_items;

CREATE TABLE IF NOT EXISTS auth.otp_tokens (
  email VARCHAR(255) NOT NULL,
  otp_type VARCHAR(30) NOT NULL,
  code VARCHAR(12) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (email, otp_type)
);

ALTER TABLE auth.otp_tokens ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_otp_tokens_expires ON auth.otp_tokens (expires_at);

CREATE TABLE IF NOT EXISTS commerce.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(128) NOT NULL,
  product_id VARCHAR(128) NOT NULL,
  variant_sku VARCHAR(128) NOT NULL DEFAULT '',
  size_label VARCHAR(32) NOT NULL,
  color_name VARCHAR(64) NOT NULL DEFAULT '',
  color_hex VARCHAR(32) NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, product_id, size_label, color_hex)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_user ON commerce.cart_items (user_id);

CREATE TABLE IF NOT EXISTS commerce.wishlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(128) NOT NULL,
  product_id VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_wishlists_user ON commerce.wishlists (user_id);
