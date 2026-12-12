import { commerceApi, type DbProduct } from './commerceApi';

export interface PlatformVoucher {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  titleVi: string;
  titleEn: string;
  subVi: string;
  subEn: string;
  active: boolean;
  showOnStorefront: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usedCount?: number;
  shopId?: string | null;
  shopName?: string | null;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string | null;
}

export interface PlatformConfig {
  marqueeEnabled: boolean;
  marqueeItemsVi: string[];
  marqueeItemsEn: string[];
  heroBadgeVi: string;
  heroTitleVi: string;
  heroHighlightVi: string;
  hiddenProductIds: string[];
  priceOverrides: Record<string, number>;
  vouchers: PlatformVoucher[];
  standardShippingFeeVnd: number;
  freeshipThresholdVnd: number;
  returnWindowDays: number;
  shopMaxProductsQuota: number;
  tierSilverMinSpend: number;
  tierGoldMinSpend: number;
  tierVipMinSpend: number;
  paypalVndRate: number;
  paypalPlatformFeeRate: number;
  paypalHoldDays: number;
  maintenanceMode: boolean;
  maintenanceMessageVi: string;
  maintenanceMessageEn: string;
  aiMeasurementEnabled: boolean;
}

const STORAGE_KEY = 'fv3d_platform_config_v1';

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  marqueeEnabled: true,
  marqueeItemsVi: [
    'Đo Size Chuẩn Nhân Trắc Học ISO 8559',
    'Đổi sửa size vừa vặn miễn phí trong 14 ngày',
    'Freeship hỏa tốc đơn hàng từ 1.000.000₫',
    'Không lưu ảnh chụp · Tự xóa ngay sau khi đo 100%',
  ],
  marqueeItemsEn: [
    'ISO 8559-1 Anthropometric 3D Sizing',
    'Free 14-Day Fit Adjustment Guarantee',
    'Freeship Express Orders from 1,000,000₫',
    '100% Zero-Save Photo Privacy · Auto-Deleted',
  ],
  heroBadgeVi: 'NỀN TẢNG THỜI TRANG & ĐO SIZE 3D THẾ HỆ MỚI',
  heroTitleVi: 'Phong Cách Chuẩn Phom',
  heroHighlightVi: 'Chuẩn Xác',
  hiddenProductIds: [],
  priceOverrides: {},
  standardShippingFeeVnd: 30_000,
  freeshipThresholdVnd: 1_000_000,
  returnWindowDays: 14,
  shopMaxProductsQuota: 50,
  tierSilverMinSpend: 2_000_000,
  tierGoldMinSpend: 5_000_000,
  tierVipMinSpend: 15_000_000,
  paypalVndRate: 25_400,
  paypalPlatformFeeRate: 0.05,
  paypalHoldDays: 0,
  maintenanceMode: false,
  maintenanceMessageVi:
    'Hệ thống FitVision 3D đang nâng cấp định kỳ để phục vụ bạn tốt hơn. Vui lòng quay lại sau ít phút!',
  maintenanceMessageEn:
    'FitVision 3D is undergoing scheduled maintenance. Please check back in a few minutes!',
  aiMeasurementEnabled: true,
  vouchers: [
    {
      code: 'FITVISION50',
      discountType: 'fixed',
      discountValue: 50000,
      titleVi: 'Giảm 50.000₫ cho mọi đơn từ 600K',
      titleEn: '50,000₫ off orders from 600K',
      subVi: 'Áp dụng khi chọn size theo gợi ý AI ISO 8559',
      subEn: 'Applies with ISO 8559 AI size match',
      active: true,
      showOnStorefront: true,
    },
    {
      code: 'FREESHIP3D',
      discountType: 'fixed',
      discountValue: 35000,
      titleVi: 'Freeship Hỏa Tốc + Đổi Size 14 Ngày',
      titleEn: 'Free Express + 14-Day Fit Swap',
      subVi: 'Miễn phí hỗ trợ đổi size tận nhà toàn quốc',
      subEn: 'Complimentary nationwide door-to-door size exchange',
      active: true,
      showOnStorefront: true,
    },
    {
      code: 'FITVISION10',
      discountType: 'percent',
      discountValue: 10,
      titleVi: 'Giảm 10% toàn bộ đơn hàng',
      titleEn: '10% Off Entire Order',
      subVi: 'Mã ưu đãi hội viên & chiến dịch đặc biệt',
      subEn: 'Member & special campaign voucher',
      active: true,
      showOnStorefront: false,
    },
    {
      code: 'CAPSTONE2026',
      discountType: 'fixed',
      discountValue: 100000,
      titleVi: 'Giảm 100.000₫ BST Capstone',
      titleEn: '100,000₫ Off Capstone Collection',
      subVi: 'Ưu đãi ra mắt nền tảng FitVision 3D',
      subEn: 'FitVision 3D platform launch privilege',
      active: true,
      showOnStorefront: false,
    },
    {
      code: 'FITMEMBER50',
      discountType: 'fixed',
      discountValue: 50000,
      titleVi: 'Ưu đãi Hội viên -50.000₫',
      titleEn: 'Member Reward -50,000₫',
      subVi: 'Quy đổi từ FitPoints trong Hội Viên 3D',
      subEn: 'Redeemed from FitPoints',
      active: true,
      showOnStorefront: false,
    },
    {
      code: 'FITSILVER5',
      discountType: 'percent',
      discountValue: 5,
      titleVi: 'Đặc quyền Hội viên Bạc -5%',
      titleEn: 'Silver Member -5%',
      subVi: 'Dành cho khách hàng hạng Bạc trở lên',
      subEn: 'For Silver members and above',
      active: true,
      showOnStorefront: false,
    },
    {
      code: 'FITVIP150',
      discountType: 'fixed',
      discountValue: 150000,
      titleVi: 'Hạng VIP -150.000₫',
      titleEn: 'VIP Privilege -150,000₫',
      subVi: 'Mã giảm cao cấp dành cho thành viên VIP',
      subEn: 'Exclusive VIP member privilege',
      active: true,
      showOnStorefront: false,
    },
  ],
};

