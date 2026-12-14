-- =============================================================================
-- FITVISION 3D (C1SE.12) — CLEAN EMPTY-CATALOG RESET (1 ADMIN + 2 SHOPS + 0 PRODUCTS + 0 USERS)
-- =============================================================================
-- Mục đích:
--   1. Xóa sạch toàn bộ tài khoản người dùng (USER), sản phẩm, combo, đơn hàng,
--      đánh giá, giỏ hàng, yêu thích, payout, số đo 3D và audit logs cũ.
--   2. Chỉ giữ đúng 2 shop sạch tên bình thường (Sartoria Milan [Mall] &
--      Nordic Thread [Standard]) ở trạng thái trắng tinh (0 sản phẩm, 0 combo)
--      để nhóm tự đăng nhập /shop nhập sản phẩm thật bằng tay.
--   3. Reset lại đúng 1 tài khoản Admin mặc định (admin@fitvision3d.com),
--      platform_settings, auth_security_settings, 7 voucher sàn & 10 bảng size ISO.
--
-- Mật khẩu mặc định (bcrypt rounds = 12):
--   - Admin: admin@fitvision3d.com          / AdminFitVision2026@
--   - Shop1: shop1.milan@fitvision3d.com    / ShopFitVision@2026
--   - Shop2: shop2.nordic@fitvision3d.com   / ShopFitVision@2026
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Xóa sạch dữ liệu đo 3D người dùng
TRUNCATE TABLE
  measurement.recommendations,
  measurement.mesh_parameters,
  measurement.measurements,
  measurement.measurement_jobs,
  measurement.biometric_inputs
RESTART IDENTITY CASCADE;

-- 2. Xóa sạch toàn bộ sản phẩm, combo, đơn hàng, đánh giá, payout, shop cũ
TRUNCATE TABLE
  commerce.membership_point_logs,
  commerce.user_memberships,
  commerce.wishlists,
  commerce.cart_items,
  commerce.product_reviews,
  commerce.shop_payouts,
  commerce.orders,
  commerce.shop_combo_items,
  commerce.shop_combos,
  commerce.vouchers,
  commerce.products,
  commerce.shops
RESTART IDENTITY CASCADE;

-- 3. Xóa sạch toàn bộ user, shop owner, admin cũ & audit logs
TRUNCATE TABLE
  auth.refresh_tokens,
  auth.otp_tokens,
  auth.user_profiles,
  auth.user_addresses,
  auth.user_preferences,
  auth.user_refund_banks,
  auth.user_paypal_accounts,
  auth.system_audit_logs,
  auth.users
RESTART IDENTITY CASCADE;

-- Reset cài đặt bảo mật Admin về mặc định sạch
DELETE FROM auth.auth_security_settings;
INSERT INTO auth.auth_security_settings (
  id, admin_2fa_enabled, max_failed_login_attempts, lockout_duration_minutes, updated_at
) VALUES (
  'default', FALSE, 5, 15, NOW()
);

-- 4. Tạo lại đúng 1 Admin + 2 Shop Owner mặc định (0 User thường)
INSERT INTO auth.users (
  id, email, password_hash, full_name, phone, role, status,
  failed_login_attempts, lockout_until, last_login_at, created_at, updated_at
) VALUES
  (
    '10000000-0000-4000-8000-000000000001',
    'admin@fitvision3d.com',
    crypt('AdminFitVision2026@', gen_salt('bf', 12)),
    'System Super Administrator',
    '0900000001',
    'ADMIN',
    'ACTIVE',
    0, NULL, NULL, NOW(), NOW()
  ),
  (
    '20000000-0000-4000-8000-000000000001',
    'shop1.milan@fitvision3d.com',
    crypt('ShopFitVision@2026', gen_salt('bf', 12)),
    'Trần Minh Quân',
    '0901112233',
    'SHOP_OWNER',
    'ACTIVE',
    0, NULL, NULL, NOW(), NOW()
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'shop2.nordic@fitvision3d.com',
    crypt('ShopFitVision@2026', gen_salt('bf', 12)),
    'Nguyễn Hải Đăng',
    '0904445566',
    'SHOP_OWNER',
    'ACTIVE',
    0, NULL, NULL, NOW(), NOW()
  );

