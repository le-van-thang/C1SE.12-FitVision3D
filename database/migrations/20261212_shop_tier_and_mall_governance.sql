-- =============================================================================
-- Migration: 20261212_shop_tier_and_mall_governance.sql
-- Purpose: Add FitVision Mall application & legal verification fields to
--          commerce.shops so every newly approved shop starts as REGULAR,
--          auto-graduates to PREFERRED via real metrics, and applies for MALL
--          through Admin governance review.
-- =============================================================================

SET search_path TO commerce, public;

ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_application_status VARCHAR(25) NOT NULL DEFAULT 'NONE';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_business_name VARCHAR(180);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_tax_code VARCHAR(64);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_license_url TEXT;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_commitment_accepted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_applied_at TIMESTAMPTZ;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_reviewed_at TIMESTAMPTZ;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_reviewed_by UUID;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS mall_rejection_reason TEXT;

UPDATE shops
SET mall_application_status = 'APPROVED'
WHERE is_mall = TRUE AND mall_application_status = 'NONE';
