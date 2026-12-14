-- =============================================================================
-- FITVISION 3D (C1SE.12) — CLEAN DEMO RESET SCRIPT (1 ADMIN + 2 SHOPS + 0 USERS)
-- =============================================================================
-- Mục đích:
--   1. Xóa toàn bộ tài khoản người dùng (USER) và mọi dữ liệu đo 3D / giỏ hàng /
--      đơn hàng / đánh giá / giải ngân / nhật ký cũ.
--   2. Xóa toàn bộ tài khoản & dữ liệu shop cũ, chỉ khởi tạo lại đúng 2 shop
--      tên bình thường (Sartoria Milan [Mall] & Nordic Thread [Standard]) kèm
--      6 sản phẩm sạch (3 SP/shop) và 2 combo.
--   3. Reset lại đúng 1 tài khoản Admin mặc định (admin@fitvision3d.com) và toàn
--      bộ cấu hình sàn (platform_settings, auth_security_settings, 7 voucher sàn).
--
-- Mật khẩu mặc định (bcrypt rounds = 12):
--   - Admin: admin@fitvision3d.com          / AdminFitVision2026@
--   - Shop1: shop1.milan@fitvision3d.com    / ShopFitVision@2026
--   - Shop2: shop2.nordic@fitvision3d.com   / ShopFitVision@2026
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. XÓA SẠCH DỮ LIỆU ĐO 3D CỦA NGƯỜI DÙNG (GIỮ NGUYÊN BẢNG CHUẨN ISO 8559-1)
-- -----------------------------------------------------------------------------
TRUNCATE TABLE
  measurement.recommendations,
  measurement.mesh_parameters,
  measurement.measurements,
  measurement.measurement_jobs,
  measurement.biometric_inputs
RESTART IDENTITY CASCADE;

-- -----------------------------------------------------------------------------
-- 2. XÓA SẠCH DỮ LIỆU THƯƠNG MẠI (ĐƠN HÀNG, ĐÁNH GIÁ, PAYOUT, SHOP, COMBO, SP)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 3. XÓA TOÀN BỘ TÀI KHOẢN USER, SHOP CŨ, ADMIN CŨ & AUDIT LOGS TRONG SCHEMA AUTH
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 4. TẠO LẠI ĐÚNG 1 ADMIN MẶC ĐỊNH & 2 SHOP OWNER MẶC ĐỊNH (0 USER THƯỜNG)
-- -----------------------------------------------------------------------------
WITH inserted_users AS (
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
    )
  RETURNING id, email
)
SELECT * FROM inserted_users;