function sanitizeMarqueeVi(items: string[]): string[] {
  return items.map((s) =>
    /\bRAM\b/i.test(s) ? 'Không lưu ảnh chụp · Tự xóa ngay sau khi đo 100%' : s
  );
}

function sanitizeMarqueeEn(items: string[]): string[] {
  return items.map((s) =>
    /\bRAM\b/i.test(s) ? '100% Zero-Save Photo Privacy · Auto-Deleted' : s
  );
}

export function loadPlatformConfig(): PlatformConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_PLATFORM_CONFIG,
        ...parsed,
        vouchers: Array.isArray(parsed.vouchers) && parsed.vouchers.length > 0
          ? parsed.vouchers
          : DEFAULT_PLATFORM_CONFIG.vouchers,
        hiddenProductIds: Array.isArray(parsed.hiddenProductIds) ? parsed.hiddenProductIds : [],
        priceOverrides: parsed.priceOverrides && typeof parsed.priceOverrides === 'object' ? parsed.priceOverrides : {},
        marqueeItemsVi: Array.isArray(parsed.marqueeItemsVi) && parsed.marqueeItemsVi.length > 0
          ? sanitizeMarqueeVi(parsed.marqueeItemsVi)
          : DEFAULT_PLATFORM_CONFIG.marqueeItemsVi,
        marqueeItemsEn: Array.isArray(parsed.marqueeItemsEn) && parsed.marqueeItemsEn.length > 0
          ? sanitizeMarqueeEn(parsed.marqueeItemsEn)
          : DEFAULT_PLATFORM_CONFIG.marqueeItemsEn,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PLATFORM_CONFIG;
}

export function savePlatformConfig(config: PlatformConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new Event('fv3d-platform-config-updated'));
  } catch {
    // ignore
  }
}

export function resetPlatformConfig(): PlatformConfig {
  savePlatformConfig(DEFAULT_PLATFORM_CONFIG);
  return DEFAULT_PLATFORM_CONFIG;
}