-- 5. Reset cấu hình sàn (Admin platform_settings) về chuẩn mặc định
DELETE FROM commerce.platform_settings;
INSERT INTO commerce.platform_settings (
  id,
  marquee_enabled,
  marquee_items_vi,
  marquee_items_en,
  hero_badge_vi,
  hero_title_vi,
  hero_highlight_vi,
  standard_shipping_fee_vnd,
  freeship_threshold_vnd,
  return_window_days,
  shop_max_products_quota,
  tier_silver_min_spend,
  tier_gold_min_spend,
  tier_vip_min_spend,
  paypal_vnd_rate,
  paypal_platform_fee_rate,
  paypal_hold_days,
  maintenance_mode,
  ai_measurement_enabled,
  updated_at
) VALUES (
  'default',
  TRUE,
  '["Đo Size Chuẩn Nhân Trắc Học ISO 8559","Đổi sửa size vừa vặn miễn phí trong 14 ngày","Freeship hỏa tốc đơn hàng từ 1.000.000₫","Bảo mật ảnh xử lý tạm thời RAM 100%"]'::jsonb,
  '["ISO 8559-1 Anthropometric 3D Sizing","Free 14-Day Fit Adjustment Guarantee","Freeship Express Orders from 1,000,000₫","Zero-Retention In-Memory Image Privacy 100%"]'::jsonb,
  'NỀN TẢNG THỜI TRANG & ĐO SIZE 3D THẾ HỆ MỚI',
  'Phong Cách Chuẩn Phom',
  'Chuẩn Xác',
  30000,
  1000000,
  14,
  50,
  2000000,
  5000000,
  15000000,
  25400,
  0.0500,
  0,
  FALSE,
  TRUE,
  NOW()
);

-- 6. Tạo đúng 2 shop sạch (0 sản phẩm, 0 combo — để nhóm tự nhập tay)
INSERT INTO commerce.shops (
  id, owner_id, shop_name, brand_slug, phone_number, shop_address, contact_email,
  tagline, paypal_payout_email, status, is_verified, is_mall, operational_mode,
  approved_at, reviewed_at, created_at, updated_at
) VALUES
  (
    '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001',
    'Sartoria Milan',
    'sartoria-milan',
    '0901112233',
    '128 Đồng Khởi, Quận 1, TP. Hồ Chí Minh',
    'shop1.milan@fitvision3d.com',
    'Sơ mi Ai Cập, Đầm lụa & Quần tây Ready-to-Wear chuẩn Ý',
    'sb-shop1-milan@personal.example.com',
    'APPROVED',
    TRUE,
    TRUE,
    'ACTIVE',
    NOW(), NOW(), NOW(), NOW()
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    '20000000-0000-4000-8000-000000000002',
    'Nordic Thread',
    'nordic-thread',
    '0904445566',
    '45 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội',
    'shop2.nordic@fitvision3d.com',
    'Polo lụa Piqué, Blazer Linen & Chino co giãn Bắc Âu',
    'sb-shop2-nordic@personal.example.com',
    'APPROVED',
    TRUE,
    FALSE,
    'ACTIVE',
    NOW(), NOW(), NOW(), NOW()
  );

