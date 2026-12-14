import { pool } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { AppError, ErrorCode } from '@fitvision3d/service-kit';
import {
  type OrderPayoutBreakdown,
  computeOrderPayoutBreakdown as computeBreakdownPure,
  evaluateOrderPayoutEligibility as evaluateEligibilityPure,
  resolvePayPalPayoutItemOutcome,
} from '../payout.helpers.js';

export type MembershipTierId = 'member' | 'silver' | 'gold' | 'vip';
export type { OrderPayoutBreakdown };
export { resolvePayPalPayoutItemOutcome };

export function computeOrderPayoutBreakdown(
  order: any,
  defaultRateVnd = env.PAYPAL_VND_RATE,
  defaultPlatformFeeRate = env.PAYPAL_PLATFORM_FEE_RATE
): OrderPayoutBreakdown {
  return computeBreakdownPure(order, defaultRateVnd, defaultPlatformFeeRate);
}

export function evaluateOrderPayoutEligibility(
  order: any,
  shop: { status?: string | null; paypal_payout_email?: string | null } | null,
  holdDays = env.PAYPAL_HOLD_DAYS
): { eligible: boolean; reason: string | null; eligibleAt: string | null } {
  return evaluateEligibilityPure(order, shop, holdDays);
}

export const OFFER_COST_MAP: Record<string, number> = {
  FITMEMBER50: 60,
  CAPSTONE2026: 120,
  FITVISION10: 180,
  FITVIP150: 240,
};

export function computeTierFromSpend(
  totalSpend: number,
  thresholds?: { silver?: number; gold?: number; vip?: number }
): MembershipTierId {
  const silverMin = Math.max(0, Number(thresholds?.silver ?? 2_000_000));
  const goldMin = Math.max(silverMin, Number(thresholds?.gold ?? 5_000_000));
  const vipMin = Math.max(goldMin, Number(thresholds?.vip ?? 15_000_000));
  if (totalSpend >= vipMin) return 'vip';
  if (totalSpend >= goldMin) return 'gold';
  if (totalSpend >= silverMin) return 'silver';
  return 'member';
}

export const ALLOWED_ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'shipping', 'completed', 'cancelled'],
  confirmed: ['shipping', 'completed', 'cancelled'],
  shipping: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

let lastExpiredSweepMs = 0;

export function matchVariantIndex(variants: any[], item: any): { index: number; ambiguousColor: boolean } {
  const targetVariantId = item?.variant_id || item?.variant?.id;
  const targetSku = item?.sku || item?.variant?.sku;
  const targetSize = item?.size_label || item?.variant?.size_label;
  const targetColor = item?.color_name || item?.variant?.color_name;

  if (targetVariantId) {
    const idx = variants.findIndex((v) => v.id === targetVariantId);
    if (idx >= 0) return { index: idx, ambiguousColor: false };
  }
  if (targetSku) {
    const idx = variants.findIndex((v) => v.sku === targetSku);
    if (idx >= 0) return { index: idx, ambiguousColor: false };
  }
  if (targetSize && targetColor) {
    const idx = variants.findIndex(
      (v) =>
        String(v.size_label || '').toLowerCase() === String(targetSize).toLowerCase() &&
        String(v.color_name || '').toLowerCase() === String(targetColor).toLowerCase()
    );
    if (idx >= 0) return { index: idx, ambiguousColor: false };
  }
  if (targetSize) {
    const sizeMatches = variants
      .map((v, idx) => ({ v, idx }))
      .filter(({ v }) => String(v.size_label || '').toLowerCase() === String(targetSize).toLowerCase());
    if (sizeMatches.length === 1) {
      return { index: sizeMatches[0].idx, ambiguousColor: false };
    }
    if (sizeMatches.length > 1) {
      return { index: -1, ambiguousColor: true };
    }
  }
  return { index: -1, ambiguousColor: false };
}

export const MAX_CHECKOUT_ITEMS = 50;
export const MAX_ITEM_QUANTITY = 99;

