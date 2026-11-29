-- Migration: Add Shop Settings & 3D Size Specs columns from PR #30 (compatible with Developer Clean Shop + PayPal flow)
-- Date: 2026-11-29

ALTER TABLE shops ALTER COLUMN logo_url TYPE TEXT;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS prep_time_days VARCHAR(60) NOT NULL DEFAULT '1–2 ngày làm việc';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS pickup_address VARCHAR(255);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS return_address VARCHAR(255);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS return_same_as_pickup BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS quick_reply_template TEXT;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS notify_new_order_email BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS notify_low_stock_email BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS size_specs JSONB;
