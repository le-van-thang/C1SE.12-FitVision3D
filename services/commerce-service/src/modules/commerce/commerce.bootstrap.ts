import crypto from 'crypto';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authInternalClient } from '../../services/internalClients.js';

const SEED_MARQUEE_VI = [
  'Đo Size Chuẩn Nhân Trắc Học ISO 8559',
  'Đổi sửa size vừa vặn miễn phí trong 14 ngày',
  'Freeship hỏa tốc đơn hàng từ 1.000.000₫',
  'Bảo mật ảnh xử lý tạm thời RAM 100%',
];

const SEED_MARQUEE_EN = [
  'ISO 8559-1 Anthropometric 3D Sizing',
  'Free 14-Day Fit Adjustment Guarantee',
  'Freeship Express Orders from 1,000,000₫',
  'Zero-Retention In-Memory Image Privacy 100%',
];

const SEED_VOUCHERS = [
  {
    code: 'FITVISION50',
    discount_type: 'fixed',
    discount_value: 50000,
    title_vi: 'Giảm 50.000₫ cho mọi đơn từ 600K',
    title_en: '50,000₫ off orders from 600K',
    sub_vi: 'Áp dụng khi chọn size theo gợi ý AI ISO 8559',
    sub_en: 'Applies with ISO 8559 AI size match',
    is_active: true,
    show_on_storefront: true,
  },
  {
    code: 'FREESHIP3D',
    discount_type: 'fixed',
    discount_value: 35000,
    title_vi: 'Freeship Hỏa Tốc + Đổi Size 14 Ngày',
    title_en: 'Free Express + 14-Day Fit Swap',
    sub_vi: 'Miễn phí hỗ trợ đổi size tận nhà toàn quốc',
    sub_en: 'Complimentary nationwide door-to-door size exchange',
    is_active: true,
    show_on_storefront: true,
  },
  {
    code: 'FITVISION10',
    discount_type: 'percent',
    discount_value: 10,
    title_vi: 'Giảm 10% toàn bộ đơn hàng Hội Viên',
    title_en: '10% off Member Store orders',
    sub_vi: 'Đặc quyền thành viên FitVision 3D',
    sub_en: 'FitVision 3D Club exclusive privilege',
    is_active: true,
    show_on_storefront: false,
  },
  {
    code: 'CAPSTONE2026',
    discount_type: 'fixed',
    discount_value: 100000,
    title_vi: 'Giảm 100.000₫ BST Capstone',
    title_en: '100,000₫ off Capstone Edit',
    sub_vi: 'Ưu đãi đặc biệt từ Ban Quản Trị sàn',
    sub_en: 'Special platform campaign discount',
    is_active: true,
    show_on_storefront: false,
  },
  {
    code: 'FITMEMBER50',
    discount_type: 'fixed',
    discount_value: 50000,
    title_vi: 'Ưu đãi Hội Viên mới 50.000₫',
    title_en: '50,000₫ Store Member voucher',
    sub_vi: 'Đổi bằng FitPoints trong mục Hội Viên',
    sub_en: 'Redeemable with FitPoints',
    is_active: true,
    show_on_storefront: false,
  },
  {
    code: 'FITSILVER5',
    discount_type: 'percent',
    discount_value: 5,
    title_vi: 'Giảm 5% đặc quyền Hội Viên Bạc',
    title_en: '5% Silver member discount',
    sub_vi: 'Dành cho khách hàng hạng Bạc trở lên',
    sub_en: 'For Silver tier members & above',
    is_active: true,
    show_on_storefront: false,
  },
  {
    code: 'FITVIP150',
    discount_type: 'fixed',
    discount_value: 150000,
    title_vi: 'Voucher 150.000₫ Hạng VIP',
    title_en: '150,000₫ VIP privilege',
    sub_vi: 'Ưu đãi riêng dành cho thành viên VIP',
    sub_en: 'Exclusive 3D Fit VIP reward',
    is_active: true,
    show_on_storefront: false,
  },
];