-- 7. Giữ 7 voucher sàn mặc định (used_count = 0)
INSERT INTO commerce.vouchers (
  code, discount_type, discount_value, title_vi, title_en, sub_vi, sub_en,
  is_active, show_on_storefront, min_order_amount, approval_status, used_count, created_at, updated_at
) VALUES
  ('FITVISION50', 'fixed', 50000, 'Giảm 50.000₫ cho mọi đơn từ 600K', '50,000₫ off orders from 600K', 'Áp dụng khi chọn size theo gợi ý AI ISO 8559', 'Applies with ISO 8559 AI size match', TRUE, TRUE, 600000, 'APPROVED', 0, NOW(), NOW()),
  ('FREESHIP3D', 'fixed', 35000, 'Freeship Hỏa Tốc + Đổi Size 14 Ngày', 'Free Express + 14-Day Fit Swap', 'Miễn phí hỗ trợ đổi size tận nhà toàn quốc', 'Complimentary nationwide door-to-door size exchange', TRUE, TRUE, 0, 'APPROVED', 0, NOW(), NOW()),
  ('FITVISION10', 'percent', 10, 'Giảm 10% toàn bộ đơn hàng Hội Viên', '10% off Member Store orders', 'Đặc quyền thành viên FitVision 3D', 'FitVision 3D Club exclusive privilege', TRUE, FALSE, 0, 'APPROVED', 0, NOW(), NOW()),
  ('CAPSTONE2026', 'fixed', 100000, 'Giảm 100.000₫ BST Capstone', '100,000₫ off Capstone Edit', 'Ưu đãi đặc biệt từ Ban Quản Trị sàn', 'Special platform campaign discount', TRUE, FALSE, 0, 'APPROVED', 0, NOW(), NOW()),
  ('FITMEMBER50', 'fixed', 50000, 'Ưu đãi Hội Viên mới 50.000₫', '50,000₫ Store Member voucher', 'Đổi bằng FitPoints trong mục Hội Viên', 'Redeemable with FitPoints', TRUE, FALSE, 0, 'APPROVED', 0, NOW(), NOW()),
  ('FITSILVER5', 'percent', 5, 'Giảm 5% đặc quyền Hội Viên Bạc', '5% Silver member discount', 'Dành cho khách hàng hạng Bạc trở lên', 'For Silver tier members & above', TRUE, FALSE, 0, 'APPROVED', 0, NOW(), NOW()),
  ('FITVIP150', 'fixed', 150000, 'Voucher 150.000₫ Hạng VIP', '150,000₫ VIP privilege', 'Ưu đãi riêng dành cho thành viên VIP', 'Exclusive 3D Fit VIP reward', TRUE, FALSE, 0, 'APPROVED', 0, NOW(), NOW());

-- 8. Khôi phục 10 bảng size tham chiếu chuẩn ISO
INSERT INTO measurement.brand_size_charts (
  category_id, brand_name, size_label, min_chest, max_chest, min_waist, max_waist, min_hip, max_hip, ease_tolerance_cm
) VALUES
  (1, 'Shopee Standard', 'S',   84, 88,  70, 74,  NULL, NULL, 2.0),
  (1, 'Shopee Standard', 'M',   88, 92,  74, 78,  NULL, NULL, 2.0),
  (1, 'Shopee Standard', 'L',   92, 96,  78, 82,  NULL, NULL, 2.0),
  (1, 'Shopee Standard', 'XL',  96, 100, 82, 86,  NULL, NULL, 2.0),
  (1, 'Shopee Standard', 'XXL', 100, 106, 86, 92, NULL, NULL, 2.0),
  (3, 'Shopee Standard', 'S',   NULL, NULL, 70, 74, 88, 92,   1.5),
  (3, 'Shopee Standard', 'M',   NULL, NULL, 74, 78, 92, 96,   1.5),
  (3, 'Shopee Standard', 'L',   NULL, NULL, 78, 82, 96, 100,  1.5),
  (3, 'Shopee Standard', 'XL',  NULL, NULL, 82, 86, 100, 104, 1.5),
  (3, 'Shopee Standard', 'XXL', NULL, NULL, 86, 92, 104, 110, 1.5)
ON CONFLICT DO NOTHING;

COMMIT;

-- Kiểm tra nhanh kết quả sau khi reset
SELECT
  (SELECT COUNT(*) FROM auth.users WHERE role = 'ADMIN') AS admins,
  (SELECT COUNT(*) FROM auth.users WHERE role = 'SHOP_OWNER') AS shop_owners,
  (SELECT COUNT(*) FROM auth.users WHERE role = 'USER') AS users,
  (SELECT COUNT(*) FROM commerce.shops) AS shops,
  (SELECT COUNT(*) FROM commerce.products) AS products,
  (SELECT COUNT(*) FROM commerce.shop_combos) AS combos,
  (SELECT COUNT(*) FROM commerce.orders) AS orders,
  (SELECT COUNT(*) FROM commerce.vouchers) AS vouchers;