-- -----------------------------------------------------------------------------
-- 5. CẬP NHẬT LẠI CẤU HÌNH HỆ THỐNG ADMIN (PLATFORM SETTINGS) VỀ CHUẨN MẶC ĐỊNH
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 6. TẠO ĐÚNG 2 SHOP SẠCH TÊN BÌNH THƯỜNG ĐỂ TEST (1 MALL + 1 STANDARD)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 7. KHỞI TẠO 6 SẢN PHẨM SẠCH (3 SP/SHOP, 0 ĐÁNH GIÁ ẢO, 0 ĐƠN HÀNG)
-- -----------------------------------------------------------------------------
INSERT INTO commerce.products (
  id, shop_id, brand_name, name, name_en, slug, category, gender_target,
  price, sale_price, rating, reviews_count, fabric_material, fabric_material_en,
  stretch_type, image_url, secondary_image_url, description, description_en,
  is_bestseller, is_hidden, is_mall, variants, created_at, updated_at
) VALUES
  (
    'prod-01', '30000000-0000-4000-8000-000000000001', 'Sartoria Milan',
    'Áo Sơ Mi Oxford Dệt Nổi Royal Tailored', 'Royal Tailored Oxford Textured Shirt',
    'ao-so-mi-oxford-royal', 'shirt', 'male', 680000, 590000, 0, 0,
    '100% Giza Cotton Ai Cập (Sợi chải kỹ 80/2)', '100% Egyptian Giza Cotton (80/2 Combed Yarn)',
    'Không co giãn',
    'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80',
    'Chế tác từ sợi bông Giza quý hiếm dệt cấu trúc Oxford thanh lịch. Phom dáng Regular Slim tôn bờ vai và lồng ngực vững chãi, chống nhăn tự nhiên.',
    'Crafted from rare Egyptian Giza cotton with classic Oxford weave. Regular Slim silhouette highlights broad shoulders and firm chest with natural wrinkle resistance.',
    TRUE, FALSE, TRUE,
    '[{"id":"var-01-s","size_label":"S","color_name":"Trắng Sữa (Optic White)","color_hex":"#FAFAF9","sku":"OXF-WHT-S","stock":14,"spec":{"chest_cm":98,"waist_cm":84,"shoulder_cm":42,"length_cm":71,"ease_min_cm":3,"ease_max_cm":7}},{"id":"var-01-m","size_label":"M","color_name":"Trắng Sữa (Optic White)","color_hex":"#FAFAF9","sku":"OXF-WHT-M","stock":28,"spec":{"chest_cm":102,"waist_cm":88,"shoulder_cm":43.5,"length_cm":73,"ease_min_cm":4,"ease_max_cm":8}},{"id":"var-01-l","size_label":"L","color_name":"Trắng Sữa (Optic White)","color_hex":"#FAFAF9","sku":"OXF-WHT-L","stock":35,"spec":{"chest_cm":106,"waist_cm":92,"shoulder_cm":45,"length_cm":75,"ease_min_cm":4,"ease_max_cm":8}},{"id":"var-01-xl","size_label":"XL","color_name":"Trắng Sữa (Optic White)","color_hex":"#FAFAF9","sku":"OXF-WHT-XL","stock":12,"spec":{"chest_cm":110,"waist_cm":96,"shoulder_cm":46.5,"length_cm":76.5,"ease_min_cm":5,"ease_max_cm":9}}]'::jsonb,
    NOW(), NOW()
  ),
  (
    'prod-02', '30000000-0000-4000-8000-000000000002', 'Nordic Thread',
    'Áo Polo Dệt Kim Piqué Silk Blend', 'Piqué Silk Blend Knitted Polo',
    'ao-polo-pique-silk-blend', 'polo', 'male', 520000, NULL, 0, 0,
    '85% Cotton chải kỹ + 15% Lụa Tự Nhiên', '85% Combed Cotton + 15% Natural Silk',
    'Co giãn nhẹ (2-3%)',
    'https://images.unsplash.com/photo-1581655353564-df123a1eb820?auto=format&fit=crop&w=800&q=80',
    NULL,
    'Thiết kế cổ sơ mi dệt liền khối không quăn mép. Sự pha trộn lụa tự nhiên mang lại bề mặt bóng mờ quý phái và độ thoáng khí tuyệt đối.',
    'One-piece knitted shirt collar that never curls. Natural silk blend delivers understated luster and supreme all-day breathability.',
    TRUE, FALSE, FALSE,
    '[{"id":"var-02-s","size_label":"S","color_name":"Xanh Navy Hoàng Gia","color_hex":"#1E3A8A","sku":"POLO-NVY-S","stock":18,"spec":{"chest_cm":96,"waist_cm":82,"shoulder_cm":41.5,"length_cm":69,"ease_min_cm":2,"ease_max_cm":6}},{"id":"var-02-m","size_label":"M","color_name":"Xanh Navy Hoàng Gia","color_hex":"#1E3A8A","sku":"POLO-NVY-M","stock":22,"spec":{"chest_cm":100,"waist_cm":86,"shoulder_cm":43,"length_cm":71,"ease_min_cm":3,"ease_max_cm":6.5}},{"id":"var-02-l","size_label":"L","color_name":"Xanh Navy Hoàng Gia","color_hex":"#1E3A8A","sku":"POLO-NVY-L","stock":40,"spec":{"chest_cm":104,"waist_cm":90,"shoulder_cm":44.5,"length_cm":73,"ease_min_cm":3,"ease_max_cm":7}},{"id":"var-02-xl","size_label":"XL","color_name":"Xanh Navy Hoàng Gia","color_hex":"#1E3A8A","sku":"POLO-NVY-XL","stock":9,"spec":{"chest_cm":108,"waist_cm":94,"shoulder_cm":46,"length_cm":74.5,"ease_min_cm":4,"ease_max_cm":8}}]'::jsonb,
    NOW(), NOW()
  ),
  (
    'prod-03', '30000000-0000-4000-8000-000000000001', 'Sartoria Milan',
    'Quần Tây Tapered Fit Xếp Ly Đôi Ý', 'Italian Double-Pleated Tapered Trousers',
    'quan-tay-tapered-y', 'pants', 'male', 850000, 765000, 0, 0,
    'Wool Blend Cao Cấp (70% Wool Úc + 30% Spun Poly)', 'Premium Australian Wool Blend (70% Wool + 30% Spun Poly)',
    'Co giãn nhẹ (2-3%)',
    'https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=800&q=80',
    NULL,
    'Thiết kế cạp cao Gurkha kèm đai chỉnh hông Side-adjusters không cần thắt lưng. Phom dáng xếp ly đôi buông rủ thanh lịch kéo dài đôi chân.',
    'Gurkha high-rise waistband with side-adjusters for a clean beltless look. Double forward pleats create an elegant drape that elongates leg lines.',
    FALSE, FALSE, TRUE,
    '[{"id":"var-03-s","size_label":"S","color_name":"Xám Khói Charcoal","color_hex":"#334155","sku":"TR-CHR-S","stock":10,"spec":{"chest_cm":0,"waist_cm":78,"hip_cm":96,"shoulder_cm":0,"length_cm":97,"ease_min_cm":1,"ease_max_cm":4}},{"id":"var-03-m","size_label":"M","color_name":"Xám Khói Charcoal","color_hex":"#334155","sku":"TR-CHR-M","stock":25,"spec":{"chest_cm":0,"waist_cm":82,"hip_cm":100,"shoulder_cm":0,"length_cm":99,"ease_min_cm":2,"ease_max_cm":4.5}},{"id":"var-03-l","size_label":"L","color_name":"Xám Khói Charcoal","color_hex":"#334155","sku":"TR-CHR-L","stock":30,"spec":{"chest_cm":0,"waist_cm":86,"hip_cm":104,"shoulder_cm":0,"length_cm":101,"ease_min_cm":2,"ease_max_cm":5}},{"id":"var-03-xl","size_label":"XL","color_name":"Xám Khói Charcoal","color_hex":"#334155","sku":"TR-CHR-XL","stock":8,"spec":{"chest_cm":0,"waist_cm":90,"hip_cm":108,"shoulder_cm":0,"length_cm":102.5,"ease_min_cm":2,"ease_max_cm":5}}]'::jsonb,
    NOW(), NOW()
  ),
  (
    'prod-04', '30000000-0000-4000-8000-000000000001', 'Sartoria Milan',
    'Đầm Lụa Satin Cổ Đổ Silk Bias Cut', 'Mulberry Silk Cowl-Neck Bias Cut Dress',
    'dam-lua-satin-co-do', 'dress', 'female', 1250000, NULL, 0, 0,
    '100% Lụa Tằm Dâu Mulberry Satin 19 Momme', '100% Mulberry Silk Satin 19 Momme',
    'Không co giãn',
    'https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=800&q=80',
    NULL,
    'Kỹ thuật cắt xéo vải Bias-cut độc quyền ôm sát từng đường cong cơ thể mà không gây bó thắt. Cổ đổ quyến rũ tôn xương quai xanh.',
    'Proprietary bias-cut technique wraps natural curves gracefully without tightness. Dramatic cowl neck gracefully frames the collarbone.',
    FALSE, FALSE, TRUE,
    '[{"id":"var-04-xs","size_label":"XS","color_name":"Vàng Champagne Ánh Kim","color_hex":"#FDE68A","sku":"DRS-GLD-XS","stock":6,"spec":{"chest_cm":82,"waist_cm":64,"hip_cm":88,"shoulder_cm":37,"length_cm":118,"ease_min_cm":1.5,"ease_max_cm":4}},{"id":"var-04-s","size_label":"S","color_name":"Vàng Champagne Ánh Kim","color_hex":"#FDE68A","sku":"DRS-GLD-S","stock":14,"spec":{"chest_cm":86,"waist_cm":68,"hip_cm":92,"shoulder_cm":38,"length_cm":120,"ease_min_cm":2,"ease_max_cm":4.5}},{"id":"var-04-m","size_label":"M","color_name":"Vàng Champagne Ánh Kim","color_hex":"#FDE68A","sku":"DRS-GLD-M","stock":18,"spec":{"chest_cm":90,"waist_cm":72,"hip_cm":96,"shoulder_cm":39,"length_cm":122,"ease_min_cm":2,"ease_max_cm":5}},{"id":"var-04-l","size_label":"L","color_name":"Vàng Champagne Ánh Kim","color_hex":"#FDE68A","sku":"DRS-GLD-L","stock":7,"spec":{"chest_cm":94,"waist_cm":76,"hip_cm":100,"shoulder_cm":40.5,"length_cm":123.5,"ease_min_cm":2,"ease_max_cm":5}}]'::jsonb,
    NOW(), NOW()
  ),
  (
    'prod-05', '30000000-0000-4000-8000-000000000002', 'Nordic Thread',
    'Áo Blazer Cấu Trúc Nhẹ Deconstructed Linen', 'Deconstructed French Linen Lightweight Blazer',
    'ao-blazer-linen-deconstructed', 'blazer', 'unisex', 1850000, 1650000, 0, 0,
    '100% Linen Thuần Pháp (Normandy Flax 240gsm)', '100% French Normandy Flax Linen (240gsm)',
    'Không co giãn',
    'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80',
    NULL,
    'Loại bỏ hoàn toàn đệm vai cứng nhắc, hoàn thiện nửa lót mang lại cảm giác nhẹ bẫng và bay bổng trong tiết trời hè thu.',
    'Zero rigid shoulder pads with semi-lined construction for an airy, weightless feel through summer and autumn.',
    FALSE, FALSE, FALSE,
    '[{"id":"var-05-s","size_label":"S","color_name":"Nâu Cát Mộc (Sand Beige)","color_hex":"#D7C4B7","sku":"BLZ-SND-S","stock":8,"spec":{"chest_cm":100,"waist_cm":88,"shoulder_cm":43,"length_cm":72,"ease_min_cm":5,"ease_max_cm":9}},{"id":"var-05-m","size_label":"M","color_name":"Nâu Cát Mộc (Sand Beige)","color_hex":"#D7C4B7","sku":"BLZ-SND-M","stock":15,"spec":{"chest_cm":104,"waist_cm":92,"shoulder_cm":44.5,"length_cm":74,"ease_min_cm":5,"ease_max_cm":10}},{"id":"var-05-l","size_label":"L","color_name":"Nâu Cát Mộc (Sand Beige)","color_hex":"#D7C4B7","sku":"BLZ-SND-L","stock":20,"spec":{"chest_cm":108,"waist_cm":96,"shoulder_cm":46,"length_cm":76,"ease_min_cm":6,"ease_max_cm":10.5}},{"id":"var-05-xl","size_label":"XL","color_name":"Nâu Cát Mộc (Sand Beige)","color_hex":"#D7C4B7","sku":"BLZ-SND-XL","stock":5,"spec":{"chest_cm":112,"waist_cm":100,"shoulder_cm":47.5,"length_cm":77.5,"ease_min_cm":6,"ease_max_cm":11}}]'::jsonb,
    NOW(), NOW()
  ),
  (
    'prod-06', '30000000-0000-4000-8000-000000000002', 'Nordic Thread',
    'Quần Chino Slim Tapered Vải Cotton Co Giãn', 'Stretch Cotton Twill Slim Tapered Chinos',
    'quan-chino-cotton-stretch', 'pants', 'male', 590000, NULL, 0, 0,
    '97% Cotton chéo Twill + 3% Elastane', '97% Cotton Twill + 3% Elastane Comfort Stretch',
    'Co giãn tốt (4-way)',
    'https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=800&q=80',
    NULL,
    'Chất vải chéo Twill bền bỉ bổ sung sợi co giãn giúp đứng ngồi vận động thoải mái mà không bị gãy ly quần.',
    'Robust twill weave infused with elastane stretch ensures crisp creases and ease of movement between sitting and walking.',
    FALSE, FALSE, FALSE,
    '[{"id":"var-06-s","size_label":"S","color_name":"Xanh Rêu Ôliu (Olive Drab)","color_hex":"#556B2F","sku":"CHN-OLV-S","stock":12,"spec":{"chest_cm":0,"waist_cm":76,"hip_cm":94,"shoulder_cm":0,"length_cm":96,"ease_min_cm":1,"ease_max_cm":3.5}},{"id":"var-06-m","size_label":"M","color_name":"Xanh Rêu Ôliu (Olive Drab)","color_hex":"#556B2F","sku":"CHN-OLV-M","stock":24,"spec":{"chest_cm":0,"waist_cm":80,"hip_cm":98,"shoulder_cm":0,"length_cm":98,"ease_min_cm":1.5,"ease_max_cm":4}},{"id":"var-06-l","size_label":"L","color_name":"Xanh Rêu Ôliu (Olive Drab)","color_hex":"#556B2F","sku":"CHN-OLV-L","stock":28,"spec":{"chest_cm":0,"waist_cm":84,"hip_cm":102,"shoulder_cm":0,"length_cm":100,"ease_min_cm":2,"ease_max_cm":4.5}},{"id":"var-06-xl","size_label":"XL","color_name":"Xanh Rêu Ôliu (Olive Drab)","color_hex":"#556B2F","sku":"CHN-OLV-XL","stock":14,"spec":{"chest_cm":0,"waist_cm":88,"hip_cm":106,"shoulder_cm":0,"length_cm":101.5,"ease_min_cm":2,"ease_max_cm":5}}]'::jsonb,
    NOW(), NOW()
  );