const SEED_PRODUCTS = [
  {
    id: 'prod-01',
    brand_name: 'Sartoria Milan',
    name: 'Áo Sơ Mi Oxford Dệt Nổi Royal Tailored',
    name_en: 'Royal Tailored Oxford Textured Shirt',
    slug: 'ao-so-mi-oxford-royal',
    category: 'shirt',
    gender_target: 'male',
    price: 680000,
    sale_price: 590000,
    rating: 0,
    reviews_count: 0,
    fabric_material: '100% Giza Cotton Ai Cập (Sợi chải kỹ 80/2)',
    fabric_material_en: '100% Egyptian Giza Cotton (80/2 Combed Yarn)',
    stretch_type: 'Không co giãn',
    image_url: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80',
    description:
      'Chế tác từ sợi bông Giza quý hiếm dệt cấu trúc Oxford thanh lịch. Phom dáng Regular Slim tôn bờ vai và lồng ngực vững chãi, chống nhăn tự nhiên.',
    description_en:
      'Crafted from rare Egyptian Giza cotton with classic Oxford weave. Regular Slim silhouette highlights broad shoulders and firm chest with natural wrinkle resistance.',
    is_bestseller: true,
    variants: [
      { id: 'var-01-s', size_label: 'S', color_name: 'Trắng Sữa (Optic White)', color_hex: '#FAFAF9', sku: 'OXF-WHT-S', stock: 14, spec: { chest_cm: 98, waist_cm: 84, shoulder_cm: 42, length_cm: 71, ease_min_cm: 3, ease_max_cm: 7 } },
      { id: 'var-01-m', size_label: 'M', color_name: 'Trắng Sữa (Optic White)', color_hex: '#FAFAF9', sku: 'OXF-WHT-M', stock: 28, spec: { chest_cm: 102, waist_cm: 88, shoulder_cm: 43.5, length_cm: 73, ease_min_cm: 4, ease_max_cm: 8 } },
      { id: 'var-01-l', size_label: 'L', color_name: 'Trắng Sữa (Optic White)', color_hex: '#FAFAF9', sku: 'OXF-WHT-L', stock: 35, spec: { chest_cm: 106, waist_cm: 92, shoulder_cm: 45, length_cm: 75, ease_min_cm: 4, ease_max_cm: 8 } },
      { id: 'var-01-xl', size_label: 'XL', color_name: 'Trắng Sữa (Optic White)', color_hex: '#FAFAF9', sku: 'OXF-WHT-XL', stock: 12, spec: { chest_cm: 110, waist_cm: 96, shoulder_cm: 46.5, length_cm: 76.5, ease_min_cm: 5, ease_max_cm: 9 } },
    ],
  },
  {
    id: 'prod-02',
    brand_name: 'Nordic Thread',
    name: 'Áo Polo Dệt Kim Piqué Silk Blend',
    name_en: 'Piqué Silk Blend Knitted Polo',
    slug: 'ao-polo-pique-silk-blend',
    category: 'polo',
    gender_target: 'male',
    price: 520000,
    sale_price: null,
    rating: 0,
    reviews_count: 0,
    fabric_material: '85% Cotton chải kỹ + 15% Lụa Tự Nhiên',
    fabric_material_en: '85% Combed Cotton + 15% Natural Silk',
    stretch_type: 'Co giãn nhẹ (2-3%)',
    image_url: 'https://images.unsplash.com/photo-1581655353564-df123a1eb820?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: null,
    description:
      'Thiết kế cổ sơ mi dệt liền khối không quăn mép. Sự pha trộn lụa tự nhiên mang lại bề mặt bóng mờ quý phái và độ thoáng khí tuyệt đối.',
    description_en:
      'One-piece knitted shirt collar that never curls. Natural silk blend delivers understated luster and supreme all-day breathability.',
    is_bestseller: true,
    variants: [
      { id: 'var-02-s', size_label: 'S', color_name: 'Xanh Navy Hoàng Gia', color_hex: '#1E3A8A', sku: 'POLO-NVY-S', stock: 18, spec: { chest_cm: 96, waist_cm: 82, shoulder_cm: 41.5, length_cm: 69, ease_min_cm: 2, ease_max_cm: 6 } },
      { id: 'var-02-m', size_label: 'M', color_name: 'Xanh Navy Hoàng Gia', color_hex: '#1E3A8A', sku: 'POLO-NVY-M', stock: 22, spec: { chest_cm: 100, waist_cm: 86, shoulder_cm: 43, length_cm: 71, ease_min_cm: 3, ease_max_cm: 6.5 } },
      { id: 'var-02-l', size_label: 'L', color_name: 'Xanh Navy Hoàng Gia', color_hex: '#1E3A8A', sku: 'POLO-NVY-L', stock: 40, spec: { chest_cm: 104, waist_cm: 90, shoulder_cm: 44.5, length_cm: 73, ease_min_cm: 3, ease_max_cm: 7 } },
      { id: 'var-02-xl', size_label: 'XL', color_name: 'Xanh Navy Hoàng Gia', color_hex: '#1E3A8A', sku: 'POLO-NVY-XL', stock: 9, spec: { chest_cm: 108, waist_cm: 94, shoulder_cm: 46, length_cm: 74.5, ease_min_cm: 4, ease_max_cm: 8 } },
    ],
  },
  {
    id: 'prod-03',
    brand_name: 'Sartoria Milan',
    name: 'Quần Tây Tapered Fit Xếp Ly Đôi Ý',
    name_en: 'Italian Double-Pleated Tapered Trousers',
    slug: 'quan-tay-tapered-y',
    category: 'pants',
    gender_target: 'male',
    price: 850000,
    sale_price: 765000,
    rating: 0,
    reviews_count: 0,
    fabric_material: 'Wool Blend Cao Cấp (70% Wool Úc + 30% Spun Poly)',
    fabric_material_en: 'Premium Australian Wool Blend (70% Wool + 30% Spun Poly)',
    stretch_type: 'Co giãn nhẹ (2-3%)',
    image_url: 'https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: null,
    description:
      'Thiết kế cạp cao Gurkha kèm đai chỉnh hông Side-adjusters không cần thắt lưng. Phom dáng xếp ly đôi buông rủ thanh lịch kéo dài đôi chân.',
    description_en:
      'Gurkha high-rise waistband with side-adjusters for a clean beltless look. Double forward pleats create an elegant drape that elongates leg lines.',
    is_bestseller: false,
    variants: [
      { id: 'var-03-s', size_label: 'S', color_name: 'Xám Khói Charcoal', color_hex: '#334155', sku: 'TR-CHR-S', stock: 10, spec: { chest_cm: 0, waist_cm: 78, hip_cm: 96, shoulder_cm: 0, length_cm: 97, ease_min_cm: 1, ease_max_cm: 4 } },
      { id: 'var-03-m', size_label: 'M', color_name: 'Xám Khói Charcoal', color_hex: '#334155', sku: 'TR-CHR-M', stock: 25, spec: { chest_cm: 0, waist_cm: 82, hip_cm: 100, shoulder_cm: 0, length_cm: 99, ease_min_cm: 2, ease_max_cm: 4.5 } },
      { id: 'var-03-l', size_label: 'L', color_name: 'Xám Khói Charcoal', color_hex: '#334155', sku: 'TR-CHR-L', stock: 30, spec: { chest_cm: 0, waist_cm: 86, hip_cm: 104, shoulder_cm: 0, length_cm: 101, ease_min_cm: 2, ease_max_cm: 5 } },
      { id: 'var-03-xl', size_label: 'XL', color_name: 'Xám Khói Charcoal', color_hex: '#334155', sku: 'TR-CHR-XL', stock: 8, spec: { chest_cm: 0, waist_cm: 90, hip_cm: 108, shoulder_cm: 0, length_cm: 102.5, ease_min_cm: 2, ease_max_cm: 5 } },
    ],
  },
  {
    id: 'prod-04',
    brand_name: "L'Étoile Atelier",
    name: 'Đầm Lụa Satin Cổ Đổ Silk Bias Cut',
    name_en: 'Mulberry Silk Cowl-Neck Bias Cut Dress',
    slug: 'dam-lua-satin-co-do',
    category: 'dress',
    gender_target: 'female',
    price: 1250000,
    sale_price: null,
    rating: 0,
    reviews_count: 0,
    fabric_material: '100% Lụa Tằm Dâu Mulberry Satin 19 Momme',
    fabric_material_en: '100% Mulberry Silk Satin 19 Momme',
    stretch_type: 'Không co giãn',
    image_url: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: null,
    description:
      'Kỹ thuật cắt xéo vải Bias-cut độc quyền ôm sát từng đường cong cơ thể mà không gây bó thắt. Cổ đổ quyến rũ tôn xương quai xanh.',
    description_en:
      'Proprietary bias-cut technique wraps natural curves gracefully without tightness. Dramatic cowl neck gracefully frames the collarbone.',
    is_bestseller: false,
    variants: [
      { id: 'var-04-xs', size_label: 'XS', color_name: 'Vàng Champagne Ánh Kim', color_hex: '#FDE68A', sku: 'DRS-GLD-XS', stock: 6, spec: { chest_cm: 82, waist_cm: 64, hip_cm: 88, shoulder_cm: 37, length_cm: 118, ease_min_cm: 1.5, ease_max_cm: 4 } },
      { id: 'var-04-s', size_label: 'S', color_name: 'Vàng Champagne Ánh Kim', color_hex: '#FDE68A', sku: 'DRS-GLD-S', stock: 14, spec: { chest_cm: 86, waist_cm: 68, hip_cm: 92, shoulder_cm: 38, length_cm: 120, ease_min_cm: 2, ease_max_cm: 4.5 } },
      { id: 'var-04-m', size_label: 'M', color_name: 'Vàng Champagne Ánh Kim', color_hex: '#FDE68A', sku: 'DRS-GLD-M', stock: 18, spec: { chest_cm: 90, waist_cm: 72, hip_cm: 96, shoulder_cm: 39, length_cm: 122, ease_min_cm: 2, ease_max_cm: 5 } },
      { id: 'var-04-l', size_label: 'L', color_name: 'Vàng Champagne Ánh Kim', color_hex: '#FDE68A', sku: 'DRS-GLD-L', stock: 7, spec: { chest_cm: 94, waist_cm: 76, hip_cm: 100, shoulder_cm: 40.5, length_cm: 123.5, ease_min_cm: 2, ease_max_cm: 5 } },
    ],
  },
  {
    id: 'prod-05',
    brand_name: 'Atelier 12',
    name: 'Áo Blazer Cấu Trúc Nhẹ Deconstructed Linen',
    name_en: 'Deconstructed French Linen Lightweight Blazer',
    slug: 'ao-blazer-linen-deconstructed',
    category: 'blazer',
    gender_target: 'unisex',
    price: 1850000,
    sale_price: 1650000,
    rating: 0,
    reviews_count: 0,
    fabric_material: '100% Linen Thuần Pháp (Normandy Flax 240gsm)',
    fabric_material_en: '100% French Normandy Flax Linen (240gsm)',
    stretch_type: 'Không co giãn',
    image_url: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: null,
    description:
      'Loại bỏ hoàn toàn đệm vai cứng nhắc, hoàn thiện nửa lót mang lại cảm giác nhẹ bẫng và bay bổng trong tiết trời hè thu.',
    description_en:
      'Zero rigid shoulder pads with semi-lined construction for an airy, weightless feel through summer and autumn.',
    is_bestseller: false,
    variants: [
      { id: 'var-05-s', size_label: 'S', color_name: 'Nâu Cát Mộc (Sand Beige)', color_hex: '#D7C4B7', sku: 'BLZ-SND-S', stock: 8, spec: { chest_cm: 100, waist_cm: 88, shoulder_cm: 43, length_cm: 72, ease_min_cm: 5, ease_max_cm: 9 } },
      { id: 'var-05-m', size_label: 'M', color_name: 'Nâu Cát Mộc (Sand Beige)', color_hex: '#D7C4B7', sku: 'BLZ-SND-M', stock: 15, spec: { chest_cm: 104, waist_cm: 92, shoulder_cm: 44.5, length_cm: 74, ease_min_cm: 5, ease_max_cm: 10 } },
      { id: 'var-05-l', size_label: 'L', color_name: 'Nâu Cát Mộc (Sand Beige)', color_hex: '#D7C4B7', sku: 'BLZ-SND-L', stock: 20, spec: { chest_cm: 108, waist_cm: 96, shoulder_cm: 46, length_cm: 76, ease_min_cm: 6, ease_max_cm: 10.5 } },
      { id: 'var-05-xl', size_label: 'XL', color_name: 'Nâu Cát Mộc (Sand Beige)', color_hex: '#D7C4B7', sku: 'BLZ-SND-XL', stock: 5, spec: { chest_cm: 112, waist_cm: 100, shoulder_cm: 47.5, length_cm: 77.5, ease_min_cm: 6, ease_max_cm: 11 } },
    ],
  },
  {
    id: 'prod-06',
    brand_name: 'Nordic Thread',
    name: 'Quần Chino Slim Tapered Vải Cotton Co Giãn',
    name_en: 'Stretch Cotton Twill Slim Tapered Chinos',
    slug: 'quan-chino-cotton-stretch',
    category: 'pants',
    gender_target: 'male',
    price: 590000,
    sale_price: null,
    rating: 0,
    reviews_count: 0,
    fabric_material: '97% Cotton chéo Twill + 3% Elastane',
    fabric_material_en: '97% Cotton Twill + 3% Elastane Comfort Stretch',
    stretch_type: 'Co giãn tốt (4-way)',
    image_url: 'https://images.unsplash.com/photo-1473966968600-fa801b869a1a?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: null,
    description:
      'Chất vải chéo Twill bền bỉ bổ sung sợi co giãn giúp đứng ngồi vận động thoải mái mà không bị gãy ly quần.',
    description_en:
      'Robust twill weave infused with elastane stretch ensures crisp creases and ease of movement between sitting and walking.',
    is_bestseller: false,
    variants: [
      { id: 'var-06-s', size_label: 'S', color_name: 'Xanh Rêu Ôliu (Olive Drab)', color_hex: '#556B2F', sku: 'CHN-OLV-S', stock: 12, spec: { chest_cm: 0, waist_cm: 76, hip_cm: 94, shoulder_cm: 0, length_cm: 96, ease_min_cm: 1, ease_max_cm: 3.5 } },
      { id: 'var-06-m', size_label: 'M', color_name: 'Xanh Rêu Ôliu (Olive Drab)', color_hex: '#556B2F', sku: 'CHN-OLV-M', stock: 24, spec: { chest_cm: 0, waist_cm: 80, hip_cm: 98, shoulder_cm: 0, length_cm: 98, ease_min_cm: 1.5, ease_max_cm: 4 } },
      { id: 'var-06-l', size_label: 'L', color_name: 'Xanh Rêu Ôliu (Olive Drab)', color_hex: '#556B2F', sku: 'CHN-OLV-L', stock: 28, spec: { chest_cm: 0, waist_cm: 84, hip_cm: 102, shoulder_cm: 0, length_cm: 100, ease_min_cm: 2, ease_max_cm: 4.5 } },
      { id: 'var-06-xl', size_label: 'XL', color_name: 'Xanh Rêu Ôliu (Olive Drab)', color_hex: '#556B2F', sku: 'CHN-OLV-XL', stock: 14, spec: { chest_cm: 0, waist_cm: 88, hip_cm: 106, shoulder_cm: 0, length_cm: 101.5, ease_min_cm: 2, ease_max_cm: 5 } },
    ],
  },
];

