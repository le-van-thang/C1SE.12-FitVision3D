-- =============================================================================
-- Migration: Admin System Settings (Commerce Rules, PayPal Escrow, Security, Maintenance)
-- Date: 2026-12-03
-- =============================================================================

-- 1. Commerce schema: extend platform_settings with dynamic platform rules, PayPal Escrow config, & maintenance mode
SET search_path TO commerce, public;

ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS standard_shipping_fee_vnd INTEGER NOT NULL DEFAULT 30000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS freeship_threshold_vnd INTEGER NOT NULL DEFAULT 1000000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS return_window_days INTEGER NOT NULL DEFAULT 14;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS shop_max_products_quota INTEGER NOT NULL DEFAULT 50;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS tier_silver_min_spend BIGINT NOT NULL DEFAULT 2000000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS tier_gold_min_spend BIGINT NOT NULL DEFAULT 5000000;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS tier_vip_min_spend BIGINT NOT NULL DEFAULT 15000000;

ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS paypal_vnd_rate INTEGER NOT NULL DEFAULT 25400;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS paypal_platform_fee_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0500;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS paypal_hold_days INTEGER NOT NULL DEFAULT 0;

ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS maintenance_message_vi TEXT NOT NULL DEFAULT 'Hệ thống FitVision 3D đang nâng cấp định kỳ để phục vụ bạn tốt hơn. Vui lòng quay lại sau ít phút!';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS maintenance_message_en TEXT NOT NULL DEFAULT 'FitVision 3D is undergoing scheduled maintenance. Please check back in a few minutes!';
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS ai_measurement_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Auth schema: isolated admin security & lockout policy table (no cross-schema joins)
SET search_path TO auth, public;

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