-- -----------------------------------------------------------------------------
-- 8. KHỞI TẠO 2 COMBO SẠCH (1 COMBO / SHOP) & 7 VOUCHER SÀN MẶC ĐỊNH
-- -----------------------------------------------------------------------------
INSERT INTO commerce.shop_combos (
  id, shop_id, title_vi, title_en, subtitle_vi, subtitle_en, discount_amount_vnd, is_active, created_at, updated_at
) VALUES
  (
    'combo-milan-office',
    '30000000-0000-4000-8000-000000000001',
    'Bộ Công Sở Milan Chuẩn Phom Ý',
    'Milan Office Signature Set',
    'Sơ Mi Oxford Ai Cập + Quần Tây Xếp Ly Đôi Ý',
    'Egyptian Oxford Shirt + Australian Wool Trousers',
    175000, TRUE, NOW(), NOW()
  ),
  (
    'combo-nordic-casual',
    '30000000-0000-4000-8000-000000000002',
    'Bộ Smart-Casual Bắc Âu Thanh Lịch',
    'Nordic Smart-Casual Signature Set',
    'Áo Polo Lụa Piqué + Quần Chino Co Giãn 4 Chiều',
    'Piqué Silk Blend Polo + 4-Way Stretch Chinos',
    150000, TRUE, NOW(), NOW()
  );

