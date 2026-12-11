-- =============================================================================
-- Migration: 20261212_shop_vouchers_approval.sql
-- Purpose: Allow APPROVED Shop Owners to create shop-scoped vouchers requiring
--          Admin approval before customers can apply them strictly to that shop.
-- Schema: commerce
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS commerce;
SET search_path TO commerce, public;

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS shop_id UUID NULL REFERENCES shops(id) ON DELETE CASCADE;

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS shop_name VARCHAR(150) NULL;

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED';

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS reviewed_by UUID NULL;

ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_vouchers_approval_status'
  ) THEN
    ALTER TABLE vouchers
      ADD CONSTRAINT chk_vouchers_approval_status
      CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vouchers_shop_id ON vouchers(shop_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_approval_status ON vouchers(approval_status);
