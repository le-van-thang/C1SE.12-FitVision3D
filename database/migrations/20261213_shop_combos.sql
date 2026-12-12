-- ============================================================================
-- Migration: 20261213_shop_combos.sql
-- Scope: commerce schema ONLY (zero cross-schema JOINs, strictly idempotent)
-- Purpose:
--   1. Create commerce.shop_combos & commerce.shop_combo_items for real
--      shop-owned bundle discounts (fixed VND amount, same shop_id enforced).
--   2. Add combo & discount snapshot columns to commerce.orders so historical
--      orders, refunds, and payouts remain immutable if a combo is edited later.
--   3. Idempotently seed 2 sample combos using real same-shop products
--      (prod-01 + prod-03 for Sartoria Milan, prod-02 + prod-06 for Nordic Thread).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS commerce;
SET search_path TO commerce, public;

CREATE TABLE IF NOT EXISTS shop_combos (
  id VARCHAR(64) PRIMARY KEY,
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  title_vi TEXT NOT NULL,
  title_en TEXT NOT NULL,
  subtitle_vi TEXT NOT NULL DEFAULT '',
  subtitle_en TEXT NOT NULL DEFAULT '',
  discount_amount_vnd INTEGER NOT NULL CHECK (discount_amount_vnd > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shop_combo_items (
  combo_id VARCHAR(64) NOT NULL REFERENCES shop_combos(id) ON DELETE CASCADE,
  product_id VARCHAR(50) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  required_quantity INTEGER NOT NULL DEFAULT 1 CHECK (required_quantity > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (combo_id, product_id)
);

CREATE OR REPLACE FUNCTION enforce_shop_combo_item_same_shop()
RETURNS TRIGGER AS $$
DECLARE
  v_combo_shop_id UUID;
  v_product_shop_id UUID;
BEGIN
  SELECT shop_id INTO v_combo_shop_id FROM commerce.shop_combos WHERE id = NEW.combo_id;
  SELECT shop_id INTO v_product_shop_id FROM commerce.products WHERE id = NEW.product_id;

  IF v_combo_shop_id IS NULL OR v_product_shop_id IS NULL OR v_combo_shop_id <> v_product_shop_id THEN
    RAISE EXCEPTION 'Combo item product % must belong to the same shop (%) as combo %',
      NEW.product_id, v_combo_shop_id, NEW.combo_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shop_combo_items_same_shop ON shop_combo_items;
CREATE TRIGGER trg_shop_combo_items_same_shop
  BEFORE INSERT OR UPDATE ON shop_combo_items
  FOR EACH ROW
  EXECUTE FUNCTION enforce_shop_combo_item_same_shop();

ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS applied_combo_id VARCHAR(64) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS combo_discount_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_source VARCHAR(20) NOT NULL DEFAULT 'NONE';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_refund_id VARCHAR(64) NULL;

CREATE INDEX IF NOT EXISTS idx_shop_combos_shop_active ON shop_combos (shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_shop_combo_items_product ON shop_combo_items (product_id);
CREATE INDEX IF NOT EXISTS idx_orders_applied_combo_id ON orders (applied_combo_id);

-- Idempotent seed: Combo 1 (Sartoria Milan: prod-01 + prod-03, -175,000 VND)
DO $$
DECLARE
  v_shop_1 UUID;
  v_shop_2 UUID;
BEGIN
  SELECT shop_id INTO v_shop_1 FROM commerce.products WHERE id = 'prod-01';
  SELECT shop_id INTO v_shop_2 FROM commerce.products WHERE id = 'prod-03';
  IF v_shop_1 IS NOT NULL AND v_shop_1 = v_shop_2 THEN
    INSERT INTO commerce.shop_combos (
      id, shop_id, title_vi, title_en, subtitle_vi, subtitle_en, discount_amount_vnd, is_active
    ) VALUES (
      'combo-milan-office',
      v_shop_1,
      'Bộ Công Sở Milan Chuẩn Phom Ý',
      'Milan Office Signature Set',
      'Sơ Mi Oxford Ai Cập + Quần Tây Xếp Ly Đôi Úc',
      'Egyptian Oxford Shirt + Australian Wool Trousers',
      175000,
      TRUE
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO commerce.shop_combo_items (combo_id, product_id, required_quantity, sort_order)
    VALUES
      ('combo-milan-office', 'prod-01', 1, 1),
      ('combo-milan-office', 'prod-03', 1, 2)
    ON CONFLICT (combo_id, product_id) DO NOTHING;
  END IF;
END $$;

-- Idempotent seed: Combo 2 (Nordic Thread: prod-02 + prod-06, -150,000 VND)
DO $$
DECLARE
  v_shop_1 UUID;
  v_shop_2 UUID;
BEGIN
  SELECT shop_id INTO v_shop_1 FROM commerce.products WHERE id = 'prod-02';
  SELECT shop_id INTO v_shop_2 FROM commerce.products WHERE id = 'prod-06';
  IF v_shop_1 IS NOT NULL AND v_shop_1 = v_shop_2 THEN
    INSERT INTO commerce.shop_combos (
      id, shop_id, title_vi, title_en, subtitle_vi, subtitle_en, discount_amount_vnd, is_active
    ) VALUES (
      'combo-nordic-casual',
      v_shop_1,
      'Bộ Smart-Casual Bắc Âu Thanh Lịch',
      'Nordic Smart-Casual Signature Set',
      'Áo Polo Lụa Piqué + Quần Chino Co Giãn 4 Chiều',
      'Piqué Silk Blend Polo + 4-Way Stretch Chinos',
      150000,
      TRUE
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO commerce.shop_combo_items (combo_id, product_id, required_quantity, sort_order)
    VALUES
      ('combo-nordic-casual', 'prod-02', 1, 1),
      ('combo-nordic-casual', 'prod-06', 1, 2)
    ON CONFLICT (combo_id, product_id) DO NOTHING;
  END IF;
END $$;