INSERT INTO commerce.shop_combo_items (combo_id, product_id, required_quantity, sort_order) VALUES
  ('combo-milan-office', 'prod-01', 1, 1),
  ('combo-milan-office', 'prod-03', 1, 2),
  ('combo-nordic-casual', 'prod-02', 1, 1),
  ('combo-nordic-casual', 'prod-06', 1, 2);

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

-- -----------------------------------------------------------------------------
-- 9. KHÔI PHỤC BẢNG SIZE THAM CHIẾU CHUẨN TRONG SCHEMA MEASUREMENT
-- -----------------------------------------------------------------------------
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
SELECT email, role, status, full_name FROM auth.users ORDER BY role, email;
SELECT shop_name, brand_slug, is_mall, status FROM commerce.shops ORDER BY shop_name;
SELECT p.id, s.shop_name, p.name, p.reviews_count FROM commerce.products p JOIN commerce.shops s ON s.id = p.shop_id ORDER BY p.id;
SELECT
  (SELECT COUNT(*) FROM auth.users WHERE role = 'USER') AS users_count,
  (SELECT COUNT(*) FROM auth.users WHERE role = 'SHOP_OWNER') AS shop_owners_count,
  (SELECT COUNT(*) FROM auth.users WHERE role = 'ADMIN') AS admins_count,
  (SELECT COUNT(*) FROM commerce.orders) AS orders_count,
  (SELECT COUNT(*) FROM commerce.product_reviews) AS reviews_count,
  (SELECT COUNT(*) FROM commerce.shop_payouts) AS payouts_count,
  (SELECT COUNT(*) FROM measurement.measurements) AS measurements_count;