export function parseStrictPositiveQuantity(raw: unknown, itemLabel = 'sản phẩm'): number {
  const num = typeof raw === 'string' && raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > MAX_ITEM_QUANTITY) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Số lượng của ${itemLabel} phải là số nguyên dương từ 1 đến ${MAX_ITEM_QUANTITY}.`
    );
  }
  return num;
}

export function assertValidCheckoutItems(items: unknown): any[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giỏ hàng thanh toán đang trống.');
  }
  if (items.length > MAX_CHECKOUT_ITEMS) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Mỗi lần thanh toán chỉ hỗ trợ tối đa ${MAX_CHECKOUT_ITEMS} dòng sản phẩm.`
    );
  }
  for (const item of items) {
    const pid = String((item as any)?.product_id || (item as any)?.product?.id || '').trim();
    if (!pid) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm trong đơn hàng.');
    }
    parseStrictPositiveQuantity((item as any)?.quantity, (item as any)?.product?.name || pid);
  }
  return items;
}

export async function expireStaleUnpaidPayPalOrders(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastExpiredSweepMs < 60_000) return;
  lastExpiredSweepMs = now;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const staleRes = await client.query<any>(
      `SELECT id, items, coupon_code
       FROM orders
       WHERE payment_method = 'paypal'
         AND payment_status = 'unpaid'
         AND status = 'pending'
         AND created_at < NOW() - INTERVAL '20 minutes'
       ORDER BY created_at ASC
       LIMIT 20
       FOR UPDATE SKIP LOCKED`
    );
    for (const ord of staleRes.rows) {
      if (Array.isArray(ord.items)) {
        for (const item of ord.items) {
          const productId = item?.product_id || item?.product?.id;
          const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
          if (!productId) continue;
          const prodRes = await client.query<{ id: string; variants: any[] }>(
            `SELECT id, variants FROM products WHERE id = $1 FOR UPDATE`,
            [productId]
          );
          const dbProd = prodRes.rows[0];
          if (!dbProd || !Array.isArray(dbProd.variants)) continue;
          const variants = [...dbProd.variants];
          const { index: vIdx } = matchVariantIndex(variants, item);
          if (vIdx >= 0) {
            variants[vIdx] = { ...variants[vIdx], stock: Number(variants[vIdx].stock ?? 0) + qty };
            await client.query(`UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
              dbProd.id,
              JSON.stringify(variants),
            ]);
          }
        }
      }
      if (ord.coupon_code) {
        await client.query(
          `UPDATE vouchers
           SET used_count = GREATEST(0, COALESCE(used_count, 0) - 1), updated_at = NOW()
           WHERE UPPER(code) = UPPER($1)`,
          [String(ord.coupon_code)]
        );
      }
      await client.query(`UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [ord.id]);
    }
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
  } finally {
    client.release();
  }
}

const SHOP_BURST_WINDOW_MS = 3_000;
const SHOP_MAX_BURST_POSTS = 4;
const SHOP_PRODUCT_WINDOW_MS = 60_000;
const SHOP_MAX_POSTS_PER_WINDOW = 30;
export const SHOP_MAX_PRODUCTS_QUOTA = 50;
const shopPostTimestamps = new Map<string, number[]>();

export function assertShopAntiSpam(userId: string): void {
  const now = Date.now();
  const prev = (shopPostTimestamps.get(userId) || []).filter(
    (ts) => now - ts < SHOP_PRODUCT_WINDOW_MS
  );
  const recentBurst = prev.filter((ts) => now - ts < SHOP_BURST_WINDOW_MS);
  if (recentBurst.length >= SHOP_MAX_BURST_POSTS) {
    throw new Error('Phát hiện thao tác gửi quá nhanh (Auto-Click). Vui lòng đợi vài giây rồi thử lại.');
  }
  if (prev.length >= SHOP_MAX_POSTS_PER_WINDOW) {
    const oldest = prev[0];
    const waitSec = Math.max(1, Math.ceil((SHOP_PRODUCT_WINDOW_MS - (now - oldest)) / 1000));
    throw new Error(
      `Hệ thống bảo vệ: Quá nhiều yêu cầu trong 1 phút (${SHOP_MAX_POSTS_PER_WINDOW} lượt). Vui lòng chờ ${waitSec} giây.`
    );
  }
  prev.push(now);
  shopPostTimestamps.set(userId, prev);
}

const MAX_SHOP_IMAGE_DATA_URL_CHARS = 700_000;
const MAX_PRODUCT_VIDEO_DATA_URL_CHARS = 22_000_000;
const ALLOWED_SIZE_SPEC_CATEGORIES = ['shirt', 'polo', 'pants', 'dress'] as const;
const ALLOWED_SIZE_LABELS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;

export const DEFAULT_TOP_SPECS: Record<string, any> = {
  XS: { chest_cm: 92, waist_cm: 78, shoulder_cm: 40.5, length_cm: 68, ease_min_cm: 3, ease_max_cm: 6 },
  S: { chest_cm: 96, waist_cm: 82, shoulder_cm: 42, length_cm: 70, ease_min_cm: 3, ease_max_cm: 7 },
  M: { chest_cm: 100, waist_cm: 86, shoulder_cm: 43.5, length_cm: 72, ease_min_cm: 4, ease_max_cm: 8 },
  L: { chest_cm: 104, waist_cm: 90, shoulder_cm: 45, length_cm: 74, ease_min_cm: 4, ease_max_cm: 8 },
  XL: { chest_cm: 108, waist_cm: 94, shoulder_cm: 46.5, length_cm: 76, ease_min_cm: 5, ease_max_cm: 9 },
  XXL: { chest_cm: 114, waist_cm: 100, shoulder_cm: 48.5, length_cm: 78, ease_min_cm: 5, ease_max_cm: 10 },
};

export const DEFAULT_PANT_SPECS: Record<string, any> = {
  XS: { chest_cm: 0, waist_cm: 72, hip_cm: 90, shoulder_cm: 0, length_cm: 94, ease_min_cm: 1, ease_max_cm: 4 },
  S: { chest_cm: 0, waist_cm: 76, hip_cm: 94, shoulder_cm: 0, length_cm: 96, ease_min_cm: 1, ease_max_cm: 4 },
  M: { chest_cm: 0, waist_cm: 80, hip_cm: 98, shoulder_cm: 0, length_cm: 98, ease_min_cm: 2, ease_max_cm: 4.5 },
  L: { chest_cm: 0, waist_cm: 84, hip_cm: 102, shoulder_cm: 0, length_cm: 100, ease_min_cm: 2, ease_max_cm: 5 },
  XL: { chest_cm: 0, waist_cm: 88, hip_cm: 106, shoulder_cm: 0, length_cm: 102, ease_min_cm: 2, ease_max_cm: 5 },
  XXL: { chest_cm: 0, waist_cm: 94, hip_cm: 112, shoulder_cm: 0, length_cm: 104, ease_min_cm: 2, ease_max_cm: 5 },
};

export function isValidShopImageUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.length > MAX_SHOP_IMAGE_DATA_URL_CHARS) return false;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return true;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) return true;
  return false;
}