export async function syncPlatformConfigFromBackend(
  includeHidden = true
): Promise<{ config: PlatformConfig; products: DbProduct[] } | null> {
  const res = await commerceApi.getBootstrap(includeHidden);
  if (!res.success || !res.data) return null;

  const { settings, vouchers, products } = res.data;
  const hiddenProductIds = products.filter((p) => Boolean(p.is_hidden)).map((p) => p.id);
  const priceOverrides: Record<string, number> = {};
  products.forEach((p) => {
    if (p.sale_price && p.sale_price > 0) {
      priceOverrides[p.id] = p.sale_price;
    }
  });

  const mappedVouchers: PlatformVoucher[] = Array.isArray(vouchers)
    ? vouchers.map((v) => ({
        code: v.code,
        discountType: v.discount_type,
        discountValue: v.discount_value,
        titleVi: v.title_vi,
        titleEn: v.title_en,
        subVi: v.sub_vi || '',
        subEn: v.sub_en || '',
        active: Boolean(v.is_active),
        showOnStorefront: Boolean(v.show_on_storefront),
        startsAt: v.starts_at ?? null,
        expiresAt: v.expires_at ?? null,
        minOrderAmount: Number(v.min_order_amount || 0),
        maxDiscountAmount: v.max_discount_amount ?? null,
        usageLimit: v.usage_limit ?? null,
        usedCount: Number(v.used_count || 0),
        shopId: v.shop_id ?? null,
        shopName: v.shop_name ?? null,
        approvalStatus: v.approval_status ?? 'APPROVED',
        rejectionReason: v.rejection_reason ?? null,
      }))
    : DEFAULT_PLATFORM_CONFIG.vouchers;

  const merged: PlatformConfig = {
    marqueeEnabled: settings ? Boolean(settings.marquee_enabled) : DEFAULT_PLATFORM_CONFIG.marqueeEnabled,
    marqueeItemsVi:
      settings && Array.isArray(settings.marquee_items_vi) && settings.marquee_items_vi.length > 0
        ? sanitizeMarqueeVi(settings.marquee_items_vi)
        : DEFAULT_PLATFORM_CONFIG.marqueeItemsVi,
    marqueeItemsEn:
      settings && Array.isArray(settings.marquee_items_en) && settings.marquee_items_en.length > 0
        ? sanitizeMarqueeEn(settings.marquee_items_en)
        : DEFAULT_PLATFORM_CONFIG.marqueeItemsEn,
    heroBadgeVi: settings?.hero_badge_vi || DEFAULT_PLATFORM_CONFIG.heroBadgeVi,
    heroTitleVi: settings?.hero_title_vi || DEFAULT_PLATFORM_CONFIG.heroTitleVi,
    heroHighlightVi: settings?.hero_highlight_vi || DEFAULT_PLATFORM_CONFIG.heroHighlightVi,
    hiddenProductIds,
    priceOverrides,
    vouchers: mappedVouchers.length > 0 ? mappedVouchers : DEFAULT_PLATFORM_CONFIG.vouchers,
    standardShippingFeeVnd:
      settings?.standard_shipping_fee_vnd !== undefined
        ? Number(settings.standard_shipping_fee_vnd)
        : DEFAULT_PLATFORM_CONFIG.standardShippingFeeVnd,
    freeshipThresholdVnd:
      settings?.freeship_threshold_vnd !== undefined
        ? Number(settings.freeship_threshold_vnd)
        : DEFAULT_PLATFORM_CONFIG.freeshipThresholdVnd,
    returnWindowDays:
      settings?.return_window_days !== undefined
        ? Number(settings.return_window_days)
        : DEFAULT_PLATFORM_CONFIG.returnWindowDays,
    shopMaxProductsQuota:
      settings?.shop_max_products_quota !== undefined
        ? Number(settings.shop_max_products_quota)
        : DEFAULT_PLATFORM_CONFIG.shopMaxProductsQuota,
    tierSilverMinSpend:
      settings?.tier_silver_min_spend !== undefined
        ? Number(settings.tier_silver_min_spend)
        : DEFAULT_PLATFORM_CONFIG.tierSilverMinSpend,
    tierGoldMinSpend:
      settings?.tier_gold_min_spend !== undefined
        ? Number(settings.tier_gold_min_spend)
        : DEFAULT_PLATFORM_CONFIG.tierGoldMinSpend,
    tierVipMinSpend:
      settings?.tier_vip_min_spend !== undefined
        ? Number(settings.tier_vip_min_spend)
        : DEFAULT_PLATFORM_CONFIG.tierVipMinSpend,
    paypalVndRate:
      settings?.paypal_vnd_rate !== undefined
        ? Number(settings.paypal_vnd_rate)
        : DEFAULT_PLATFORM_CONFIG.paypalVndRate,
    paypalPlatformFeeRate:
      settings?.paypal_platform_fee_rate !== undefined
        ? Number(settings.paypal_platform_fee_rate)
        : DEFAULT_PLATFORM_CONFIG.paypalPlatformFeeRate,
    paypalHoldDays:
      settings?.paypal_hold_days !== undefined
        ? Number(settings.paypal_hold_days)
        : DEFAULT_PLATFORM_CONFIG.paypalHoldDays,
    maintenanceMode:
      settings?.maintenance_mode !== undefined
        ? Boolean(settings.maintenance_mode)
        : DEFAULT_PLATFORM_CONFIG.maintenanceMode,
    aiMeasurementEnabled:
      settings?.ai_measurement_enabled !== undefined
        ? Boolean(settings.ai_measurement_enabled)
        : DEFAULT_PLATFORM_CONFIG.aiMeasurementEnabled,
    maintenanceMessageVi: settings?.maintenance_message_vi || DEFAULT_PLATFORM_CONFIG.maintenanceMessageVi,
    maintenanceMessageEn: settings?.maintenance_message_en || DEFAULT_PLATFORM_CONFIG.maintenanceMessageEn,
  };

  savePlatformConfig(merged);
  return { config: merged, products };
}