const SEED_ACTIVE_SHOPS = [
  {
    email: 'shop1.milan@fitvision3d.com',
    fullName: 'Trần Minh Quân (Sartoria Milan)',
    shopName: 'Sartoria Milan',
    brandSlug: 'sartoria-milan',
    phone: '0901112233',
    address: '128 Đồng Khởi, Quận 1, TP. Hồ Chí Minh',
    tagline: 'Sơ mi Ai Cập & Quần tây Ready-to-Wear chuẩn Ý',
    isMall: true,
    defaultPaypalEmail: 'sb-shop1-milan@personal.example.com',
    productIds: ['prod-01', 'prod-03'],
  },
  {
    email: 'shop2.nordic@fitvision3d.com',
    fullName: 'Nguyễn Hải Đăng (Nordic Thread)',
    shopName: 'Nordic Thread',
    brandSlug: 'nordic-thread',
    phone: '0904445566',
    address: '45 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội',
    tagline: 'Polo lụa Piqué & Chino co giãn Bắc Âu',
    isMall: false,
    defaultPaypalEmail: 'sb-shop2-nordic@personal.example.com',
    productIds: ['prod-02', 'prod-06'],
  },
  {
    email: 'shop@fitvision3d.com',
    fullName: 'Lê Hoàng Studio (FitVision Studio)',
    shopName: 'FitVision Studio',
    brandSlug: 'fitvision-studio',
    phone: '0907778899',
    address: '88 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
    tagline: 'Bộ sưu tập Ready-to-Wear chuẩn ISO 8559 chính hãng',
    isMall: true,
    defaultPaypalEmail: 'sb-shop3-atelier@personal.example.com',
    productIds: ['prod-04', 'prod-05'],
  },
];