export function isValidProductVideoUrl(raw: string): boolean {
  if (!raw) return true;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw.length <= 2048;
  if (/^data:video\/(mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw.length <= MAX_PRODUCT_VIDEO_DATA_URL_CHARS;
  }
  return false;
}

export function parseStockValue(raw: unknown, fallback = 20): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(999, Math.trunc(n)));
}

export function buildStableColorToken(colorHex: string, colorName: string): string {
  const cleanHex = String(colorHex || '')
    .replace(/[^0-9a-fA-F]/g, '')
    .toLowerCase()
    .slice(0, 6);
  if (cleanHex.length >= 3) return cleanHex;
  const slug = String(colorName || 'default')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 8);
  return slug || 'def';
}

export function sanitizeAndValidateSizeSpecs(
  rawSpecs: unknown
): Record<string, any[]> | null {
  if (rawSpecs === null || rawSpecs === undefined) return null;
  if (typeof rawSpecs !== 'object' || Array.isArray(rawSpecs)) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Dữ liệu bảng thông số size (sizeSpecs) không hợp lệ.');
  }

  const cleaned: Record<string, any[]> = {};
  const numericFields = ['chest_min', 'chest_max', 'waist_min', 'waist_max', 'hip_max', 'shoulder', 'length'] as const;

  for (const [cat, rows] of Object.entries(rawSpecs as Record<string, unknown>)) {
    if (!ALLOWED_SIZE_SPEC_CATEGORIES.includes(cat as any)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Danh mục thông số size không hợp lệ: ${cat}`);
    }
    if (!Array.isArray(rows) || rows.length > 10) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Danh sách size cho danh mục "${cat}" không hợp lệ.`);
    }

    cleaned[cat] = rows.map((row: any) => {
      const size = String(row?.size || '').trim().toUpperCase();
      if (!ALLOWED_SIZE_LABELS.includes(size as any)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã size không hợp lệ: "${size}"`);
      }
      const nextRow: Record<string, any> = { size };
      for (const field of numericFields) {
        const val = row?.[field];
        if (val === undefined || val === null || val === '') continue;
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0 || num > 250) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Thông số "${field}" của size ${size} (${cat}) phải nằm trong khoảng 0–250 cm.`
          );
        }
        nextRow[field] = Math.round(num * 10) / 10;
      }
      if (
        nextRow.chest_min !== undefined &&
        nextRow.chest_max !== undefined &&
        nextRow.chest_min > nextRow.chest_max
      ) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Ngực min phải ≤ Ngực max ở size ${size} (${cat}).`);
      }
      if (
        nextRow.waist_min !== undefined &&
        nextRow.waist_max !== undefined &&
        nextRow.waist_min > nextRow.waist_max
      ) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Eo min phải ≤ Eo max ở size ${size} (${cat}).`);
      }
      return nextRow;
    });
  }

  return cleaned;
}

