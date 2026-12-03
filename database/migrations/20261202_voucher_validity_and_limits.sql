-- =============================================================================
-- Migration: Real-time Voucher Validity, Min Order, Max Discount & Usage Limits
-- Date: 2026-12-02
-- =============================================================================

SET search_path TO commerce, public;

ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ NULL;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS min_order_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS max_discount_amount INTEGER NULL;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS usage_limit INTEGER NULL;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS used_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Align legacy FITVISION50 rule into authoritative DB column
UPDATE vouchers
SET min_order_amount = 600000
WHERE UPPER(code) = 'FITVISION50' AND min_order_amount = 0;

-- Standardize shops.prep_time_days default to canonical enum code (forward migration)
ALTER TABLE shops ALTER COLUMN prep_time_days SET DEFAULT '1_2_DAYS';

CREATE INDEX IF NOT EXISTS idx_vouchers_active_window
  ON vouchers (is_active, starts_at, expires_at);