let bootstrapPromise: Promise<void> | null = null;

export async function ensureCommerceTablesAndSeed(): Promise<void> {
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    try {
      await query(`
        CREATE TABLE IF NOT EXISTS platform_settings (
          id VARCHAR(40) PRIMARY KEY DEFAULT 'default',
          marquee_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          marquee_items_vi JSONB NOT NULL DEFAULT '[]'::jsonb,
          marquee_items_en JSONB NOT NULL DEFAULT '[]'::jsonb,
          hero_badge_vi TEXT NOT NULL DEFAULT 'NỀN TẢNG THỜI TRANG & ĐO SIZE 3D THẾ HỆ MỚI',
          hero_title_vi TEXT NOT NULL DEFAULT 'Phong Cách Chuẩn Phom',
          hero_highlight_vi TEXT NOT NULL DEFAULT 'Chuẩn Xác',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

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

        CREATE TABLE IF NOT EXISTS vouchers (
          code VARCHAR(40) PRIMARY KEY,
          discount_type VARCHAR(20) NOT NULL,
          discount_value INTEGER NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          sub_vi TEXT NOT NULL DEFAULT '',
          sub_en TEXT NOT NULL DEFAULT '',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          show_on_storefront BOOLEAN NOT NULL DEFAULT TRUE,
          starts_at TIMESTAMPTZ NULL,
          expires_at TIMESTAMPTZ NULL,
          min_order_amount INTEGER NOT NULL DEFAULT 0,
          max_discount_amount INTEGER NULL,
          usage_limit INTEGER NULL,
          used_count INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS min_order_amount INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS max_discount_amount INTEGER NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS usage_limit INTEGER NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS used_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS shop_id UUID NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS shop_name VARCHAR(150) NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED';
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS reviewed_by UUID NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL;
        ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        UPDATE vouchers SET min_order_amount = 600000 WHERE UPPER(code) = 'FITVISION50' AND min_order_amount = 0;

        CREATE TABLE IF NOT EXISTS products (
          id VARCHAR(50) PRIMARY KEY,
          brand_name VARCHAR(160) NOT NULL,
          name VARCHAR(255) NOT NULL,
          name_en VARCHAR(255),
          slug VARCHAR(255) NOT NULL,
          category VARCHAR(40) NOT NULL,
          gender_target VARCHAR(20) NOT NULL DEFAULT 'unisex',
          price INTEGER NOT NULL,
          sale_price INTEGER,
          rating NUMERIC(3,2) NOT NULL DEFAULT 4.90,
          reviews_count INTEGER NOT NULL DEFAULT 0,
          fabric_material TEXT NOT NULL,
          fabric_material_en TEXT,
          stretch_type VARCHAR(100) NOT NULL DEFAULT 'Không co giãn',
          image_url TEXT NOT NULL,
          secondary_image_url TEXT,
          description TEXT NOT NULL,
          description_en TEXT,
          is_bestseller BOOLEAN NOT NULL DEFAULT FALSE,
          is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
          variants JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS orders (
          id VARCHAR(40) PRIMARY KEY,
          customer_id VARCHAR(120) NOT NULL,
          customer_name VARCHAR(255) NOT NULL,
          recipient JSONB NOT NULL,
          items JSONB NOT NULL,
          subtotal INTEGER NOT NULL,
          shipping_fee INTEGER NOT NULL DEFAULT 0,
          discount_amount INTEGER NOT NULL DEFAULT 0,
          total_amount INTEGER NOT NULL,
          payment_method VARCHAR(40) NOT NULL DEFAULT 'paypal',
          payment_status VARCHAR(40) NOT NULL DEFAULT 'unpaid',
          status VARCHAR(40) NOT NULL DEFAULT 'pending',
          store_name VARCHAR(255),
          estimated_delivery VARCHAR(40),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS user_memberships (
          user_id VARCHAR(120) PRIMARY KEY,
          total_spend INTEGER NOT NULL DEFAULT 0,
          tier_id VARCHAR(20) NOT NULL DEFAULT 'member',
          bonus_points INTEGER NOT NULL DEFAULT 90,
          spent_points INTEGER NOT NULL DEFAULT 0,
          unlocked_codes JSONB NOT NULL DEFAULT '["FITMEMBER50"]'::jsonb,
          last_check_in_date VARCHAR(20),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS membership_point_logs (
          id SERIAL PRIMARY KEY,
          user_id VARCHAR(120) NOT NULL,
          action_type VARCHAR(40) NOT NULL,
          points_delta INTEGER NOT NULL,
          description TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS shops (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          owner_id UUID NOT NULL,
          shop_name VARCHAR(150) NOT NULL,
          phone_number VARCHAR(15) NOT NULL,
          shop_address VARCHAR(255) NOT NULL,
          logo_url TEXT NULL,
          description TEXT NULL,
          approved_at TIMESTAMPTZ NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE shops ADD COLUMN IF NOT EXISTS paypal_payout_email VARCHAR(160);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS brand_slug VARCHAR(160);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS city VARCHAR(120);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'PENDING';
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS is_mall BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS operational_mode VARCHAR(20) NOT NULL DEFAULT 'ACTIVE';
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS vacation_note TEXT;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS vacation_until TIMESTAMPTZ;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS banner_url TEXT;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS tagline VARCHAR(255);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS reviewed_by UUID;
        ALTER TABLE shops ALTER COLUMN logo_url TYPE TEXT;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS prep_time_days VARCHAR(60) NOT NULL DEFAULT '1_2_DAYS';
        ALTER TABLE shops ALTER COLUMN prep_time_days SET DEFAULT '1_2_DAYS';
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS pickup_address VARCHAR(255);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS return_address VARCHAR(255);
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS return_same_as_pickup BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS quick_reply_template TEXT;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS notify_new_order_email BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS notify_low_stock_email BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE shops ADD COLUMN IF NOT EXISTS size_specs JSONB;
        ALTER TABLE shops DROP CONSTRAINT IF EXISTS chk_shops_status;
        ALTER TABLE shops ADD CONSTRAINT chk_shops_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'));

        ALTER TABLE products ADD COLUMN IF NOT EXISTS shop_id UUID;
        ALTER TABLE products ADD COLUMN IF NOT EXISTS is_mall BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE products ADD COLUMN IF NOT EXISTS video_url TEXT;

        ALTER TABLE orders ALTER COLUMN payment_method SET DEFAULT 'paypal';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS shop_id UUID;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS measurement_snapshot JSONB;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_group_id VARCHAR(48);
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_order_id VARCHAR(64);
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_capture_id VARCHAR(64);
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate_vnd INTEGER NOT NULL DEFAULT 25400;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_amount_usd NUMERIC(12,2);
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_fee_usd NUMERIC(12,2) NOT NULL DEFAULT 0;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS platform_fee_rate NUMERIC(6,4) NOT NULL DEFAULT 0.05;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS payout_status VARCHAR(30) NOT NULL DEFAULT 'PENDING_DELIVERY';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_carrier VARCHAR(80) NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code VARCHAR(100) NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_confirmed_at TIMESTAMPTZ NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_status VARCHAR(25) NOT NULL DEFAULT 'NONE';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_reason TEXT NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_requested_at TIMESTAMPTZ NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_resolved_at TIMESTAMPTZ NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40) NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS applied_combo_id VARCHAR(64) NULL;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS combo_discount_amount INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_source VARCHAR(20) NOT NULL DEFAULT 'NONE';
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS paypal_refund_id VARCHAR(64) NULL;
        CREATE INDEX IF NOT EXISTS idx_orders_shop_id ON orders (shop_id);
        CREATE INDEX IF NOT EXISTS idx_orders_payment_group_id ON orders (payment_group_id);
        CREATE INDEX IF NOT EXISTS idx_orders_paypal_order_id ON orders (paypal_order_id);
        CREATE INDEX IF NOT EXISTS idx_orders_payout_status ON orders (payout_status);
        CREATE INDEX IF NOT EXISTS idx_orders_applied_combo_id ON orders (applied_combo_id);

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

        CREATE INDEX IF NOT EXISTS idx_shop_combos_shop_active ON shop_combos (shop_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_shop_combo_items_product ON shop_combo_items (product_id);

        CREATE TABLE IF NOT EXISTS shop_payouts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
          shop_name VARCHAR(160) NOT NULL,
          recipient_paypal_email VARCHAR(160) NOT NULL,
          order_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          exchange_rate_vnd INTEGER NOT NULL DEFAULT 25400,
          platform_fee_rate NUMERIC(6,4) NOT NULL DEFAULT 0.05,
          gross_vnd BIGINT NOT NULL,
          paypal_fee_vnd BIGINT NOT NULL DEFAULT 0,
          platform_fee_vnd BIGINT NOT NULL DEFAULT 0,
          net_payout_vnd BIGINT NOT NULL,
          net_payout_usd NUMERIC(12,2) NOT NULL,
          sender_item_id VARCHAR(80),
          paypal_payout_batch_id VARCHAR(80),
          paypal_payout_item_id VARCHAR(80),
          status VARCHAR(30) NOT NULL DEFAULT 'PROCESSING',
          note TEXT,
          raw_response JSONB,
          created_by UUID,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          paid_at TIMESTAMPTZ
        );
        ALTER TABLE shop_payouts ADD COLUMN IF NOT EXISTS sender_item_id VARCHAR(80);
        CREATE INDEX IF NOT EXISTS idx_shop_payouts_shop_id ON shop_payouts (shop_id);
        CREATE INDEX IF NOT EXISTS idx_shop_payouts_batch_id ON shop_payouts (paypal_payout_batch_id);
        CREATE INDEX IF NOT EXISTS idx_shop_payouts_sender_item_id ON shop_payouts (sender_item_id);

        CREATE TABLE IF NOT EXISTS product_reviews (
          id SERIAL PRIMARY KEY,
          product_id VARCHAR(50) NOT NULL,
          user_id VARCHAR(120) NOT NULL,
          user_name VARCHAR(255) NOT NULL,
          rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
          comment TEXT NOT NULL,
          is_verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
          shop_reply TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS cart_items (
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
        CREATE INDEX IF NOT EXISTS idx_cart_items_user ON cart_items (user_id);

        CREATE TABLE IF NOT EXISTS wishlists (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id VARCHAR(128) NOT NULL,
          product_id VARCHAR(128) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (user_id, product_id)
        );
        CREATE INDEX IF NOT EXISTS idx_wishlists_user ON wishlists (user_id);
      `);

      // Seed demo products & shops in non-production by default, or in production when ENABLE_DEMO_SEED=true
      const shouldSeedDemo =
        process.env.ENABLE_DEMO_SEED === 'true' ||
        (!env.isProduction && process.env.ENABLE_DEMO_SEED !== 'false');
      if (shouldSeedDemo) {
        for (const p of SEED_PRODUCTS) {
          await query(
            `INSERT INTO products (
               id, brand_name, name, name_en, slug, category, gender_target,
               price, sale_price, rating, reviews_count, fabric_material, fabric_material_en,
               stretch_type, image_url, secondary_image_url, description, description_en,
               is_bestseller, is_hidden, variants
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12, $13,
               $14, $15, $16, $17, $18,
               $19, FALSE, $20::jsonb
             ) ON CONFLICT (id) DO NOTHING`,
            [
              p.id,
              p.brand_name,
              p.name,
              p.name_en,
              p.slug,
              p.category,
              p.gender_target,
              p.price,
              p.sale_price,
              p.rating,
              p.reviews_count,
              p.fabric_material,
              p.fabric_material_en,
              p.stretch_type,
              p.image_url,
              p.secondary_image_url,
              p.description,
              p.description_en,
              p.is_bestseller,
              JSON.stringify(p.variants),
            ]
          );
        }

        const seedPass = env.SEED_SHOP_PASSWORD || 'ShopFitVision@2026';
        const ensureDemoOwnerWithRetry = async (payload: {
          email: string;
          fullName: string;
          phone: string;
          password: string;
        }) => {
          for (let attempt = 1; attempt <= 5; attempt++) {
            const res = await authInternalClient.ensureDemoShopOwner(payload).catch(() => null);
            if (res?.id) return res;
            if (attempt < 5) {
              await new Promise((r) => setTimeout(r, 800));
            }
          }
          return null;
        };
        for (const s of SEED_ACTIVE_SHOPS) {
          const demoOwner = await ensureDemoOwnerWithRetry({
            email: s.email,
            fullName: s.fullName,
            phone: s.phone,
            password: seedPass,
          });
          const ownerId = demoOwner?.id;
          if (!ownerId) continue;

          const existingShop = await query<{ id: string }>(
            'SELECT id FROM shops WHERE owner_id = $1 OR LOWER(shop_name) = LOWER($2) LIMIT 1',
            [ownerId, s.shopName]
          ).catch(() => []);

          let shopId = existingShop[0]?.id;
          if (!shopId) {
            shopId = crypto.randomUUID();
            await query(
              `INSERT INTO shops (
                 id, owner_id, shop_name, brand_slug, phone_number, shop_address, contact_email,
                 tagline, paypal_payout_email, status, is_verified, is_mall, operational_mode,
                 approved_at, reviewed_at, created_at, updated_at
               ) VALUES (
                 $1, $2, $3, $4, $5, $6, $7,
                 $8, $9, 'APPROVED', TRUE, $10, 'ACTIVE',
                 NOW(), NOW(), NOW(), NOW()
               ) ON CONFLICT DO NOTHING`,
              [
                shopId,
                ownerId,
                s.shopName,
                s.brandSlug,
                s.phone,
                s.address,
                s.email,
                s.tagline,
                s.defaultPaypalEmail,
                s.isMall,
              ]
            ).catch(() => undefined);
          }

          if (shopId && s.productIds.length > 0) {
            await query(
              `UPDATE products
               SET shop_id = $1, is_mall = $2, updated_at = NOW()
               WHERE id = ANY($3::varchar[]) AND shop_id IS NULL`,
              [shopId, s.isMall, s.productIds]
            ).catch(() => undefined);
          }
        }

        const SEED_SHOP_COMBOS = [
          {
            id: 'combo-milan-office',
            title_vi: 'Bộ Công Sở Milan Chuẩn Phom Ý',
            title_en: 'Milan Office Signature Set',
            subtitle_vi: 'Sơ Mi Oxford Ai Cập + Quần Tây Xếp Ly Đôi Úc',
            subtitle_en: 'Egyptian Oxford Shirt + Australian Wool Trousers',
            discount_amount_vnd: 175000,
            items: [
              { product_id: 'prod-01', required_quantity: 1, sort_order: 1 },
              { product_id: 'prod-03', required_quantity: 1, sort_order: 2 },
            ],
          },
          {
            id: 'combo-nordic-casual',
            title_vi: 'Bộ Smart-Casual Bắc Âu Thanh Lịch',
            title_en: 'Nordic Smart-Casual Signature Set',
            subtitle_vi: 'Áo Polo Lụa Piqué + Quần Chino Co Giãn 4 Chiều',
            subtitle_en: 'Piqué Silk Blend Polo + 4-Way Stretch Chinos',
            discount_amount_vnd: 150000,
            items: [
              { product_id: 'prod-02', required_quantity: 1, sort_order: 1 },
              { product_id: 'prod-06', required_quantity: 1, sort_order: 2 },
            ],
          },
        ];

        for (const c of SEED_SHOP_COMBOS) {
          const itemIds = c.items.map((it) => it.product_id);
          const prodShops = await query<{ id: string; shop_id: string | null }>(
            `SELECT id, shop_id FROM products WHERE id = ANY($1::varchar[])`,
            [itemIds]
          ).catch(() => []);
          const distinctShopIds = new Set(prodShops.map((p) => p.shop_id).filter(Boolean));
          if (prodShops.length === itemIds.length && distinctShopIds.size === 1) {
            const commonShopId = Array.from(distinctShopIds)[0]!;
            await query(
              `INSERT INTO shop_combos (
                 id, shop_id, title_vi, title_en, subtitle_vi, subtitle_en, discount_amount_vnd, is_active
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
               ON CONFLICT (id) DO NOTHING`,
              [c.id, commonShopId, c.title_vi, c.title_en, c.subtitle_vi, c.subtitle_en, c.discount_amount_vnd]
            ).catch(() => undefined);

            for (const it of c.items) {
              await query(
                `INSERT INTO shop_combo_items (combo_id, product_id, required_quantity, sort_order)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (combo_id, product_id) DO NOTHING`,
                [c.id, it.product_id, it.required_quantity, it.sort_order]
              ).catch(() => undefined);
            }
          }
        }
      }

      const reviewCountRes = await query<{ count: string }>('SELECT COUNT(*) as count FROM product_reviews');
      if (parseInt(reviewCountRes[0]?.count || '0', 10) === 0) {
        const seedReviews = [
          {
            product_id: 'prod-01',
            user_id: 'usr-101',
            user_name: 'Lê Văn Thắng',
            rating: 5,
            comment: 'Vải Cotton Giza đứng phom rất đẹp, mặc đi làm cả ngày ít nhăn. Chọn size M theo gợi ý AI 3D chuẩn vừa vai luôn.',
            is_verified_purchase: true,
            shop_reply: 'Cảm ơn anh Thắng đã tin tưởng Sartoria Milan Mall! Rất vui vì gợi ý AI giúp anh chọn vừa size M ngay lần đầu.',
          },
          {
            product_id: 'prod-03',
            user_id: 'usr-102',
            user_name: 'TS. Lê Minh Thái',
            rating: 5,
            comment: 'Chất len Úc rủ phom, phần cạp quần rất thoải mái khi ngồi lâu.',
            is_verified_purchase: true,
            shop_reply: null,
          },
          {
            product_id: 'prod-02',
            user_id: 'usr-101',
            user_name: 'Minh Khôi',
            rating: 5,
            comment: 'Áo Polo mát, cổ áo dệt đứng form không bị nhão sau khi giặt.',
            is_verified_purchase: false,
            shop_reply: 'Nordic Thread cảm ơn bạn đã đánh giá 5 sao!',
          },
          {
            product_id: 'prod-05',
            user_id: 'usr-101',
            user_name: 'Hoàng Nam',
            rating: 5,
            comment: 'Blazer Linen nhẹ, mặc mùa hè cực thoáng mà vẫn lịch sự.',
            is_verified_purchase: true,
            shop_reply: null,
          },
        ];
        for (const r of seedReviews) {
          await query(
            `INSERT INTO product_reviews (product_id, user_id, user_name, rating, comment, is_verified_purchase, shop_reply)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [r.product_id, r.user_id, r.user_name, r.rating, r.comment, r.is_verified_purchase, r.shop_reply]
          );
        }
      }

      // Seed default platform settings
      await query(
        `INSERT INTO platform_settings (id, marquee_enabled, marquee_items_vi, marquee_items_en)
         VALUES ('default', TRUE, $1::jsonb, $2::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [JSON.stringify(SEED_MARQUEE_VI), JSON.stringify(SEED_MARQUEE_EN)]
      );

      // Seed 8 platform vouchers
      for (const v of SEED_VOUCHERS) {
        await query(
          `INSERT INTO vouchers (code, discount_type, discount_value, title_vi, title_en, sub_vi, sub_en, is_active, show_on_storefront)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (code) DO NOTHING`,
          [v.code, v.discount_type, v.discount_value, v.title_vi, v.title_en, v.sub_vi, v.sub_en, v.is_active, v.show_on_storefront]
        );
      }

      // Always reconcile cached products.rating & products.reviews_count with real rows in product_reviews
      await query(
        `UPDATE products p
         SET rating = COALESCE(r.avg_rating, 0),
             reviews_count = COALESCE(r.cnt, 0)
         FROM (
           SELECT p2.id,
                  ROUND(AVG(pr.rating)::numeric, 2) AS avg_rating,
                  COUNT(pr.id)::int AS cnt
           FROM products p2
           LEFT JOIN product_reviews pr ON pr.product_id = p2.id
           GROUP BY p2.id
         ) r
         WHERE p.id = r.id
           AND (
             p.reviews_count IS DISTINCT FROM COALESCE(r.cnt, 0)
             OR p.rating::float IS DISTINCT FROM COALESCE(r.avg_rating::float, 0)
           )`
      ).catch(() => undefined);

      console.log('✅ PostgreSQL Commerce & Membership schema bootstrapped & seeded.');
    } catch (err: any) {
      console.error('❌ Commerce bootstrap failed:', err?.message || err);
      bootstrapPromise = null;
    }
  })();

  return bootstrapPromise;
}