export function normalizePrepTimeCode(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '1_2_DAYS';
  const upper = val.toUpperCase();
  if (['SAME_DAY', '1_2_DAYS', '2_3_DAYS', '3_5_DAYS'].includes(upper)) return upper;
  const lower = val.toLowerCase();
  if (lower.includes('24h') || lower.includes('trong ngày') || lower.includes('same day')) return 'SAME_DAY';
  if (lower.includes('2–3') || lower.includes('2-3')) return '2_3_DAYS';
  if (lower.includes('3–5') || lower.includes('3-5') || lower.includes('5–7') || lower.includes('5-7')) return '3_5_DAYS';
  return '1_2_DAYS';
}

export function resolveShopSizeSpec(
  shopSizeSpecs: Record<string, any[]> | null | undefined,
  category: string,
  sizeLabel: string,
  fallbackSpec: Record<string, any>
): Record<string, any> {
  if (!shopSizeSpecs || typeof shopSizeSpecs !== 'object') return fallbackSpec;
  const catKey =
    category === 'blazer' || category === 'tailored'
      ? 'shirt'
      : category === 'chinos'
        ? 'pants'
        : ['shirt', 'polo', 'pants', 'dress'].includes(category)
          ? category
          : 'shirt';
  const rows = shopSizeSpecs[catKey];
  if (!Array.isArray(rows)) return fallbackSpec;
  const matched = rows.find((r: any) => String(r?.size || '').toUpperCase() === sizeLabel.toUpperCase());
  if (!matched) return fallbackSpec;

  const isPants = catKey === 'pants';
  const chestAvg =
    !isPants && matched.chest_min && matched.chest_max
      ? Math.round((Number(matched.chest_min) + Number(matched.chest_max)) / 2)
      : fallbackSpec.chest_cm;
  const waistAvg =
    matched.waist_min && matched.waist_max
      ? Math.round((Number(matched.waist_min) + Number(matched.waist_max)) / 2)
      : fallbackSpec.waist_cm;

  return {
    ...fallbackSpec,
    chest_cm: isPants ? 0 : Number(chestAvg) || fallbackSpec.chest_cm,
    waist_cm: Number(waistAvg) || fallbackSpec.waist_cm,
    shoulder_cm: isPants ? 0 : Number(matched.shoulder) || fallbackSpec.shoulder_cm,
    hip_cm: Number(matched.hip_max) || fallbackSpec.hip_cm,
    length_cm: Number(matched.length) || fallbackSpec.length_cm,
  };
}

