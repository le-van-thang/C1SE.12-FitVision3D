import crypto from 'crypto';
import { pool, query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ensureCommerceTablesAndSeed } from './commerce.bootstrap.js';
import { PayPalApiError, paypalService } from './paypal.service.js';
import { AppError } from '../../utils/responseEnvelope.js';
import { ErrorCode } from '../../constants/errorCodes.js';
import { verifyPassword, isGoogleOAuthHash, resolveAuthProvider } from '../../utils/password.js';
import { authRepository } from '../auth/auth.repository.js';
import { emailService } from '../../services/email.service.js';
import { userSettingsRepository, type RefundBankRow } from '../userSettings/userSettings.repository.js';
import {
  type OrderPayoutBreakdown,
  calculateCouponDiscount,
  computeOrderPayoutBreakdown as computeBreakdownPure,
  computeSubOrderShippingFee,
  convertVndToUsd,
  evaluateOrderPayoutEligibility as evaluateEligibilityPure,
  extractPayPalCaptureIdFromWebhookEvent,
  extractPayPalErrorReason,
  resolvePayPalPayoutItemOutcome,
} from './payout.helpers.js';

function normalizeVietnameseText(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compareVietnameseAccountNames(
  accountHolderName: string,
  expectedOwnerOrCompanyName: string
): { matched: boolean; score: number } {
  const a = normalizeVietnameseText(accountHolderName);
  const b = normalizeVietnameseText(expectedOwnerOrCompanyName);
  if (!a || !b) return { matched: false, score: 0 };
  if (a === b) return { matched: true, score: 100 };

  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const score = union > 0 ? Math.round((overlap / union) * 100) : 0;
  return { matched: score >= 80, score };
}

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

const OFFER_COST_MAP: Record<string, number> = {
  FITMEMBER50: 60,
  CAPSTONE2026: 120,
  FITVISION10: 180,
  FITVIP150: 240,
};

function computeTierFromSpend(totalSpend: number): MembershipTierId {
  if (totalSpend >= 15_000_000) return 'vip';
  if (totalSpend >= 5_000_000) return 'gold';
  if (totalSpend >= 2_000_000) return 'silver';
  return 'member';
}

const ALLOWED_ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'shipping', 'completed', 'cancelled'],
  confirmed: ['shipping', 'completed', 'cancelled'],
  shipping: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

let lastExpiredSweepMs = 0;

function matchVariantIndex(variants: any[], item: any): { index: number; ambiguousColor: boolean } {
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

async function expireStaleUnpaidPayPalOrders(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastExpiredSweepMs < 60_000) return;
  lastExpiredSweepMs = now;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const staleRes = await client.query<any>(
      `SELECT id, items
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
const SHOP_MAX_PRODUCTS_QUOTA = 50;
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

const MAX_SHOP_IMAGE_DATA_URL_CHARS = 700_000; // ~500KB decoded
const MAX_PRODUCT_VIDEO_DATA_URL_CHARS = 22_000_000; // ~15MB decoded
const ALLOWED_SIZE_SPEC_CATEGORIES = ['shirt', 'polo', 'pants', 'dress'] as const;
const ALLOWED_SIZE_LABELS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;

export function isValidShopImageUrl(raw: string): boolean {
  if (!raw) return true; // empty = cleared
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

function normalizePrepTimeCode(raw?: string | null): string {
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

function resolveShopSizeSpec(
  shopSizeSpecs: Record<string, any[]> | null | undefined,
  category: string,
  sizeLabel: string,
  fallbackSpec: Record<string, any>
): Record<string, any> {
  if (!shopSizeSpecs || typeof shopSizeSpecs !== 'object') return fallbackSpec;
  const catKey =
    category === 'blazer' || category === 'tailored' ? 'shirt' : ['shirt', 'polo', 'pants', 'dress'].includes(category) ? category : 'shirt';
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

export const commerceRepository = {
  async getSettings() {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `SELECT id, marquee_enabled, marquee_items_vi, marquee_items_en,
              hero_badge_vi, hero_title_vi, hero_highlight_vi, updated_at
       FROM platform_settings WHERE id = 'default' LIMIT 1`
    );
    return rows[0] || null;
  },

  async saveSettings(input: {
    marqueeEnabled: boolean;
    marqueeItemsVi: string[];
    marqueeItemsEn?: string[];
    heroBadgeVi: string;
    heroTitleVi: string;
    heroHighlightVi: string;
  }) {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `INSERT INTO platform_settings (
         id, marquee_enabled, marquee_items_vi, marquee_items_en,
         hero_badge_vi, hero_title_vi, hero_highlight_vi, updated_at
       ) VALUES ('default', $1, $2::jsonb, COALESCE($3::jsonb, '[]'::jsonb), $4, $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         marquee_enabled = EXCLUDED.marquee_enabled,
         marquee_items_vi = EXCLUDED.marquee_items_vi,
         marquee_items_en = CASE
           WHEN jsonb_array_length(EXCLUDED.marquee_items_en) > 0 THEN EXCLUDED.marquee_items_en
           ELSE platform_settings.marquee_items_en
         END,
         hero_badge_vi = EXCLUDED.hero_badge_vi,
         hero_title_vi = EXCLUDED.hero_title_vi,
         hero_highlight_vi = EXCLUDED.hero_highlight_vi,
         updated_at = NOW()
       RETURNING *`,
      [
        input.marqueeEnabled,
        JSON.stringify(input.marqueeItemsVi),
        input.marqueeItemsEn ? JSON.stringify(input.marqueeItemsEn) : '[]',
        input.heroBadgeVi,
        input.heroTitleVi,
        input.heroHighlightVi,
      ]
    );
    return rows[0];
  },

  async listVouchers() {
    await ensureCommerceTablesAndSeed();
    return query(
      `SELECT code, discount_type, discount_value, title_vi, title_en,
              sub_vi, sub_en, is_active, show_on_storefront, created_at
       FROM vouchers
       ORDER BY created_at DESC`
    );
  },

  async createVoucher(v: {
    code: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    titleVi: string;
    titleEn: string;
    subVi: string;
    subEn: string;
    active: boolean;
    showOnStorefront: boolean;
  }) {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `INSERT INTO vouchers (
         code, discount_type, discount_value, title_vi, title_en,
         sub_vi, sub_en, is_active, show_on_storefront
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        v.code.toUpperCase(),
        v.discountType,
        v.discountValue,
        v.titleVi,
        v.titleEn,
        v.subVi,
        v.subEn,
        v.active,
        v.showOnStorefront,
      ]
    );
    return rows[0];
  },

  async updateVoucher(
    code: string,
    patch: { is_active?: boolean; show_on_storefront?: boolean }
  ) {
    await ensureCommerceTablesAndSeed();
    const rows = await query(
      `UPDATE vouchers SET
         is_active = COALESCE($2, is_active),
         show_on_storefront = COALESCE($3, show_on_storefront)
       WHERE code = $1
       RETURNING *`,
      [code.toUpperCase(), patch.is_active ?? null, patch.show_on_storefront ?? null]
    );
    return rows[0] || null;
  },

  async deleteVoucher(code: string) {
    await ensureCommerceTablesAndSeed();
    await query('DELETE FROM vouchers WHERE code = $1', [code.toUpperCase()]);
  },

  async listProducts(includeHidden = true) {
    await ensureCommerceTablesAndSeed();
    const whereClause = includeHidden ? '' : 'WHERE is_hidden = FALSE';
    return query(
      `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
              price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
              stretch_type, image_url, secondary_image_url, video_url, description, description_en,
              is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
       FROM products
       ${whereClause}
       ORDER BY created_at DESC, id ASC`
    );
  },

  async moderateProduct(
    id: string,
    patch: { is_hidden?: boolean; sale_price?: number | null }
  ) {
    await ensureCommerceTablesAndSeed();
    const hasSalePrice = patch.sale_price !== undefined;
    const rows = await query(
      `UPDATE products SET
         is_hidden = COALESCE($2, is_hidden),
         sale_price = CASE WHEN $3 THEN $4::integer ELSE sale_price END,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *, rating::float`,
      [id, patch.is_hidden ?? null, hasSalePrice, patch.sale_price ?? null]
    );
    return rows[0] || null;
  },

  async listOrdersForActor(actor: { sub: string; role: string }) {
    await ensureCommerceTablesAndSeed();
    const orderCols = `id, customer_id, customer_name, recipient, items,
                subtotal, shipping_fee, discount_amount, total_amount,
                payment_method, payment_status, status, store_name, shop_id,
                has_bespoke_items, measurement_snapshot,
                payment_group_id, paypal_order_id, paypal_capture_id,
                exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status,
                estimated_delivery, created_at, updated_at`;

    if (actor.role === 'ADMIN') {
      return query(
        `SELECT ${orderCols}
         FROM orders
         ORDER BY created_at DESC`
      );
    }

    if (actor.role === 'SHOP_OWNER') {
      const shopRows = await query<{ id: string; shop_name: string }>(
        'SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1',
        [actor.sub]
      );
      const shop = shopRows[0];
      if (!shop) {
        return query(
          `SELECT ${orderCols}
           FROM orders
           WHERE customer_id = $1
           ORDER BY created_at DESC`,
          [actor.sub]
        );
      }

      return query(
        `SELECT ${orderCols}
         FROM orders
         WHERE shop_id = $1
            OR LOWER(COALESCE(store_name, '')) = LOWER($2)
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(items) AS el
              WHERE LOWER(COALESCE(el->'product'->>'brand_name', '')) = LOWER($2)
            )
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      );
    }

    return query(
      `SELECT ${orderCols}
       FROM orders
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [actor.sub]
    );
  },

  async getOrderCustomerRefundBank(
    orderId: string,
    actor: { sub: string; role: string }
  ): Promise<{
    orderId: string;
    customerId: string;
    customerName: string;
    orderStatus: string;
    paymentStatus: string;
    totalAmount: number;
    refundBank: RefundBankRow | null;
  }> {
    await ensureCommerceTablesAndSeed();

    if (actor.role !== 'ADMIN' && actor.role !== 'SHOP_OWNER') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Chỉ Quản trị viên hoặc Chủ Shop mới có quyền xem tài khoản hoàn tiền của khách hàng.'
      );
    }

    const orderRows = await query<{
      id: string;
      customer_id: string;
      customer_name: string;
      shop_id: string | null;
      store_name: string | null;
      items: any[];
      status: string;
      payment_status: string;
      total_amount: number;
    }>(
      `SELECT id, customer_id, customer_name, shop_id, store_name, items, status, payment_status, total_amount
       FROM orders
       WHERE id = $1
       LIMIT 1`,
      [orderId]
    );

    const order = orderRows[0];
    if (!order) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
    }

    if (actor.role === 'SHOP_OWNER') {
      const shopRows = await query<{ id: string; shop_name: string; status: string }>(
        'SELECT id, shop_name, status FROM shops WHERE owner_id = $1 LIMIT 1',
        [actor.sub]
      );
      const shop = shopRows[0];
      const itemBrands = Array.isArray(order.items)
        ? order.items.map((el: any) => String(el?.product?.brand_name || '').toLowerCase())
        : [];
      const ownsOrder =
        shop &&
        shop.status === 'APPROVED' &&
        (order.shop_id === shop.id ||
          String(order.store_name || '').toLowerCase() === shop.shop_name.toLowerCase() ||
          itemBrands.includes(shop.shop_name.toLowerCase()));

      if (!ownsOrder) {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Bạn không có quyền xem tài khoản hoàn tiền của đơn hàng thuộc gian hàng khác.'
        );
      }
    }

    const isRefundEligibleOrder =
      order.status === 'cancelled' ||
      order.payment_status === 'refunded' ||
      order.payment_status === 'refund_pending';

    let refundBank: RefundBankRow | null = null;
    if (
      (actor.role === 'ADMIN' || isRefundEligibleOrder) &&
      order.customer_id &&
      /^[0-9a-f-]{36}$/i.test(String(order.customer_id))
    ) {
      refundBank = await userSettingsRepository.getRefundBank(order.customer_id);
    }

    return {
      orderId: order.id,
      customerId: order.customer_id,
      customerName: order.customer_name,
      orderStatus: order.status,
      paymentStatus: order.payment_status,
      totalAmount: Number(order.total_amount || 0),
      refundBank,
    };
  },

  async insertValidatedSubOrder(
    client: any,
    order: {
      id: string;
      customer_id: string;
      customer_name: string;
      recipient: any;
      items: any[];
      coupon_code?: string;
      store_name: string;
      estimated_delivery: string;
      measurement_snapshot?: any;
      payment_group_id?: string | null;
      paypal_order_id?: string | null;
      exchange_rate_vnd?: number;
      platform_fee_rate?: number;
      group_subtotal?: number;
      preloaded_wallet?: { tierId: MembershipTierId; unlockedCodes: string[] };
      shop_cache?: Map<string, any>;
    }
  ) {
    if (!Array.isArray(order.items) || order.items.length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng phải có ít nhất 1 sản phẩm.');
    }

    let resolvedShopId: string | null = null;
    let resolvedStoreName = order.store_name || 'FitVision Store';
    let computedSubtotal = 0;
    const distinctShopKeys = new Set<string>();
    const normalizedItems: any[] = [];
    const shopCache = order.shop_cache ?? new Map<string, any>();

    for (const item of order.items) {
      const productId = item?.product_id || item?.product?.id;
      const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
      if (!productId) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm trong đơn hàng.');
      }

      const prodRes = await client.query(
        `SELECT id, name, price, sale_price, variants, is_hidden, shop_id, brand_name
         FROM products
         WHERE id = $1
         FOR UPDATE`,
        [productId]
      );

      const dbProd = prodRes.rows[0];
      if (!dbProd) {
        throw new AppError(
          404,
          ErrorCode.RESOURCE_NOT_FOUND,
          `Sản phẩm "${item?.product?.name || productId}" không tồn tại trong hệ thống.`
        );
      }
      if (dbProd.is_hidden) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Sản phẩm "${dbProd.name}" hiện đang tạm ẩn hoặc ngừng kinh doanh.`
        );
      }

      const shopKey = dbProd.shop_id ? `id:${dbProd.shop_id}` : `brand:${String(dbProd.brand_name || '').trim().toLowerCase()}`;
      distinctShopKeys.add(shopKey);
      if (distinctShopKeys.size > 1) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Mỗi đơn hàng chỉ áp dụng cho sản phẩm thuộc cùng một gian hàng. Vui lòng tách đơn riêng cho từng Shop.'
        );
      }

      if (!resolvedShopId && dbProd.shop_id) {
        resolvedShopId = dbProd.shop_id;
      }
      if (dbProd.brand_name) {
        resolvedStoreName = dbProd.brand_name;
      }

      let ownerShop = shopCache.get(shopKey);
      if (ownerShop === undefined) {
        const shopCheck = await client.query(
          `SELECT id, shop_name, status, COALESCE(operational_mode, 'ACTIVE') AS operational_mode, vacation_note
           FROM shops
           WHERE id = $1 OR LOWER(shop_name) = LOWER($2)
           LIMIT 1`,
          [dbProd.shop_id, dbProd.brand_name]
        );
        ownerShop = shopCheck.rows[0] ?? null;
        shopCache.set(shopKey, ownerShop);
      }
      if (ownerShop) {
        if (!resolvedShopId) resolvedShopId = ownerShop.id;
        if (ownerShop.status === 'SUSPENDED') {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Gian hàng "${ownerShop.shop_name}" hiện đang tạm ngưng hoạt động.`);
        }
        if (ownerShop.status !== 'APPROVED') {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Gian hàng "${ownerShop.shop_name}" chưa hoàn tất phê duyệt để nhận đơn mới.`);
        }
        if (ownerShop.operational_mode === 'VACATION') {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            ownerShop.vacation_note
              ? `Gian hàng "${ownerShop.shop_name}" đang ở chế độ Tạm nghỉ: ${ownerShop.vacation_note}`
              : `Gian hàng "${ownerShop.shop_name}" hiện đang tạm nghỉ nhận đơn mới.`
          );
        }
      }

      const variants = Array.isArray(dbProd.variants) ? [...dbProd.variants] : [];
      const { index: vIdx, ambiguousColor } = matchVariantIndex(variants, item);

      if (variants.length > 0 && ambiguousColor) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Sản phẩm "${dbProd.name}" có nhiều màu cho cùng size, vui lòng chọn đúng biến thể màu sắc.`
        );
      }
      if (variants.length > 0 && vIdx < 0) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Biến thể/size của sản phẩm "${dbProd.name}" không hợp lệ.`);
      }

      let matchedVariant = item?.variant || {};
      if (vIdx >= 0) {
        const currentStock = Number(variants[vIdx].stock ?? 0);
        if (currentStock < qty) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Sản phẩm "${dbProd.name}" (Size ${variants[vIdx].size_label}${variants[vIdx].color_name ? ` - ${variants[vIdx].color_name}` : ''}) chỉ còn ${currentStock} chiếc trong kho.`
          );
        }
        variants[vIdx] = { ...variants[vIdx], stock: currentStock - qty };
        matchedVariant = variants[vIdx];
        await client.query(`UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
          dbProd.id,
          JSON.stringify(variants),
        ]);
      }

      const authoritativePrice = Number(dbProd.sale_price ?? dbProd.price ?? 0);
      computedSubtotal += authoritativePrice * qty;
      normalizedItems.push({
        ...item,
        quantity: qty,
        variant: matchedVariant,
        product: {
          ...(item?.product || {}),
          id: dbProd.id,
          name: dbProd.name,
          brand_name: dbProd.brand_name,
          shop_id: dbProd.shop_id ?? item?.product?.shop_id ?? resolvedShopId ?? null,
          price: Number(dbProd.price),
          sale_price: dbProd.sale_price != null ? Number(dbProd.sale_price) : undefined,
          is_bespoke: false,
        },
      });
    }

    const wallet = order.preloaded_wallet ?? (await this.getMembershipWallet(order.customer_id));
    const cleanCoupon = order.coupon_code ? order.coupon_code.trim().toUpperCase() : '';
    let computedDiscount = 0;

    if (cleanCoupon) {
      const voucherRes = await client.query(
        `SELECT code, discount_type, discount_value, is_active FROM vouchers WHERE UPPER(code) = UPPER($1) LIMIT 1`,
        [cleanCoupon]
      );
      const voucher = voucherRes.rows[0];
      if (!voucher || !voucher.is_active) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" không hợp lệ hoặc đã hết hạn.`);
      }
      if (OFFER_COST_MAP[cleanCoupon] && !wallet.unlockedCodes.includes(cleanCoupon)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã ${cleanCoupon} cần đổi bằng FitPoints trong mục Hội Viên trước khi sử dụng.`);
      }
      if (cleanCoupon === 'FITSILVER5' && wallet.tierId === 'member') {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã FITSILVER5 chỉ áp dụng từ hạng Hội Viên Bạc trở lên.');
      }
      const thresholdSubtotal = order.group_subtotal ?? computedSubtotal;
      if (cleanCoupon === 'FITVISION50' && thresholdSubtotal < 600_000) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã FITVISION50 yêu cầu đơn hàng tối thiểu 600.000₫.');
      }
      computedDiscount = calculateCouponDiscount(
        computedSubtotal,
        voucher.discount_type,
        Number(voucher.discount_value || 0)
      );
    }

    const computedShippingFee = computeSubOrderShippingFee(
      computedSubtotal,
      wallet.tierId,
      cleanCoupon,
      Boolean(cleanCoupon)
    );
    const computedTotal = Math.max(0, computedSubtotal - computedDiscount + computedShippingFee);

    const rateVnd = order.exchange_rate_vnd || env.PAYPAL_VND_RATE;
    const feeRate = order.platform_fee_rate ?? env.PAYPAL_PLATFORM_FEE_RATE;
    const rows = await client.query(
      `INSERT INTO orders (
         id, customer_id, customer_name, recipient, items,
         subtotal, shipping_fee, discount_amount, total_amount,
         payment_method, payment_status, status, store_name, shop_id,
         has_bespoke_items, measurement_snapshot, payment_group_id, paypal_order_id,
         exchange_rate_vnd, platform_fee_rate, payout_status, estimated_delivery
       ) VALUES (
         $1,$2,$3,$4::jsonb,$5::jsonb,
         $6,$7,$8,$9,
         'paypal','unpaid','pending',$10,$11,
         FALSE,$12::jsonb,$13,$14,
         $15,$16,'PENDING_DELIVERY',$17
       )
       RETURNING *`,
      [
        order.id,
        order.customer_id,
        order.customer_name,
        JSON.stringify(order.recipient),
        JSON.stringify(normalizedItems),
        computedSubtotal,
        computedShippingFee,
        computedDiscount,
        computedTotal,
        resolvedStoreName,
        resolvedShopId,
        order.measurement_snapshot ? JSON.stringify(order.measurement_snapshot) : null,
        order.payment_group_id || null,
        order.paypal_order_id || null,
        rateVnd,
        feeRate,
        order.estimated_delivery,
      ]
    );
    return rows.rows[0];
  },

  async createOrder(order: {
    id: string;
    customer_id: string;
    customer_name: string;
    recipient: any;
    items: any[];
    coupon_code?: string;
    subtotal: number;
    shipping_fee: number;
    discount_amount: number;
    total_amount: number;
    payment_method: string;
    payment_status: string;
    status: string;
    store_name: string;
    estimated_delivery: string;
    measurement_snapshot?: any;
  }) {
    await ensureCommerceTablesAndSeed();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const created = await this.insertValidatedSubOrder(client, order);
      await client.query('COMMIT');
      return created;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async createPayPalCheckoutGroup(input: {
    customerId: string;
    customerName: string;
    recipient: any;
    items: any[];
    couponCode?: string;
    estimatedDelivery?: string;
    measurementSnapshot?: any;
  }) {
    await ensureCommerceTablesAndSeed();
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giỏ hàng thanh toán đang trống.');
    }

    // Reclaim stock from stale (>20m) abandoned unpaid PayPal sessions before reserving inventory
    await expireStaleUnpaidPayPalOrders();

    // Lookup authoritative shop ownership & prices from DB so multi-shop splitting is exact
    const requestedProductIds = Array.from(
      new Set(
        input.items
          .map((item) => item?.product_id || item?.product?.id)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    );
    const prodMetaRows =
      requestedProductIds.length > 0
        ? await query<{ id: string; shop_id: string | null; brand_name: string | null; price: number; sale_price: number | null }>(
            `SELECT id, shop_id, brand_name, price, sale_price FROM products WHERE id = ANY($1::varchar[])`,
            [requestedProductIds]
          )
        : [];
    const prodMetaById = new Map(prodMetaRows.map((p) => [p.id, p]));

    let groupTotalSubtotal = 0;
    const groupedMap = new Map<string, { storeName: string; items: any[] }>();
    for (const item of input.items) {
      const pid = item?.product_id || item?.product?.id;
      const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
      const dbMeta = pid ? prodMetaById.get(pid) : undefined;
      if (dbMeta) {
        groupTotalSubtotal += Number(dbMeta.sale_price ?? dbMeta.price ?? 0) * qty;
      }
      const resolvedShopId = dbMeta?.shop_id || item?.product?.shop_id || null;
      const resolvedBrand = String(
        dbMeta?.brand_name || item?.product?.brand_name || 'FitVision Store'
      ).trim();
      const shopKey = resolvedShopId
        ? `shop:${resolvedShopId}`
        : `brand:${resolvedBrand.toLowerCase()}`;
      const existingGroup = groupedMap.get(shopKey);
      if (existingGroup) {
        existingGroup.items.push(item);
      } else {
        groupedMap.set(shopKey, {
          storeName: resolvedBrand || 'FitVision Store',
          items: [item],
        });
      }
    }

    const groups = Array.from(groupedMap.values());
    const paymentGroupId = `FV3DPAY-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    const exchangeRateVnd = env.PAYPAL_VND_RATE;
    const platformFeeRate = env.PAYPAL_PLATFORM_FEE_RATE;
    const estDelivery =
      input.estimatedDelivery ||
      new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('vi-VN');

    const preloadedWallet = await this.getMembershipWallet(input.customerId);
    const shopCache = new Map<string, any>();

    // Phase 1: Reserve inventory & persist sub-orders cleanly BEFORE external PayPal HTTP call
    const client = await pool.connect();
    const createdSubOrders: any[] = [];
    try {
      await client.query('BEGIN');
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const subOrderId = `FV3D-${Date.now().toString().slice(-5)}${i}${Math.floor(10 + Math.random() * 89)}`;
        const created = await this.insertValidatedSubOrder(client, {
          id: subOrderId,
          customer_id: input.customerId,
          customer_name: input.customerName,
          recipient: input.recipient,
          items: g.items,
          coupon_code: i === 0 ? input.couponCode : undefined,
          store_name: g.storeName,
          estimated_delivery: estDelivery,
          measurement_snapshot: input.measurementSnapshot ?? null,
          payment_group_id: paymentGroupId,
          exchange_rate_vnd: exchangeRateVnd,
          platform_fee_rate: platformFeeRate,
          group_subtotal: groupTotalSubtotal,
          preloaded_wallet: preloadedWallet,
          shop_cache: shopCache,
        });
        createdSubOrders.push(created);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const totalVnd = createdSubOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const totalUsd = convertVndToUsd(totalVnd, exchangeRateVnd);
    const storeNamesSummary = createdSubOrders.map((o) => o.store_name).join(', ');

    // Phase 2: Call PayPal Orders v2 OUTSIDE DB lock; restore stock if PayPal call fails
    let paypalOrder: { id: string; status: string; approveUrl: string | null };
    try {
      paypalOrder = await paypalService.createOrder({
        referenceId: paymentGroupId,
        totalUsd,
        description: `FitVision3D (${createdSubOrders.length} don): ${storeNamesSummary}`,
      });
    } catch (ppErr) {
      for (const o of createdSubOrders) {
        await this.updateOrderStatus(o.id, 'cancelled', {
          sub: input.customerId,
          role: 'ADMIN',
        }).catch(() => undefined);
      }
      throw ppErr;
    }

    await query(
      `UPDATE orders SET paypal_order_id = $2, updated_at = NOW() WHERE payment_group_id = $1`,
      [paymentGroupId, paypalOrder.id]
    );

    const updatedOrders = createdSubOrders.map((o) => ({
      ...o,
      paypal_order_id: paypalOrder.id,
    }));

    return {
      paypalOrderId: paypalOrder.id,
      approveUrl: paypalOrder.approveUrl,
      paymentGroupId,
      totalVnd,
      totalUsd,
      exchangeRateVnd,
      orders: updatedOrders,
    };
  },

  async finalizePayPalOrdersAsPaid(
    paypalOrderId: string,
    captureId: string,
    totalPaypalFeeUsd: number
  ) {
    const client = await pool.connect();
    const updatedList: any[] = [];
    try {
      await client.query('BEGIN');
      const ordRes = await client.query<any>(
        `SELECT * FROM orders WHERE paypal_order_id = $1 ORDER BY id ASC FOR UPDATE`,
        [paypalOrderId]
      );
      const orders = ordRes.rows;
      if (orders.length === 0) {
        await client.query('COMMIT');
        return [];
      }
      if (orders.some((o) => o.status === 'cancelled')) {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Nhóm đơn hàng này đã bị hủy trước khi hoàn tất thanh toán PayPal.'
        );
      }

      const totalGroupVnd = orders.reduce((s, o) => s + Math.max(0, Number(o.total_amount || 0)), 0);
      let remainingFeeUsd = Math.max(0, Math.round(totalPaypalFeeUsd * 100) / 100);

      for (let idx = 0; idx < orders.length; idx++) {
        const ord = orders[idx];
        if (ord.payment_status === 'paid') {
          updatedList.push(ord);
          continue;
        }
        const rate = Number(ord.exchange_rate_vnd || env.PAYPAL_VND_RATE);
        const orderUsd = convertVndToUsd(Number(ord.total_amount || 0), rate);

        let shareFeeUsd = 0;
        if (idx === orders.length - 1) {
          shareFeeUsd = Math.max(0, Math.round(remainingFeeUsd * 100) / 100);
        } else if (totalGroupVnd > 0) {
          shareFeeUsd = Math.round(totalPaypalFeeUsd * (Number(ord.total_amount || 0) / totalGroupVnd) * 100) / 100;
          remainingFeeUsd = Math.max(0, remainingFeeUsd - shareFeeUsd);
        }

        const updRes = await client.query(
          `UPDATE orders
           SET payment_status = 'paid',
               paypal_capture_id = $2,
               paid_amount_usd = $3,
               paypal_fee_usd = $4,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [ord.id, captureId || null, orderUsd, shareFeeUsd]
        );
        updatedList.push(updRes.rows[0] || ord);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    for (const updated of updatedList) {
      if (updated?.customer_id && updated?.status !== 'cancelled') {
        await this.awardOrderEarnPointsIfNeeded(updated);
        await this.syncMembershipSpend(updated.customer_id);
      }
    }
    return updatedList;
  },

  async capturePayPalOrderForActor(
    paypalOrderId: string,
    actor: { sub: string; role: string }
  ) {
    await ensureCommerceTablesAndSeed();
    const orders = await query<any>(
      `SELECT * FROM orders WHERE paypal_order_id = $1 ORDER BY created_at ASC`,
      [paypalOrderId]
    );
    if (orders.length === 0) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy phiên thanh toán PayPal tương ứng.');
    }
    if (actor.role !== 'ADMIN' && orders[0].customer_id !== actor.sub) {
      throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền xác nhận đơn hàng này.');
    }
    if (orders.some((o) => o.status === 'cancelled')) {
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        'Đơn hàng PayPal này đã bị hủy trước đó, không thể thu tiền.'
      );
    }
    if (orders.every((o) => o.payment_status === 'paid')) {
      return {
        alreadyPaid: true,
        paypalOrderId,
        captureId: orders[0].paypal_capture_id || '',
        orders,
      };
    }

    const totalVnd = orders.reduce((s, o) => s + Math.max(0, Number(o.total_amount || 0)), 0);
    const rate = Number(orders[0].exchange_rate_vnd || env.PAYPAL_VND_RATE);
    const expectedUsd = convertVndToUsd(totalVnd, rate);

    const capture = await paypalService.captureOrder(paypalOrderId);
    if (capture.status !== 'COMPLETED') {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Giao dịch PayPal chưa hoàn tất (trạng thái: ${capture.status}).`
      );
    }
    if (Math.abs(capture.grossUsd - expectedUsd) > 0.01) {
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        `Số tiền PayPal thu được (${capture.grossUsd} USD) không khớp giá trị đơn hàng (${expectedUsd} USD).`
      );
    }

    const updatedOrders = await this.finalizePayPalOrdersAsPaid(
      paypalOrderId,
      capture.captureId,
      capture.paypalFeeUsd
    );

    return {
      alreadyPaid: false,
      paypalOrderId,
      captureId: capture.captureId,
      grossUsd: capture.grossUsd,
      paypalFeeUsd: capture.paypalFeeUsd,
      payerEmail: capture.payerEmail,
      orders: updatedOrders,
    };
  },

  async cancelPendingPayPalGroup(paypalOrderId: string, actor: { sub: string; role: string }) {
    await ensureCommerceTablesAndSeed();
    const orders = await query<any>(
      `SELECT * FROM orders WHERE paypal_order_id = $1 AND payment_status = 'unpaid' AND status <> 'cancelled'`,
      [paypalOrderId]
    );
    const cancelledIds: string[] = [];
    for (const o of orders) {
      if (actor.role === 'ADMIN' || o.customer_id === actor.sub) {
        await this.updateOrderStatus(o.id, 'cancelled', actor);
        cancelledIds.push(o.id);
      }
    }
    return { cancelledIds };
  },

  async updateOrderStatus(
    orderId: string,
    nextStatus: string,
    actor: { sub: string; role: string }
  ) {
    await ensureCommerceTablesAndSeed();

    // Phase 1: Validate permissions, state transitions, and reserve 'refund_pending' BEFORE external PayPal Refund HTTP call
    let pendingRefundMeta: { captureId: string; amountUsd: number } | null = null;
    const preClient = await pool.connect();
    try {
      await preClient.query('BEGIN');
      const orderRes = await preClient.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
      const existing = orderRes.rows[0];
      if (!existing) {
        await preClient.query('ROLLBACK');
        return null;
      }

      // Enforce strict RBAC ownership
      if (actor.role === 'USER') {
        if (existing.customer_id !== actor.sub) {
          throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền thao tác đơn hàng này.');
        }
        if (nextStatus !== 'cancelled') {
          throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Khách hàng chỉ có thể hủy đơn hàng đang chờ xác nhận.');
        }
        if (!['pending', 'confirmed'].includes(existing.status)) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng đang giao, không thể hủy.');
        }
      } else if (actor.role === 'SHOP_OWNER') {
        const shopRows = await preClient.query<{ id: string; shop_name: string }>(
          'SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1',
          [actor.sub]
        );
        const shop = shopRows.rows[0];
        const ownsOrder =
          shop &&
          (existing.shop_id === shop.id ||
            String(existing.store_name || '').toLowerCase() === shop.shop_name.toLowerCase());
        if (!ownsOrder) {
          throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền cập nhật đơn hàng của gian hàng khác.');
        }
      }

      // Block concurrent operations while an external PayPal refund is in flight (Critical #2 guard)
      if (existing.payment_status === 'refund_pending') {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Đơn hàng đang trong quá trình xử lý hoàn tiền PayPal, vui lòng đợi giây lát.'
        );
      }

      // Enforce PayPal payment guard before confirmed/shipping/completed
      if (
        existing.payment_status !== 'paid' &&
        ['confirmed', 'shipping', 'completed'].includes(nextStatus)
      ) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Đơn hàng chưa hoàn tất thanh toán PayPal nên chưa thể xác nhận hoặc giao hàng.'
        );
      }

      // Enforce forward-only order state machine
      if (existing.status !== nextStatus) {
        const allowed = ALLOWED_ORDER_TRANSITIONS[existing.status] || [];
        if (!allowed.includes(nextStatus)) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Không thể chuyển trạng thái đơn từ "${existing.status}" sang "${nextStatus}".`
          );
        }
      }

      const needsPayPalRefund =
        nextStatus === 'cancelled' &&
        existing.status !== 'cancelled' &&
        existing.payment_status === 'paid' &&
        existing.payment_method === 'paypal';

      if (needsPayPalRefund) {
        if (['PAID_OUT', 'PROCESSING'].includes(String(existing.payout_status || ''))) {
          throw new AppError(
            409,
            ErrorCode.VALIDATION_FAILED,
            'Đơn hàng đã giải ngân hoặc đang trong tiến trình chi trả PayPal, không thể hủy trực tiếp.'
          );
        }
        if (!existing.paypal_capture_id) {
          throw new AppError(409, ErrorCode.VALIDATION_FAILED, 'Không tìm thấy mã giao dịch PayPal Capture để hoàn tiền.');
        }
        const rate = Number(existing.exchange_rate_vnd || env.PAYPAL_VND_RATE);
        const refundAmountUsd =
          existing.paid_amount_usd != null && Number(existing.paid_amount_usd) > 0
            ? Number(existing.paid_amount_usd)
            : convertVndToUsd(Number(existing.total_amount || 0), rate);

        // Mark refund_pending so concurrent payout/cancel requests cannot race while DB lock is released
        await preClient.query(
          `UPDATE orders SET payment_status = 'refund_pending', updated_at = NOW() WHERE id = $1`,
          [orderId]
        );
        pendingRefundMeta = {
          captureId: String(existing.paypal_capture_id),
          amountUsd: refundAmountUsd,
        };
      }
      await preClient.query('COMMIT');
    } catch (err) {
      await preClient.query('ROLLBACK');
      throw err;
    } finally {
      preClient.release();
    }

    // Phase 2: Execute partial PayPal refund OUTSIDE DB lock; restore 'paid' if PayPal rejects
    if (pendingRefundMeta) {
      try {
        await paypalService.refundCapture({
          captureId: pendingRefundMeta.captureId,
          orderId,
          amountUsd: pendingRefundMeta.amountUsd,
          noteToPayer: `Hoan tien huy don hang ${orderId}`,
        });
      } catch (refundErr) {
        await query(
          `UPDATE orders SET payment_status = 'paid', updated_at = NOW()
           WHERE id = $1 AND payment_status = 'refund_pending'`,
          [orderId]
        ).catch(() => undefined);
        throw refundErr;
      }
    }

    // Phase 3: Atomically restore variant stock & commit final order status
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const orderRes = await client.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
      const existing = orderRes.rows[0];
      if (!existing) {
        await client.query('ROLLBACK');
        return null;
      }

      // Restore variant stock when transitioning into 'cancelled'
      if (nextStatus === 'cancelled' && existing.status !== 'cancelled' && Array.isArray(existing.items)) {
        for (const item of existing.items) {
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
            const currentStock = Number(variants[vIdx].stock ?? 0);
            variants[vIdx] = {
              ...variants[vIdx],
              stock: currentStock + qty,
            };
            await client.query(
              `UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`,
              [dbProd.id, JSON.stringify(variants)]
            );
          }
        }
      }

      const isPayPalRefundedOnCancel =
        nextStatus === 'cancelled' &&
        (existing.payment_status === 'refund_pending' ||
          (existing.payment_status === 'paid' && existing.payment_method === 'paypal'));
      const updRes = await client.query(
        `UPDATE orders
         SET status = $2::varchar,
             payment_status = CASE WHEN $3 THEN 'refunded' ELSE payment_status END,
             payout_status = CASE
               WHEN $3 THEN 'EXCLUDED'
               WHEN $2::varchar = 'completed' AND payment_status = 'paid' AND COALESCE(payout_status, 'PENDING_DELIVERY') = 'PENDING_DELIVERY' THEN 'READY_FOR_PAYOUT'
               ELSE payout_status
             END,
             completed_at = CASE WHEN $2::varchar = 'completed' AND completed_at IS NULL THEN NOW() ELSE completed_at END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [orderId, nextStatus, isPayPalRefundedOnCancel]
      );

      await client.query('COMMIT');
      const updated = updRes.rows[0];
      if (updated?.customer_id) {
        if (nextStatus === 'completed') {
          await this.awardOrderEarnPointsIfNeeded(updated);
        } else if (nextStatus === 'cancelled') {
          await this.reconcileCancelledOrderPoints(updated);
        }
        await this.syncMembershipSpend(updated.customer_id);
      }
      return updated || null;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async awardOrderEarnPointsIfNeeded(order: { id: string; customer_id: string; total_amount: number }) {
    const earnedPts = Math.floor((Number(order.total_amount) || 0) / 10_000);
    if (earnedPts <= 0 || !order.customer_id) return;
    const tag = `đơn hàng ${order.id} `;
    const existingLog = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_EARN' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%${tag}%`]
    );
    if (existingLog.length > 0) return;

    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'ORDER_EARN', $2, $3)`,
      [
        order.customer_id,
        earnedPts,
        `Tích điểm đơn hàng ${order.id} (${Number(order.total_amount).toLocaleString('vi-VN')}₫)`,
      ]
    );
  },

  async reconcileCancelledOrderPoints(order: { id: string; customer_id: string; total_amount: number }) {
    const earnedPts = Math.floor((Number(order.total_amount) || 0) / 10_000);
    if (earnedPts <= 0 || !order.customer_id) return;
    const earned = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_EARN' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%đơn hàng ${order.id} %`]
    );
    if (earned.length === 0) return;
    const deducted = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_CANCEL_DEDUCT' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%${order.id}%`]
    );
    if (deducted.length > 0) return;
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'ORDER_CANCEL_DEDUCT', $2, $3)`,
      [order.customer_id, -earnedPts, `Hoàn điểm do hủy đơn hàng ${order.id}`]
    );
  },

  async handlePayPalWebhookEvent(event: any) {
    await ensureCommerceTablesAndSeed();
    const eventType = String(event?.event_type || '');
    const resource = event?.resource || {};

    if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
      const paypalOrderId =
        resource?.supplementary_data?.related_ids?.order_id || resource?.invoice_id || '';
      const captureId = String(resource?.id || '');
      const feeUsd = Number(resource?.seller_receivable_breakdown?.paypal_fee?.value ?? 0) || 0;
      if (paypalOrderId) {
        const orders = await this.finalizePayPalOrdersAsPaid(String(paypalOrderId), captureId, feeUsd);
        return { handled: true, eventType, updatedOrdersCount: orders.length };
      }
    }

    if (eventType === 'PAYMENT.CAPTURE.REFUNDED' || eventType === 'PAYMENT.CAPTURE.REVERSED') {
      const captureId = extractPayPalCaptureIdFromWebhookEvent(eventType, resource);
      if (captureId) {
        const invoiceOrderId = String(resource?.invoice_id || resource?.custom_id || '').trim();
        let affected: Array<{ id: string; payout_status: string | null }> = [];

        if (eventType === 'PAYMENT.CAPTURE.REFUNDED') {
          if (invoiceOrderId) {
            // Partial or per-suborder refund tagged with invoice_id = orderId
            affected = await query<{ id: string; payout_status: string | null }>(
              `UPDATE orders
               SET payment_status = 'refunded',
                   payout_status = CASE
                     WHEN COALESCE(payout_status, 'PENDING_DELIVERY') IN ('PAID_OUT', 'PROCESSING') THEN payout_status
                     ELSE 'EXCLUDED'
                   END,
                   updated_at = NOW()
               WHERE id = $1 AND paypal_capture_id = $2 AND payment_status <> 'refunded'
               RETURNING id, payout_status`,
              [invoiceOrderId, captureId]
            );
          } else {
            // Dashboard/manual refund without invoice_id: only refund all if single-order OR full capture amount
            const groupOrders = await query<{
              id: string;
              payment_status: string;
              paid_amount_usd: number | null;
              total_amount: number;
              exchange_rate_vnd: number | null;
            }>(
              `SELECT id, payment_status, paid_amount_usd::float, total_amount, exchange_rate_vnd
               FROM orders WHERE paypal_capture_id = $1`,
              [captureId]
            );
            const refundedUsd = Number(resource?.amount?.value ?? 0) || 0;
            const totalCaptureUsd = groupOrders.reduce((sum, o) => {
              const rate = Number(o.exchange_rate_vnd || env.PAYPAL_VND_RATE);
              const usd =
                o.paid_amount_usd != null && Number(o.paid_amount_usd) > 0
                  ? Number(o.paid_amount_usd)
                  : convertVndToUsd(Number(o.total_amount || 0), rate);
              return sum + usd;
            }, 0);
            const isFullRefund =
              groupOrders.length <= 1 ||
              (refundedUsd > 0 && Math.abs(refundedUsd - totalCaptureUsd) <= 0.01);

            if (isFullRefund) {
              affected = await query<{ id: string; payout_status: string | null }>(
                `UPDATE orders
                 SET payment_status = 'refunded',
                     payout_status = CASE
                       WHEN COALESCE(payout_status, 'PENDING_DELIVERY') IN ('PAID_OUT', 'PROCESSING') THEN payout_status
                       ELSE 'EXCLUDED'
                     END,
                     updated_at = NOW()
                 WHERE paypal_capture_id = $1 AND payment_status <> 'refunded'
                 RETURNING id, payout_status`,
                [captureId]
              );
            } else {
              // Ambiguous manual partial refund: only update orders explicitly awaiting refund, never healthy sibling shops
              affected = await query<{ id: string; payout_status: string | null }>(
                `UPDATE orders
                 SET payment_status = 'refunded',
                     payout_status = CASE
                       WHEN COALESCE(payout_status, 'PENDING_DELIVERY') IN ('PAID_OUT', 'PROCESSING') THEN payout_status
                       ELSE 'EXCLUDED'
                     END,
                     updated_at = NOW()
                 WHERE paypal_capture_id = $1 AND payment_status = 'refund_pending'
                 RETURNING id, payout_status`,
                [captureId]
              );
              if (affected.length === 0) {
                await query(
                  `INSERT INTO system_audit_logs (user_id, action_type, execution_time_ms, zero_retention_flag, ip_address_hash, created_at)
                   VALUES (NULL, $1, 0, true, 'paypal-webhook', NOW())`,
                  [`PAYPAL_MANUAL_PARTIAL_REFUND_REVIEW:${captureId}`.slice(0, 120)]
                ).catch(() => undefined);
              }
            }
          }
        } else {
          // PAYMENT.CAPTURE.REVERSED (chargeback / full reversal) affects the entire capture
          affected = await query<{ id: string; payout_status: string | null }>(
            `UPDATE orders
             SET payment_status = 'refunded',
                 payout_status = CASE
                   WHEN COALESCE(payout_status, 'PENDING_DELIVERY') IN ('PAID_OUT', 'PROCESSING') THEN payout_status
                   ELSE 'EXCLUDED'
                 END,
                 updated_at = NOW()
             WHERE paypal_capture_id = $1 AND payment_status <> 'refunded'
             RETURNING id, payout_status`,
            [captureId]
          );
        }

        const alreadyDisbursedIds = affected
          .filter((o) => ['PAID_OUT', 'PROCESSING'].includes(String(o.payout_status || '')))
          .map((o) => o.id);
        if (alreadyDisbursedIds.length > 0) {
          await query(
            `INSERT INTO system_audit_logs (user_id, action_type, execution_time_ms, zero_retention_flag, ip_address_hash, created_at)
             VALUES (NULL, $1, 0, true, 'paypal-webhook', NOW())`,
            [`PAYPAL_CAPTURE_REVERSED_AFTER_PAYOUT:${alreadyDisbursedIds.join(',')}`.slice(0, 120)]
          ).catch(() => undefined);
        }
        return { handled: true, eventType, captureId, invoiceOrderId: invoiceOrderId || null, updatedOrdersCount: affected.length };
      }
    }

    const FAILED_OR_PENDING_PAYOUT_EVENTS: Record<string, string> = {
      'PAYMENT.PAYOUTS-ITEM.SUCCEEDED': 'SUCCESS',
      'PAYMENT.PAYOUTS-ITEM.FAILED': 'FAILED',
      'PAYMENT.PAYOUTS-ITEM.DENIED': 'DENIED',
      'PAYMENT.PAYOUTS-ITEM.BLOCKED': 'BLOCKED',
      'PAYMENT.PAYOUTS-ITEM.RETURNED': 'RETURNED',
      'PAYMENT.PAYOUTS-ITEM.REFUNDED': 'REFUNDED',
      'PAYMENT.PAYOUTS-ITEM.CANCELED': 'CANCELED',
      'PAYMENT.PAYOUTS-ITEM.UNCLAIMED': 'UNCLAIMED',
    };

    const mappedItemTxStatus = FAILED_OR_PENDING_PAYOUT_EVENTS[eventType];
    if (mappedItemTxStatus) {
      const batchId = String(resource?.payout_batch_id || '');
      const itemId = String(resource?.payout_item_id || '');
      const senderItemId = String(resource?.payout_item?.sender_item_id || '');
      const receiver = String(resource?.payout_item?.receiver || '').toLowerCase();
      const succeeded = mappedItemTxStatus === 'SUCCESS';
      const webhookReason = succeeded
        ? null
        : extractPayPalErrorReason(resource?.errors) ||
          `PayPal Webhook: ${mappedItemTxStatus}`;
      const outcome = resolvePayPalPayoutItemOutcome(
        mappedItemTxStatus,
        null,
        webhookReason
      );
      if (batchId || itemId || senderItemId) {
        const updPayouts = await query<any>(
          `UPDATE shop_payouts
           SET status = $3::varchar,
               paypal_payout_item_id = COALESCE(NULLIF($2, ''), paypal_payout_item_id),
               note = CASE WHEN $5::text IS NOT NULL THEN $5 ELSE note END,
               paid_at = CASE WHEN $3::varchar = 'SUCCESS' THEN COALESCE(paid_at, NOW()) ELSE NULL END
           WHERE (
               ($6 <> '' AND sender_item_id = $6)
               OR ($2 <> '' AND paypal_payout_item_id = $2)
               OR (paypal_payout_batch_id = $1 AND ($4 = '' OR LOWER(recipient_paypal_email) = $4))
             )
           RETURNING id, order_ids`,
          [batchId, itemId, outcome.status, receiver, outcome.failureReason, senderItemId]
        );
        for (const pRow of updPayouts) {
          const orderIds = Array.isArray(pRow.order_ids) ? pRow.order_ids.map(String) : [];
          if (orderIds.length > 0) {
            await query(
              `UPDATE orders SET payout_status = $2::varchar, updated_at = NOW() WHERE id = ANY($1::varchar[])`,
              [orderIds, outcome.orderPayoutStatus]
            );
          }
        }
        return { handled: true, eventType, batchId, newStatus: outcome.status };
      }
    }

    return { handled: false, eventType };
  },

  async markOrderPaid(orderId: string, actor: { sub: string; role: string }) {
    await ensureCommerceTablesAndSeed();
    if (actor.role !== 'ADMIN') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Chỉ Quản trị viên (ADMIN) mới có quyền xác nhận thanh toán thủ công.'
      );
    }
    const existingRows = await query('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
    const existing = existingRows[0];
    if (!existing) return null;

    if (String(existing.payment_method || 'paypal').toLowerCase() === 'paypal' && !String(existing.paypal_capture_id || '').trim()) {
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        'Đơn PayPal bắt buộc phải được xác nhận qua PayPal Capture hoặc PayPal Webhook (thiếu paypal_capture_id).'
      );
    }

    const rows = await query(
      `UPDATE orders SET payment_status = 'paid', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [orderId]
    );
    const updated = rows[0] || null;
    if (updated?.customer_id && updated?.status !== 'cancelled') {
      await this.awardOrderEarnPointsIfNeeded(updated);
      await this.syncMembershipSpend(updated.customer_id);
    }
    return updated;
  },

  async ensureMembershipRow(userId: string) {
    await ensureCommerceTablesAndSeed();
    const existing = await query('SELECT * FROM user_memberships WHERE user_id = $1 LIMIT 1', [userId]);
    if (existing.length > 0) return existing[0];

    const created = await query(
      `INSERT INTO user_memberships (user_id, total_spend, tier_id, bonus_points, spent_points, unlocked_codes)
       VALUES ($1, 0, 'member', 90, 0, '["FITMEMBER50"]'::jsonb)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *`,
      [userId]
    );
    if (created.length > 0) {
      await query(
        `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
         VALUES ($1, 'WELCOME_BONUS', 90, 'Thưởng chào mừng thành viên Atelier & Hồ sơ 3D (+40 + 50 pts)')`,
        [userId]
      );
      return created[0];
    }
    const retry = await query('SELECT * FROM user_memberships WHERE user_id = $1 LIMIT 1', [userId]);
    return retry[0];
  },

  async syncMembershipSpend(userId: string) {
    await this.ensureMembershipRow(userId);
    const spendRows = await query<{ total_spend: string }>(
      `SELECT COALESCE(SUM(total_amount), 0)::bigint AS total_spend
       FROM orders
       WHERE customer_id = $1 AND status <> 'cancelled' AND (payment_status = 'paid' OR status = 'completed')`,
      [userId]
    );
    const totalSpend = parseInt(spendRows[0]?.total_spend || '0', 10);
    const tierId = computeTierFromSpend(totalSpend);

    const updated = await query(
      `UPDATE user_memberships
       SET total_spend = $2, tier_id = $3, updated_at = NOW()
       WHERE user_id = $1
       RETURNING *`,
      [userId, totalSpend, tierId]
    );
    return updated[0];
  },

  async getMembershipWallet(userId: string) {
    const row = await this.syncMembershipSpend(userId);
    const spendPoints = Math.floor((Number(row.total_spend) || 0) / 10_000);
    const bonusPoints = Number(row.bonus_points) || 0;
    const spentPoints = Number(row.spent_points) || 0;
    const availablePoints = Math.max(0, spendPoints + bonusPoints - spentPoints);

    const logs = await query(
      `SELECT id, action_type, points_delta, description, created_at
       FROM membership_point_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 15`,
      [userId]
    );

    return {
      userId,
      totalSpend: Number(row.total_spend) || 0,
      tierId: (row.tier_id || 'member') as MembershipTierId,
      spendPoints,
      bonusPoints,
      spentPoints,
      availablePoints,
      unlockedCodes: Array.isArray(row.unlocked_codes) ? row.unlocked_codes : ['FITMEMBER50'],
      lastCheckInDate: row.last_check_in_date || null,
      logs,
    };
  },

  async dailyCheckIn(userId: string) {
    const row = await this.ensureMembershipRow(userId);
    const today = new Date().toISOString().slice(0, 10);
    if (row.last_check_in_date === today) {
      const wallet = await this.getMembershipWallet(userId);
      return { alreadyCheckedIn: true, wallet };
    }

    await query(
      `UPDATE user_memberships
       SET bonus_points = bonus_points + 20,
           last_check_in_date = $2,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId, today]
    );
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'CHECK_IN', 20, $2)`,
      [userId, `Điểm danh hằng ngày (${today})`]
    );

    const wallet = await this.getMembershipWallet(userId);
    return { alreadyCheckedIn: false, wallet };
  },

  async redeemMembershipVoucher(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const costPts = OFFER_COST_MAP[code];
    if (!costPts) {
      throw new Error(`Mã ưu đãi ${code} không nằm trong danh sách đổi điểm hội viên.`);
    }

    const wallet = await this.getMembershipWallet(userId);
    if (wallet.unlockedCodes.includes(code)) {
      return { alreadyUnlocked: true, wallet };
    }
    if (wallet.availablePoints < costPts) {
      throw new Error(`Cần thêm ${costPts - wallet.availablePoints} FitPoints để đổi mã ${code}.`);
    }

    const nextUnlocked = [...wallet.unlockedCodes, code];
    await query(
      `UPDATE user_memberships
       SET spent_points = spent_points + $2,
           unlocked_codes = $3::jsonb,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId, costPts, JSON.stringify(nextUnlocked)]
    );
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'REDEEM_VOUCHER', $2, $3)`,
      [userId, -costPts, `Đổi mã ưu đãi ${code} (-${costPts} FitPoints)`]
    );

    const updated = await this.getMembershipWallet(userId);
    return { alreadyUnlocked: false, wallet: updated };
  },

  async ensureShopForUser(userId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query(
      `SELECT id, owner_id, shop_name, brand_slug, phone_number, shop_address, contact_email,
              paypal_payout_email,
              status, rejection_reason, is_verified, COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              COALESCE(prep_time_days, '1–2 ngày làm việc') AS prep_time_days,
              COALESCE(pickup_address, shop_address) AS pickup_address,
              COALESCE(return_address, shop_address) AS return_address,
              COALESCE(return_same_as_pickup, TRUE) AS return_same_as_pickup,
              quick_reply_template,
              COALESCE(notify_new_order_email, TRUE) AS notify_new_order_email,
              COALESCE(notify_low_stock_email, TRUE) AS notify_low_stock_email,
              size_specs,
              approved_at, created_at
       FROM shops
       WHERE owner_id = $1
       LIMIT 1`,
      [userId]
    );
    return shopRows[0] || null;
  },

  async computeShopReputation(shopId: string, shopName: string, isMall: boolean) {
    const revStats = await query<{
      avg_rating: string | null;
      total_reviews: string;
      replied_reviews: string;
    }>(
      `SELECT ROUND(AVG(r.rating)::numeric, 1)::text AS avg_rating,
              COUNT(r.id)::text AS total_reviews,
              COUNT(CASE WHEN r.shop_reply IS NOT NULL AND LENGTH(TRIM(r.shop_reply)) > 0 THEN 1 END)::text AS replied_reviews
       FROM product_reviews r
       INNER JOIN products p ON p.id = r.product_id
       WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)`,
      [shopId, shopName]
    );

    const row = revStats[0];
    const totalReviews = parseInt(row?.total_reviews || '0', 10);
    const repliedReviews = parseInt(row?.replied_reviews || '0', 10);
    const avgRating = totalReviews > 0 ? parseFloat(row?.avg_rating || '0') : 0;
    const responseRate = totalReviews > 0 ? Math.round((repliedReviews / totalReviews) * 100) : 0;

    const prodStats = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM products
       WHERE (shop_id = $1 OR LOWER(brand_name) = LOWER($2)) AND is_hidden = FALSE`,
      [shopId, shopName]
    );
    const activeProductsCount = parseInt(prodStats[0]?.cnt || '0', 10);

    const tier: 'MALL' | 'PREFERRED' | 'REGULAR' = isMall
      ? 'MALL'
      : avgRating >= 4.7 && responseRate >= 80 && totalReviews >= 1
        ? 'PREFERRED'
        : 'REGULAR';

    return {
      ratingAvg: avgRating,
      ratingCount: totalReviews,
      responseRate,
      activeProductsCount,
      tier,
    };
  },

  async listPublicStores() {
    await ensureCommerceTablesAndSeed();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, shop_address, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description, created_at
       FROM shops
       WHERE status = 'APPROVED'
       ORDER BY is_mall DESC, created_at DESC`
    );

    const enriched = await Promise.all(
      shops.map(async (s: any) => ({
        ...s,
        reputation: await this.computeShopReputation(s.id, s.shop_name, Boolean(s.is_mall)),
      }))
    );
    return enriched;
  },

  async getPublicStorefrontBySlug(slugOrBrand: string) {
    await ensureCommerceTablesAndSeed();
    const target = String(slugOrBrand || '').trim();
    const shops = await query<any>(
      `SELECT id, shop_name, brand_slug, phone_number, shop_address, contact_email, city,
              COALESCE(is_mall, FALSE) AS is_mall,
              COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
              vacation_note, vacation_until, banner_url, logo_url, tagline, description,
              COALESCE(prep_time_days, '1_2_DAYS') AS prep_time_days,
              size_specs,
              created_at
       FROM shops
       WHERE status = 'APPROVED'
         AND (LOWER(brand_slug) = LOWER($1) OR LOWER(shop_name) = LOWER($1) OR id::text = $1)
       LIMIT 1`,
      [target]
    );

    const shop = shops[0];
    if (!shop) {
      const seedProds = await query(
        `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
                price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
                stretch_type, image_url, secondary_image_url, video_url, description, description_en,
                is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE (LOWER(brand_name) = LOWER($1) OR LOWER(REPLACE(brand_name, ' ', '-')) = LOWER($1))
           AND is_hidden = FALSE
         ORDER BY created_at DESC`,
        [target]
      );
      if (seedProds.length === 0) return null;
      const brandName = seedProds[0].brand_name;
      const reputation = await this.computeShopReputation('00000000-0000-0000-0000-000000000000', brandName, Boolean(seedProds[0].is_mall));
      return {
        shop: {
          id: seedProds[0].shop_id || brandName,
          shop_name: brandName,
          brand_slug: brandName.toLowerCase().replace(/\s+/g, '-'),
          shop_address: 'Việt Nam',
          is_mall: Boolean(seedProds[0].is_mall),
          operational_mode: 'ACTIVE',
          tagline: 'Thương hiệu đối tác FitVision 3D Atelier',
        },
        reputation,
        products: seedProds,
        reviews: [],
      };
    }

    const [reputation, products, reviews] = await Promise.all([
      this.computeShopReputation(shop.id, shop.shop_name, Boolean(shop.is_mall)),
      query(
        `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
                price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
                stretch_type, image_url, secondary_image_url, video_url, description, description_en,
                is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
         FROM products
         WHERE (shop_id = $1 OR LOWER(brand_name) = LOWER($2)) AND is_hidden = FALSE
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query(
        `SELECT r.id, r.product_id, r.user_name, r.rating, r.comment, r.is_verified_purchase, r.shop_reply, r.created_at, p.name AS product_name
         FROM product_reviews r
         INNER JOIN products p ON p.id = r.product_id
         WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)
         ORDER BY r.created_at DESC
         LIMIT 20`,
        [shop.id, shop.shop_name]
      ),
    ]);

    return { shop, reputation, products, reviews };
  },

  async verifyShopOwnerPasswordForPayoutChange(userId: string, currentPassword?: string, otpCode?: string) {
    const userRows = await query<{ password_hash: string; email: string }>(
      `SELECT password_hash, email FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    const hash = userRows[0]?.password_hash || '';
    const email = userRows[0]?.email || '';

    if (isGoogleOAuthHash(hash)) {
      const cleanOtp = String(otpCode || '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Tài khoản Google: vui lòng bấm "Gửi mã OTP" và nhập mã xác nhận 6 chữ số đã gửi về Email của bạn để đổi Email PayPal.'
        );
      }
      const isOtpValid = emailService.verifyOtp(email, cleanOtp, 'BANK_CHANGE');
      if (!isOtpValid) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Mã OTP xác nhận không chính xác hoặc đã hết hạn (5 phút). Vui lòng yêu cầu mã mới.'
        );
      }
      return;
    }

    const cleanPass = String(currentPassword || '');
    if (!cleanPass) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Vui lòng nhập mật khẩu đăng nhập hiện tại để xác nhận thay đổi Email PayPal nhận tiền.'
      );
    }
    const valid = hash ? await verifyPassword(cleanPass, hash) : false;
    if (!valid) {
      throw new AppError(401, ErrorCode.AUTH_INVALID_CREDENTIALS, 'Mật khẩu xác nhận không chính xác.');
    }
  },

  async logPayPalEmailAudit(userId: string, shopId: string, newEmail: string) {
    await query(
      `INSERT INTO system_audit_logs (user_id, action_type, execution_time_ms, zero_retention_flag, ip_address_hash, created_at)
       VALUES ($1, $2, 0, true, 'shop-portal', NOW())`,
      [userId, `SHOP_PAYPAL_EMAIL_UPDATED:${shopId}:${newEmail}`.slice(0, 120)]
    ).catch(() => undefined);
  },

  async updateShopProfile(
    userId: string,
    payload: {
      shopName?: string;
      phoneNumber?: string;
      contactEmail?: string | null;
      shopAddress?: string;
      paypalPayoutEmail?: string;
      currentPassword?: string;
      pickupAddress?: string;
      returnAddress?: string;
      returnSameAsPickup?: boolean;
      tagline?: string;
      description?: string;
      bannerUrl?: string | null;
      logoUrl?: string | null;
      operationalMode?: 'ACTIVE' | 'VACATION';
      vacationNote?: string;
      vacationUntil?: string | null;
      prepTimeDays?: string;
      quickReplyTemplate?: string | null;
      notifyNewOrderEmail?: boolean;
      notifyLowStockEmail?: boolean;
      sizeSpecs?: Record<string, any[]> | null;
    }
  ) {
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new Error('Không tìm thấy hồ sơ Shop.');
    }
    const cleanName = String(payload.shopName ?? shop.shop_name).trim();
    const cleanPhone = String(payload.phoneNumber ?? shop.phone_number).trim().slice(0, 15);
    const cleanContactEmail =
      payload.contactEmail !== undefined
        ? String(payload.contactEmail || '').trim().slice(0, 255)
        : shop.contact_email || '';
    const cleanPickup = String(
      payload.pickupAddress ?? payload.shopAddress ?? shop.pickup_address ?? shop.shop_address
    )
      .trim()
      .slice(0, 255);
    const returnSame =
      payload.returnSameAsPickup !== undefined
        ? Boolean(payload.returnSameAsPickup)
        : Boolean(shop.return_same_as_pickup ?? true);
    const cleanReturn = returnSame
      ? cleanPickup
      : String(payload.returnAddress ?? shop.return_address ?? cleanPickup).trim().slice(0, 255);
    const cleanAddr = String(payload.shopAddress ?? cleanPickup ?? shop.shop_address).trim().slice(0, 255);
    const cleanPaypal =
      payload.paypalPayoutEmail !== undefined
        ? String(payload.paypalPayoutEmail || '').trim().toLowerCase()
        : (shop.paypal_payout_email || '');
    if (cleanPaypal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanPaypal)) {
      throw new Error('Email PayPal nhận giải ngân không đúng định dạng.');
    }
    const prevEmail = String(shop.paypal_payout_email || '').trim().toLowerCase();
    const paypalEmailChanged = payload.paypalPayoutEmail !== undefined && cleanPaypal !== prevEmail;
    if (paypalEmailChanged) {
      await this.verifyShopOwnerPasswordForPayoutChange(userId, payload.currentPassword);
    }
    const cleanTagline = payload.tagline !== undefined ? String(payload.tagline).trim().slice(0, 255) : shop.tagline;
    const cleanDesc = payload.description !== undefined ? String(payload.description).trim() : shop.description;
    const cleanBanner =
      payload.bannerUrl !== undefined ? String(payload.bannerUrl || '').trim() : shop.banner_url;
    const cleanLogo =
      payload.logoUrl !== undefined ? String(payload.logoUrl || '').trim() : shop.logo_url;
    const opMode =
      payload.operationalMode === 'VACATION' || payload.operationalMode === 'ACTIVE'
        ? payload.operationalMode
        : shop.operational_mode || 'ACTIVE';
    const vacNote =
      payload.vacationNote !== undefined ? String(payload.vacationNote).trim() : shop.vacation_note;
    const vacUntil =
      payload.vacationUntil !== undefined
        ? payload.vacationUntil
          ? new Date(payload.vacationUntil)
          : null
        : shop.vacation_until;
    const prepTime =
      payload.prepTimeDays !== undefined
        ? normalizePrepTimeCode(payload.prepTimeDays)
        : normalizePrepTimeCode(shop.prep_time_days);
    const quickReply =
      payload.quickReplyTemplate !== undefined
        ? String(payload.quickReplyTemplate || '').trim()
        : shop.quick_reply_template;
    const notifyNewOrder =
      payload.notifyNewOrderEmail !== undefined
        ? Boolean(payload.notifyNewOrderEmail)
        : Boolean(shop.notify_new_order_email ?? true);
    const notifyLowStock =
      payload.notifyLowStockEmail !== undefined
        ? Boolean(payload.notifyLowStockEmail)
        : Boolean(shop.notify_low_stock_email ?? true);
    const nextSizeSpecs =
      payload.sizeSpecs !== undefined
        ? sanitizeAndValidateSizeSpecs(payload.sizeSpecs)
        : shop.size_specs || null;

    if (cleanName.length < 2) throw new Error('Tên Shop phải có tối thiểu 2 ký tự.');
    if (cleanPhone.length < 8) throw new Error('Số điện thoại Shop không hợp lệ.');
    if (cleanContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanContactEmail)) {
      throw new Error('Email liên hệ gian hàng không đúng định dạng.');
    }
    if (cleanLogo && !isValidShopImageUrl(cleanLogo)) {
      throw new Error('Ảnh Logo không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).');
    }
    if (cleanBanner && !isValidShopImageUrl(cleanBanner)) {
      throw new Error('Ảnh bìa Banner không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updatedRes = await client.query(
        `UPDATE shops
         SET shop_name = $2, phone_number = $3, contact_email = $4, shop_address = $5,
             pickup_address = $6, return_address = $7, return_same_as_pickup = $8,
             tagline = $9, description = $10, banner_url = $11, logo_url = $12,
             operational_mode = $13, vacation_note = $14, vacation_until = $15,
             prep_time_days = $16, quick_reply_template = $17,
             notify_new_order_email = $18, notify_low_stock_email = $19,
             size_specs = $20::jsonb,
             paypal_payout_email = NULLIF($21, ''),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, owner_id, shop_name, brand_slug, phone_number, contact_email, shop_address,
                   paypal_payout_email, pickup_address, return_address, return_same_as_pickup,
                   status, is_verified, COALESCE(is_mall, FALSE) AS is_mall,
                   COALESCE(operational_mode, 'ACTIVE') AS operational_mode,
                   vacation_note, vacation_until, banner_url, logo_url, tagline, description,
                   prep_time_days, quick_reply_template, notify_new_order_email, notify_low_stock_email, size_specs`,
        [
          shop.id,
          cleanName,
          cleanPhone,
          cleanContactEmail || null,
          cleanAddr,
          cleanPickup || cleanAddr,
          cleanReturn || cleanAddr,
          returnSame,
          cleanTagline || null,
          cleanDesc || null,
          cleanBanner || null,
          cleanLogo || null,
          opMode,
          vacNote || null,
          vacUntil,
          prepTime,
          quickReply || null,
          notifyNewOrder,
          notifyLowStock,
          nextSizeSpecs ? JSON.stringify(nextSizeSpecs) : null,
          cleanPaypal,
        ]
      );

      if (payload.sizeSpecs !== undefined && nextSizeSpecs) {
        const shopProductsRes = await client.query<any>(
          `SELECT id, category, variants FROM products WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($2)`,
          [shop.id, cleanName]
        );
        for (const prod of shopProductsRes.rows) {
          const syncedVariants = (prod.variants || []).map((v: any) => ({
            ...v,
            spec: resolveShopSizeSpec(nextSizeSpecs, prod.category, v.size_label, v.spec || {}),
          }));
          await client.query(`UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
            prod.id,
            JSON.stringify(syncedVariants),
          ]);
        }
      }

      if (cleanName !== shop.shop_name) {
        await client.query(
          `UPDATE products SET brand_name = $2, updated_at = NOW() WHERE shop_id = $1`,
          [shop.id, cleanName]
        );
      }

      await client.query('COMMIT');
      if (paypalEmailChanged) {
        await this.logPayPalEmailAudit(userId, shop.id, cleanPaypal);
      }
      return updatedRes.rows[0];
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  },

  async requestShopBankChangeOtp(userId: string) {
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.VALIDATION_FAILED, 'Không tìm thấy hồ sơ Shop.');
    }
    const user = await authRepository.findUserById(userId);
    if (!user) {
      throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Không tìm thấy tài khoản chủ Shop.');
    }
    const otpCode = String(crypto.randomInt(100000, 1000000));
    emailService.saveOtp(user.email, otpCode, 'BANK_CHANGE', 5 * 60 * 1000);
    await emailService.sendShopBankChangeOtpEmail(user.email, user.full_name, otpCode);

    const [localPart, domainPart] = user.email.split('@');
    const maskedLocal =
      localPart.length <= 2 ? `${localPart[0] || '*'}*` : `${localPart.slice(0, 2)}***${localPart.slice(-1)}`;
    const maskedEmail = `${maskedLocal}@${domainPart || '***'}`;

    const isDevMock = process.env.NODE_ENV !== 'production' && !emailService.isSmtpConfigured();
    return {
      sent: true,
      maskedEmail,
      expiresInSeconds: 300,
      ...(isDevMock ? { devOtp: otpCode } : {}),
    };
  },

  async updateShopBankAccount(
    userId: string,
    payload: {
      bankCode?: string;
      bankName?: string;
      accountNumber?: string;
      accountHolderName?: string;
      currentPassword?: string;
      otpCode?: string;
    }
  ) {
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.VALIDATION_FAILED, 'Không tìm thấy hồ sơ Shop.');
    }

    const user = await authRepository.findUserById(userId);
    if (!user) {
      throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Không tìm thấy tài khoản chủ Shop.');
    }

    // Xác thực danh tính: tài khoản mật khẩu xác thực bằng password, tài khoản Google xác thực bằng OTP 6 số gửi qua Email
    if (isGoogleOAuthHash(user.password_hash)) {
      const cleanOtp = String(payload.otpCode || '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Tài khoản Google: vui lòng bấm "Gửi mã OTP" và nhập mã xác nhận 6 chữ số đã gửi về Email của bạn.'
        );
      }
      const isOtpValid = emailService.verifyOtp(user.email, cleanOtp, 'BANK_CHANGE');
      if (!isOtpValid) {
        throw new AppError(
          400,
          ErrorCode.AUTH_OTP_INVALID,
          'Mã OTP xác nhận không chính xác hoặc đã hết hạn (5 phút). Vui lòng yêu cầu mã mới.'
        );
      }
    } else {
      const pwd = String(payload.currentPassword || '');
      if (!pwd) {
        throw new AppError(
          400,
          ErrorCode.AUTH_INVALID_CREDENTIALS,
          'Bắt buộc nhập mật khẩu tài khoản để xác thực khi thay đổi tài khoản ngân hàng chi trả.'
        );
      }
      const isPasswordValid = await verifyPassword(pwd, user.password_hash);
      if (!isPasswordValid) {
        throw new AppError(
          400,
          ErrorCode.AUTH_INVALID_CREDENTIALS,
          'Mật khẩu xác thực không chính xác. Không thể cập nhật tài khoản ngân hàng.'
        );
      }
    }

    const bankCode = String(payload.bankCode || '').trim().toUpperCase().slice(0, 30);
    const bankName = String(payload.bankName || '').trim().slice(0, 120);
    const accountNumber = String(payload.accountNumber || '').replace(/\s+/g, '').slice(0, 40);
    const accountHolderName = String(payload.accountHolderName || '').trim().slice(0, 150);

    if (!bankCode || !bankName) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng chọn ngân hàng nhận thanh toán.');
    }
    if (!/^[0-9A-Za-z]{6,25}$/.test(accountNumber)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Số tài khoản ngân hàng phải gồm 6–25 ký tự hợp lệ.');
    }
    if (accountHolderName.length < 3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập đầy đủ tên chủ tài khoản ngân hàng.');
    }

    const expectedLegalName =
      shop.legal_representative_name || user.full_name || shop.shop_name;
    const matchResult = compareVietnameseAccountNames(accountHolderName, expectedLegalName);
    if (!matchResult.matched) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Tên chủ tài khoản ngân hàng ("${accountHolderName}") chưa khớp với tên pháp lý/chủ Shop đã xác minh ("${expectedLegalName}", độ khớp ${Math.round(matchResult.score)}%). Theo quy tắc KYC, chủ tài khoản chi trả phải khớp tên đại diện.`
      );
    }

    // Bọc transaction để tránh mất tài khoản mặc định nếu câu lệnh thứ 2 gặp lỗi
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE shop_bank_accounts SET is_primary = FALSE, updated_at = NOW() WHERE shop_id = $1`,
        [shop.id]
      );
      const savedRes = await client.query(
        `INSERT INTO shop_bank_accounts (
           shop_id, bank_code, bank_name, account_number, account_holder_name,
           is_primary, name_match_score, verification_status, updated_at
         ) VALUES ($1, $2, $3, $4, $5, TRUE, $6, 'MATCHED', NOW())
         ON CONFLICT (shop_id, account_number) DO UPDATE
         SET bank_code = EXCLUDED.bank_code,
             bank_name = EXCLUDED.bank_name,
             account_holder_name = EXCLUDED.account_holder_name,
             is_primary = TRUE,
             name_match_score = EXCLUDED.name_match_score,
             verification_status = 'MATCHED',
             updated_at = NOW()
         RETURNING id, bank_code, bank_name, account_number, account_holder_name,
                   is_primary, name_match_score::float, verification_status`,
        [shop.id, bankCode, bankName, accountNumber, accountHolderName, matchResult.score]
      );
      await client.query('COMMIT');
      return savedRes.rows[0];
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  },

  async updateShopPayPalAccount(
    userId: string,
    paypalPayoutEmail: string,
    currentPassword?: string,
    otpCode?: string
  ) {
    await ensureCommerceTablesAndSeed();
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }
    const cleanEmail = String(paypalPayoutEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập Email PayPal hợp lệ.');
    }
    await this.verifyShopOwnerPasswordForPayoutChange(userId, currentPassword, otpCode);

    const rows = await query(
      `UPDATE shops SET paypal_payout_email = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, shop_name, paypal_payout_email`,
      [shop.id, cleanEmail]
    );
    await this.logPayPalEmailAudit(userId, shop.id, cleanEmail);
    return rows[0];
  },

  async getShopDashboard(userId: string) {
    const [shop, user] = await Promise.all([
      this.ensureShopForUser(userId),
      authRepository.findUserById(userId),
    ]);
    const authProvider = resolveAuthProvider(user?.password_hash);
    if (!shop) {
      return {
        shop: null,
        authProvider,
        documents: [],
        bankAccount: null,
        reputation: null,
        products: [],
        orders: [],
        reviews: [],
      };
    }

    const [documents, bankRows, reputation] = await Promise.all([
      query(
        `SELECT id, doc_type, file_url, file_name, qr_parsed_payload, verification_status, reviewer_note, updated_at
         FROM shop_kyc_documents
         WHERE shop_id = $1
         ORDER BY created_at ASC`,
        [shop.id]
      ).catch(() => []),
      query(
        `SELECT id, bank_code, bank_name, account_number, account_holder_name, is_primary, name_match_score::float, verification_status
         FROM shop_bank_accounts
         WHERE shop_id = $1
         ORDER BY is_primary DESC, updated_at DESC
         LIMIT 1`,
        [shop.id]
      ).catch(() => []),
      this.computeShopReputation(shop.id, shop.shop_name, Boolean(shop.is_mall)),
    ]);

    if (shop.status !== 'APPROVED') {
      return {
        shop,
        authProvider,
        documents,
        bankAccount: bankRows[0] || null,
        reputation,
        products: [],
        orders: [],
        reviews: [],
      };
    }

    const products = await query(
      `SELECT id, brand_name, shop_id, COALESCE(is_mall, FALSE) AS is_mall, name, name_en, slug, category, gender_target,
              price, sale_price, rating::float, reviews_count, fabric_material, fabric_material_en,
              stretch_type, image_url, secondary_image_url, video_url, description, description_en,
              is_bestseller, is_bespoke, is_hidden, variants, created_at, updated_at
       FROM products
       WHERE shop_id = $1 OR LOWER(brand_name) = LOWER($2)
       ORDER BY created_at DESC`,
      [shop.id, shop.shop_name]
    );

    const orders = await query(
      `SELECT id, customer_id, customer_name, recipient, items,
              subtotal, shipping_fee, discount_amount, total_amount,
              payment_method, payment_status, status, store_name, shop_id,
              has_bespoke_items, measurement_snapshot,
              payment_group_id, paypal_order_id, paypal_capture_id,
              exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
              platform_fee_rate::float, completed_at, payout_status,
              estimated_delivery, created_at, updated_at
       FROM orders
       WHERE shop_id = $1
          OR LOWER(COALESCE(store_name, '')) = LOWER($2)
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(items) AS el
            WHERE LOWER(COALESCE(el->'product'->>'brand_name', '')) = LOWER($2)
               OR el->'product'->>'shop_id' = $3
          )
       ORDER BY created_at DESC`,
      [shop.id, shop.shop_name, String(shop.id)]
    );

    const reviews = await query(
      `SELECT r.id, r.product_id, r.user_id, r.user_name, r.rating, r.comment,
              r.is_verified_purchase, r.shop_reply, r.created_at, p.name AS product_name
       FROM product_reviews r
       INNER JOIN products p ON p.id = r.product_id
       WHERE p.shop_id = $1 OR LOWER(p.brand_name) = LOWER($2)
       ORDER BY r.created_at DESC
       LIMIT 30`,
      [shop.id, shop.shop_name]
    );

    return {
      shop,
      authProvider,
      documents,
      bankAccount: bankRows[0] || null,
      reputation,
      products,
      orders,
      reviews,
    };
  },

  async getShopPayoutLedger(userId: string) {
    await ensureCommerceTablesAndSeed();
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy hồ sơ Shop.');
    }

    const [orders, payouts] = await Promise.all([
      query<any>(
        `SELECT id, customer_name, items, subtotal, shipping_fee, discount_amount, total_amount,
                payment_status, status, store_name, shop_id,
                paypal_order_id, paypal_capture_id, exchange_rate_vnd,
                paid_amount_usd::float, paypal_fee_usd::float, platform_fee_rate::float,
                completed_at, payout_status, created_at, updated_at
         FROM orders
         WHERE (shop_id = $1 OR LOWER(COALESCE(store_name, '')) = LOWER($2))
           AND payment_status = 'paid'
           AND status <> 'cancelled'
         ORDER BY created_at DESC`,
        [shop.id, shop.shop_name]
      ),
      query<any>(
        `SELECT * FROM shop_payouts WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [shop.id]
      ),
    ]);

    let readyVnd = 0;
    let readyUsd = 0;
    let processingVnd = 0;
    let escrowHoldVnd = 0;
    let paidOutVnd = 0;
    let totalPlatformFeeVnd = 0;
    let totalPaypalFeeVnd = 0;

    const orderLedgers = orders.map((ord) => {
      const bd = computeOrderPayoutBreakdown(ord);
      const elig = evaluateOrderPayoutEligibility(ord, shop, env.PAYPAL_HOLD_DAYS);
      totalPlatformFeeVnd += bd.platformFeeVnd;
      totalPaypalFeeVnd += bd.paypalFeeVnd;

      if (ord.payout_status === 'PAID_OUT') {
        paidOutVnd += bd.netPayoutVnd;
      } else if (ord.payout_status === 'PROCESSING') {
        processingVnd += bd.netPayoutVnd;
      } else if (elig.eligible) {
        readyVnd += bd.netPayoutVnd;
        readyUsd = Math.round((readyUsd + bd.netPayoutUsd) * 100) / 100;
      } else {
        escrowHoldVnd += bd.netPayoutVnd;
      }

      return {
        ...bd,
        orderStatus: ord.status,
        payoutStatus: ord.payout_status,
        paypalCaptureId: ord.paypal_capture_id,
        completedAt: ord.completed_at,
        eligibleForPayout: elig.eligible,
        ineligibleReason: elig.reason,
        eligibleAt: elig.eligibleAt,
        itemsCount: Array.isArray(ord.items)
          ? ord.items.reduce((s: number, it: any) => s + Number(it?.quantity || 1), 0)
          : 0,
        itemsSummary: Array.isArray(ord.items)
          ? ord.items.map((it: any) => ({
              name: it?.product?.name || 'Sản phẩm',
              size: it?.variant?.size_label || 'M',
              qty: Number(it?.quantity || 1),
              unitPriceVnd: Number(it?.product?.sale_price ?? it?.product?.price ?? 0),
            }))
          : [],
        createdAt: ord.created_at,
      };
    });

    return {
      shop: {
        id: shop.id,
        shopName: shop.shop_name,
        status: shop.status,
        paypalPayoutEmail: shop.paypal_payout_email || null,
      },
      policy: {
        exchangeRateVnd: env.PAYPAL_VND_RATE,
        platformFeeRate: env.PAYPAL_PLATFORM_FEE_RATE,
        holdDays: env.PAYPAL_HOLD_DAYS,
        mode: env.PAYPAL_MODE,
      },
      summary: {
        readyVnd,
        readyUsd,
        processingVnd,
        escrowHoldVnd,
        paidOutVnd,
        totalPlatformFeeVnd,
        totalPaypalFeeVnd,
      },
      orderLedgers,
      payoutBatches: payouts,
    };
  },

  async getAdminPayoutOverview() {
    await ensureCommerceTablesAndSeed();
    const [shops, orders, payoutHistory] = await Promise.all([
      query<any>(
        `SELECT id, owner_id, shop_name, brand_slug, status, paypal_payout_email, is_mall
         FROM shops
         ORDER BY created_at DESC`
      ),
      query<any>(
        `SELECT id, customer_name, items, total_amount, payment_method, payment_status, status, store_name, shop_id,
                paypal_capture_id, exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status, created_at, updated_at
         FROM orders
         WHERE payment_status = 'paid' AND status <> 'cancelled'
         ORDER BY created_at DESC`
      ),
      query<any>(`SELECT * FROM shop_payouts ORDER BY created_at DESC LIMIT 80`),
    ]);

    const shopBuckets = new Map<
      string,
      {
        shop: any;
        readyOrders: any[];
        processingOrders: any[];
        holdingOrders: any[];
        paidOutOrders: any[];
        readyNetVnd: number;
        readyNetUsd: number;
        processingNetVnd: number;
        holdingNetVnd: number;
        paidOutNetVnd: number;
        platformCommissionVnd: number;
      }
    >();

    for (const s of shops) {
      shopBuckets.set(String(s.id), {
        shop: s,
        readyOrders: [],
        processingOrders: [],
        holdingOrders: [],
        paidOutOrders: [],
        readyNetVnd: 0,
        readyNetUsd: 0,
        processingNetVnd: 0,
        holdingNetVnd: 0,
        paidOutNetVnd: 0,
        platformCommissionVnd: 0,
      });
    }

    let totalEscrowHoldVnd = 0;
    let totalProcessingVnd = 0;
    let totalReadyDisburseVnd = 0;
    let totalPlatformCommissionVnd = 0;
    let totalPaidOutVnd = 0;

    for (const ord of orders) {
      const matchedShop =
        shops.find((s) => s.id && ord.shop_id && String(s.id) === String(ord.shop_id)) ||
        shops.find(
          (s) =>
            String(s.shop_name || '').trim().toLowerCase() ===
            String(ord.store_name || '').trim().toLowerCase()
        ) ||
        null;

      if (!matchedShop) continue;
      const bucket = shopBuckets.get(String(matchedShop.id))!;
      const bd = computeOrderPayoutBreakdown(ord);
      const elig = evaluateOrderPayoutEligibility(ord, matchedShop, env.PAYPAL_HOLD_DAYS);

      bucket.platformCommissionVnd += bd.platformFeeVnd;
      totalPlatformCommissionVnd += bd.platformFeeVnd;

      if (ord.payout_status === 'PAID_OUT') {
        bucket.paidOutOrders.push({ ...bd, orderStatus: ord.status });
        bucket.paidOutNetVnd += bd.netPayoutVnd;
        totalPaidOutVnd += bd.netPayoutVnd;
      } else if (ord.payout_status === 'PROCESSING') {
        bucket.processingOrders.push({ ...bd, orderStatus: ord.status });
        bucket.processingNetVnd += bd.netPayoutVnd;
        totalProcessingVnd += bd.netPayoutVnd;
      } else if (elig.eligible) {
        bucket.readyOrders.push({ ...bd, orderStatus: ord.status, completedAt: ord.completed_at });
        bucket.readyNetVnd += bd.netPayoutVnd;
        bucket.readyNetUsd = Math.round((bucket.readyNetUsd + bd.netPayoutUsd) * 100) / 100;
        totalReadyDisburseVnd += bd.netPayoutVnd;
      } else {
        bucket.holdingOrders.push({
          ...bd,
          orderStatus: ord.status,
          ineligibleReason: elig.reason,
          eligibleAt: elig.eligibleAt,
        });
        bucket.holdingNetVnd += bd.netPayoutVnd;
        totalEscrowHoldVnd += bd.netPayoutVnd;
      }
    }

    return {
      policy: paypalService.getPublicConfig(),
      summary: {
        totalEscrowHoldVnd,
        totalProcessingVnd,
        totalReadyDisburseVnd,
        totalPlatformCommissionVnd,
        totalPaidOutVnd,
      },
      shops: Array.from(shopBuckets.values()),
      payoutHistory,
    };
  },

  async disburseShopPayouts(shopIds: string[] | undefined, adminUserId: string) {
    await ensureCommerceTablesAndSeed();
    const overview = await this.getAdminPayoutOverview();
    const targetBuckets = overview.shops.filter(
      (b) =>
        b.readyOrders.length > 0 &&
        b.readyNetUsd > 0 &&
        (!Array.isArray(shopIds) || shopIds.length === 0 || shopIds.includes(String(b.shop.id)))
    );

    if (targetBuckets.length === 0) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Không có Shop nào đủ cả 4 điều kiện giải ngân (Paid + Completed + Approved + Có Email PayPal + Hết thời hạn giữ tiền).'
      );
    }

    const senderBatchId = `FV3DBATCH-${Date.now()}`;
    const batchItems = targetBuckets.map((b) => {
      // Preserve exact per-order exchange_rate_vnd USD sum already displayed to Admin
      const usdAmount = Number(b.readyNetUsd.toFixed(2));
      const grossVnd = b.readyOrders.reduce((s, o) => s + o.grossVnd, 0);
      const paypalFeeVnd = b.readyOrders.reduce((s, o) => s + o.paypalFeeVnd, 0);
      const platformFeeVnd = b.readyOrders.reduce((s, o) => s + o.platformFeeVnd, 0);
      const orderIds = b.readyOrders.map((o) => o.orderId);
      const payoutRowId = crypto.randomUUID();
      return {
        payoutRowId,
        bucket: b,
        usdAmount,
        grossVnd,
        paypalFeeVnd,
        platformFeeVnd,
        orderIds,
        item: {
          senderItemId: payoutRowId,
          receiverEmail: String(b.shop.paypal_payout_email || '').trim(),
          amountUsd: usdAmount,
          note: `Giải ngân FitVision 3D cho ${b.shop.shop_name} (${b.readyOrders.length} đơn)`,
        },
      };
    });

    const allOrderIds = batchItems.flatMap((x) => x.orderIds);
    const lockedEntries: Array<{ entry: (typeof batchItems)[number]; payoutRow: any }> = [];

    // Phase 1: Atomically lock verified orders & reserve PROCESSING payout rows BEFORE calling PayPal API
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lockRes = await client.query(
        `SELECT id, payment_method, payment_status, status, payout_status, paypal_capture_id
         FROM orders
         WHERE id = ANY($1::varchar[])
         FOR UPDATE`,
        [allOrderIds]
      );
      const allEligible =
        lockRes.rows.length === allOrderIds.length &&
        lockRes.rows.every((row: any) => {
          const isPayPal = String(row.payment_method || 'paypal').toLowerCase() === 'paypal';
          const hasCapture = !isPayPal || Boolean(String(row.paypal_capture_id || '').trim());
          return (
            hasCapture &&
            row.payment_status === 'paid' &&
            row.status === 'completed' &&
            row.payout_status === 'READY_FOR_PAYOUT'
          );
        });
      if (!allEligible) {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Một số đơn hàng đã được xử lý, thiếu PayPal Capture ID hợp lệ, hoặc đang trong tiến trình giải ngân PayPal.'
        );
      }

      await client.query(
        `UPDATE orders SET payout_status = 'PROCESSING', updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [allOrderIds]
      );

      for (const entry of batchItems) {
        const b = entry.bucket;
        const insRes = await client.query(
          `INSERT INTO shop_payouts (
             id, shop_id, shop_name, recipient_paypal_email, order_ids,
             exchange_rate_vnd, platform_fee_rate,
             gross_vnd, paypal_fee_vnd, platform_fee_vnd, net_payout_vnd, net_payout_usd,
             sender_item_id, paypal_payout_batch_id, paypal_payout_item_id, status, note, raw_response, created_by, paid_at
           ) VALUES (
             $1, $2, $3, $4, $5::jsonb,
             $6, $7,
             $8, $9, $10, $11, $12,
             $1, NULL, NULL, 'PROCESSING'::varchar, $13, $14::jsonb, $15, NULL
           )
           RETURNING *`,
          [
            entry.payoutRowId,
            b.shop.id,
            b.shop.shop_name,
            entry.item.receiverEmail,
            JSON.stringify(entry.orderIds),
            env.PAYPAL_VND_RATE,
            env.PAYPAL_PLATFORM_FEE_RATE,
            entry.grossVnd,
            entry.paypalFeeVnd,
            entry.platformFeeVnd,
            b.readyNetVnd,
            entry.usdAmount,
            entry.item.note,
            JSON.stringify({ senderBatchId, phase: 'LOCKED_PROCESSING' }),
            adminUserId !== 'system' ? adminUserId : null,
          ]
        );
        lockedEntries.push({ entry, payoutRow: insRes.rows[0] });
      }
      await client.query('COMMIT');
    } catch (lockErr) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw lockErr;
    } finally {
      client.release();
    }

    // Phase 2: Execute PayPal Batch Payout AFTER DB lock is safely committed
    let paypalRes: Awaited<ReturnType<typeof paypalService.createBatchPayout>>;
    try {
      paypalRes = await paypalService.createBatchPayout({
        senderBatchId,
        emailSubject: 'FitVision 3D - Giải ngân doanh thu gian hàng',
        emailMessage: 'Sàn FitVision 3D đã giải ngân doanh thu đơn hàng hoàn tất về ví PayPal của Shop.',
        items: batchItems.map((x) => x.item),
      });
    } catch (apiErr: any) {
      const errMsg = String(apiErr?.message || 'PayPal Payouts API error').slice(0, 500);
      const isDefinitiveClientRejection =
        apiErr instanceof PayPalApiError &&
        apiErr.httpStatus >= 400 &&
        apiErr.httpStatus < 500 &&
        apiErr.httpStatus !== 408 &&
        apiErr.httpStatus !== 429;

      if (isDefinitiveClientRejection) {
        for (const { entry, payoutRow } of lockedEntries) {
          await query(
            `UPDATE shop_payouts
             SET status = 'FAILED'::varchar, note = $2, raw_response = $3::jsonb
             WHERE id = $1`,
            [payoutRow.id, errMsg, JSON.stringify({ senderBatchId, error: errMsg })]
          );
          await query(
            `UPDATE orders SET payout_status = 'READY_FOR_PAYOUT', updated_at = NOW() WHERE id = ANY($1::varchar[])`,
            [entry.orderIds]
          );
        }
        throw apiErr;
      }

      // Network timeout or 5xx: keep PROCESSING lock to prevent Double Payout! Admin must check PayPal / Sync.
      for (const { payoutRow } of lockedEntries) {
        await query(
          `UPDATE shop_payouts
           SET note = CONCAT(COALESCE(note, ''), ' | [UNCERTAIN_TIMEOUT] ', $2),
               raw_response = $3::jsonb
           WHERE id = $1`,
          [payoutRow.id, errMsg, JSON.stringify({ senderBatchId, uncertainTimeoutError: errMsg })]
        );
      }
      throw new AppError(
        502,
        ErrorCode.VALIDATION_FAILED,
        'Kết nối PayPal bị gián đoạn khi gửi lệnh giải ngân. Hệ thống giữ nguyên khóa PROCESSING để chống chuyển tiền 2 lần — hãy kiểm tra PayPal Dashboard và bấm Đồng Bộ.'
      );
    }

    const updatedPayouts: any[] = [];
    for (const { entry, payoutRow } of lockedEntries) {
      const matchedPpItem = paypalRes.items.find(
        (pi) =>
          (pi.senderItemId && pi.senderItemId === entry.item.senderItemId) ||
          String(pi.receiver || '').toLowerCase() === entry.item.receiverEmail.toLowerCase()
      );
      const outcome = resolvePayPalPayoutItemOutcome(
        matchedPpItem?.transactionStatus,
        matchedPpItem ? null : paypalRes.batchStatus,
        matchedPpItem?.itemError
      );

      const updRows = await query(
        `UPDATE shop_payouts
         SET paypal_payout_batch_id = $2,
             paypal_payout_item_id = COALESCE($3, paypal_payout_item_id),
             status = $4::varchar,
             note = $5,
             raw_response = $6::jsonb,
             paid_at = CASE WHEN $4::varchar = 'SUCCESS' THEN COALESCE(paid_at, NOW()) ELSE NULL END
         WHERE id = $1
         RETURNING *`,
        [
          payoutRow.id,
          paypalRes.batchId,
          matchedPpItem?.payoutItemId || null,
          outcome.status,
          outcome.failureReason || entry.item.note,
          JSON.stringify(paypalRes.raw),
        ]
      );
      updatedPayouts.push(updRows[0]);

      await query(
        `UPDATE orders SET payout_status = $2::varchar, updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [entry.orderIds, outcome.orderPayoutStatus]
      );
    }

    return {
      batchId: paypalRes.batchId,
      batchStatus: paypalRes.batchStatus,
      payouts: updatedPayouts,
    };
  },

  async syncAdminPayoutStatus(
    payoutId: string,
    options?: { paypalPayoutBatchId?: string; markFailedIfNotFoundOnPayPal?: boolean }
  ) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>(`SELECT * FROM shop_payouts WHERE id = $1 LIMIT 1`, [payoutId]);
    const payout = rows[0];
    if (!payout) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đợt giải ngân PayPal.');
    }

    const providedBatchId = String(options?.paypalPayoutBatchId || '').trim();
    const effectiveBatchId = String(payout.paypal_payout_batch_id || providedBatchId).trim();

    // Recovery path when createBatchPayout timed out before PayPal Batch ID was saved
    if (!effectiveBatchId) {
      if (options?.markFailedIfNotFoundOnPayPal) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const lockRes = await client.query<any>(
            `SELECT * FROM shop_payouts WHERE id = $1 FOR UPDATE`,
            [payoutId]
          );
          const lockedPayout = lockRes.rows[0];
          if (!lockedPayout) {
            throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đợt giải ngân PayPal.');
          }
          if (lockedPayout.status !== 'PROCESSING') {
            throw new AppError(
              409,
              ErrorCode.VALIDATION_FAILED,
              `Đợt giải ngân đang ở trạng thái ${lockedPayout.status}, không thể đánh dấu thất bại.`
            );
          }
          const updFailed = await client.query(
            `UPDATE shop_payouts
             SET status = 'FAILED'::varchar,
                 note = CONCAT(COALESCE(note, ''), ' | [ADMIN_RECOVERY] Đã xác nhận chưa có giao dịch trên PayPal.')
             WHERE id = $1 AND status = 'PROCESSING'
             RETURNING *`,
            [payoutId]
          );
          const orderIds = Array.isArray(lockedPayout.order_ids)
            ? lockedPayout.order_ids.map(String)
            : [];
          if (orderIds.length > 0) {
            await client.query(
              `UPDATE orders SET payout_status = 'READY_FOR_PAYOUT', updated_at = NOW()
               WHERE id = ANY($1::varchar[]) AND payout_status = 'PROCESSING'`,
              [orderIds]
            );
          }
          await client.query('COMMIT');
          return updFailed.rows[0];
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        'Đợt giải ngân này bị gián đoạn trước khi nhận PayPal Batch ID. Hãy kiểm tra PayPal Dashboard và nhập Batch ID để đồng bộ, hoặc xác nhận đánh dấu FAILED để giải ngân lại.'
      );
    }

    const pp = await paypalService.getBatchPayoutStatus(effectiveBatchId);
    const matchedItem = pp.items.find(
      (it) =>
        (payout.sender_item_id && it.senderItemId === payout.sender_item_id) ||
        (payout.paypal_payout_item_id && it.payoutItemId === payout.paypal_payout_item_id) ||
        String(it.receiver || '').toLowerCase() ===
          String(payout.recipient_paypal_email || '').toLowerCase()
    );
    const outcome = resolvePayPalPayoutItemOutcome(
      matchedItem?.transactionStatus,
      matchedItem ? null : pp.batchStatus,
      matchedItem?.itemError
    );

    const upd = await query(
      `UPDATE shop_payouts
       SET status = $2::varchar,
           paypal_payout_batch_id = COALESCE(NULLIF($6, ''), paypal_payout_batch_id),
           paypal_payout_item_id = COALESCE($3, paypal_payout_item_id),
           note = CASE WHEN $5::text IS NOT NULL THEN $5 ELSE note END,
           paid_at = CASE WHEN $2::varchar = 'SUCCESS' THEN COALESCE(paid_at, NOW()) ELSE NULL END,
           raw_response = $4::jsonb
       WHERE id = $1
       RETURNING *`,
      [
        payoutId,
        outcome.status,
        matchedItem?.payoutItemId || null,
        JSON.stringify(pp.raw),
        outcome.failureReason,
        effectiveBatchId,
      ]
    );

    const orderIds = Array.isArray(payout.order_ids) ? payout.order_ids.map(String) : [];
    if (orderIds.length > 0) {
      await query(
        `UPDATE orders SET payout_status = $2::varchar, updated_at = NOW() WHERE id = ANY($1::varchar[])`,
        [orderIds, outcome.orderPayoutStatus]
      );
    }

    return upd[0];
  },

  async createShopProduct(userId: string, payload: any) {
    const shop = await this.ensureShopForUser(userId);
    if (!shop) {
      throw new Error('Tài khoản chưa có quyền Chủ Shop hợp lệ.');
    }

    const name = String(payload.name || '').trim();
    const price = Number(payload.price);
    const salePrice = payload.salePrice ? Number(payload.salePrice) : null;
    if (name.length < 3) throw new Error('Tên sản phẩm phải có tối thiểu 3 ký tự.');
    if (!Number.isFinite(price) || price < 1_000) throw new Error('Giá bán phải tối thiểu 1.000₫.');
    if (salePrice !== null && (salePrice < 1_000 || salePrice >= price)) {
      throw new Error('Giá khuyến mãi phải từ 1.000₫ trở lên và thấp hơn giá gốc.');
    }

    const rawImg = String(payload.imageUrl || '').trim();
    if (rawImg && !isValidShopImageUrl(rawImg)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Ảnh đại diện sản phẩm không hợp lệ (chỉ chấp nhận URL http/https hoặc ảnh JPG/PNG/WebP tối đa 500KB).'
      );
    }
    const rawVideo = String(payload.videoUrl || '').trim();
    if (rawVideo && !isValidProductVideoUrl(rawVideo)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Định dạng hoặc dung lượng video không hợp lệ (chỉ hỗ trợ URL http/https hoặc video MP4/WebM tối đa 15MB).'
      );
    }

    // Anti-Spam Rate Limiter & Shop Quota Enforcement (only count valid submissions)
    assertShopAntiSpam(userId);

    const quotaRows = await query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM products WHERE shop_id = $1',
      [shop.id]
    );
    if (parseInt(quotaRows[0]?.cnt || '0', 10) >= SHOP_MAX_PRODUCTS_QUOTA) {
      throw new Error(`Hạn mức tối đa mỗi Shop là ${SHOP_MAX_PRODUCTS_QUOTA} sản phẩm để đảm bảo chất lượng sàn.`);
    }

    const category = ['shirt', 'polo', 'pants', 'dress', 'blazer'].includes(payload.category)
      ? payload.category
      : 'shirt';
    const genderTarget = ['male', 'female', 'unisex'].includes(payload.genderTarget)
      ? payload.genderTarget
      : 'unisex';
    const isPants = category === 'pants';
    const stockMap: Record<string, number> = payload.stockMap || {};

    const defaultTopSpecs: Record<string, any> = {
      XS: { chest_cm: 92, waist_cm: 78, shoulder_cm: 40.5, length_cm: 68, ease_min_cm: 3, ease_max_cm: 6 },
      S: { chest_cm: 96, waist_cm: 82, shoulder_cm: 42, length_cm: 70, ease_min_cm: 3, ease_max_cm: 7 },
      M: { chest_cm: 100, waist_cm: 86, shoulder_cm: 43.5, length_cm: 72, ease_min_cm: 4, ease_max_cm: 8 },
      L: { chest_cm: 104, waist_cm: 90, shoulder_cm: 45, length_cm: 74, ease_min_cm: 4, ease_max_cm: 8 },
      XL: { chest_cm: 108, waist_cm: 94, shoulder_cm: 46.5, length_cm: 76, ease_min_cm: 5, ease_max_cm: 9 },
      XXL: { chest_cm: 114, waist_cm: 100, shoulder_cm: 48.5, length_cm: 78, ease_min_cm: 5, ease_max_cm: 10 },
    };
    const defaultPantSpecs: Record<string, any> = {
      XS: { chest_cm: 0, waist_cm: 72, hip_cm: 90, shoulder_cm: 0, length_cm: 94, ease_min_cm: 1, ease_max_cm: 4 },
      S: { chest_cm: 0, waist_cm: 76, hip_cm: 94, shoulder_cm: 0, length_cm: 96, ease_min_cm: 1, ease_max_cm: 4 },
      M: { chest_cm: 0, waist_cm: 80, hip_cm: 98, shoulder_cm: 0, length_cm: 98, ease_min_cm: 2, ease_max_cm: 4.5 },
      L: { chest_cm: 0, waist_cm: 84, hip_cm: 102, shoulder_cm: 0, length_cm: 100, ease_min_cm: 2, ease_max_cm: 5 },
      XL: { chest_cm: 0, waist_cm: 88, hip_cm: 106, shoulder_cm: 0, length_cm: 102, ease_min_cm: 2, ease_max_cm: 5 },
      XXL: { chest_cm: 0, waist_cm: 94, hip_cm: 112, shoulder_cm: 0, length_cm: 104, ease_min_cm: 2, ease_max_cm: 5 },
    };

    const allowedSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
    const requestedSizes: string[] = Array.isArray(payload.sizes) && payload.sizes.length > 0
      ? payload.sizes.filter((s: string) => allowedSizes.includes(s))
      : ['S', 'M', 'L', 'XL'];
    const selectedSizes = requestedSizes.length > 0 ? requestedSizes : ['S', 'M', 'L', 'XL'];

    const fallbackImg =
      rawImg ||
      'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80';

    const rawColors: { colorName: string; colorHex: string; imageUrl?: string }[] =
      Array.isArray(payload.colorVariants) && payload.colorVariants.length > 0
        ? payload.colorVariants.slice(0, 6).map((c: any) => ({
            colorName: String(c?.colorName || 'Màu Tiêu Chuẩn').trim(),
            colorHex: String(c?.colorHex || '#1E293B').trim(),
            imageUrl: String(c?.imageUrl || fallbackImg).trim(),
          }))
        : [
            {
              colorName: String(payload.colorName || 'Đen Obsidian').trim(),
              colorHex: String(payload.colorHex || '#1E293B').trim(),
              imageUrl: fallbackImg,
            },
          ];

    for (const c of rawColors) {
      if (c.imageUrl && !isValidShopImageUrl(c.imageUrl)) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Ảnh của màu "${c.colorName}" không hợp lệ hoặc quá dung lượng tối đa 500KB.`
        );
      }
    }

    const id = `prod-${Date.now()}`;
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;

    const usedTokens = new Set<string>();
    const variants = rawColors.flatMap((c) => {
      let colorToken = buildStableColorToken(c.colorHex, c.colorName);
      let suffix = 1;
      while (usedTokens.has(colorToken)) {
        colorToken = `${buildStableColorToken(c.colorHex, c.colorName)}${suffix++}`;
      }
      usedTokens.add(colorToken);
      const colorKey = `${c.colorHex.toLowerCase()}|${c.colorName.toLowerCase()}`;
      return selectedSizes.map((sz) => ({
        id: `${id}-${colorToken}-${sz.toLowerCase()}`,
        size_label: sz,
        color_name: c.colorName,
        color_hex: c.colorHex,
        image_url: c.imageUrl || fallbackImg,
        sku: `${id.toUpperCase()}-${colorToken.toUpperCase()}-${sz}`,
        stock: parseStockValue(stockMap[`${colorKey}|${sz}`] ?? stockMap[sz], 20),
        spec: resolveShopSizeSpec(
          shop.size_specs,
          category,
          sz,
          isPants ? defaultPantSpecs[sz] : defaultTopSpecs[sz]
        ),
      }));
    });

    const imageUrl = rawColors[0]?.imageUrl || fallbackImg;
    const secondaryImageUrl =
      rawColors[1]?.imageUrl && rawColors[1].imageUrl !== imageUrl ? rawColors[1].imageUrl : null;

    const isBespoke = false;

    const rows = await query(
      `INSERT INTO products (
         id, brand_name, shop_id, is_mall, name, name_en, slug, category, gender_target,
         price, sale_price, rating, reviews_count, fabric_material, fabric_material_en,
         stretch_type, image_url, secondary_image_url, video_url, description, description_en, is_bestseller, is_bespoke, is_hidden, variants
       ) VALUES (
         $1, $2, $3, $4, $5, $5, $6, $7, $8,
         $9, $10, 0.0, 0, $11, $11,
         $12, $13, $14, $15, $16, $16, TRUE, $18, FALSE, $17::jsonb
       ) RETURNING *, rating::float`,
      [
        id,
        shop.shop_name,
        shop.id,
        Boolean(shop.is_mall),
        name,
        slug,
        category,
        genderTarget,
        price,
        salePrice && salePrice > 0 && salePrice < price ? salePrice : null,
        String(payload.fabricMaterial || '100% Cotton cao cấp thoáng mát').trim(),
        String(payload.stretchType || 'Co giãn nhẹ (2-3%)'),
        imageUrl,
        secondaryImageUrl,
        rawVideo || null,
        String(payload.description || 'Thiết kế thời trang chuẩn phom dáng, hỗ trợ chọn size chính xác bằng AI quét vóc dáng 3D FitVision.').trim(),
        JSON.stringify(variants),
        isBespoke,
      ]
    );
    return rows[0];
  },

  suggestProductDescription(payload: any): string {
    const name = String(payload.name || 'Sản phẩm thời trang mới').trim();
    const catMap: Record<string, string> = {
      shirt: 'áo sơ mi thanh lịch, đứng phom vai và thoáng khí suốt ngày dài',
      polo: 'áo polo/thun cổ bẻ trẻ trung, năng động phù hợp cả đi làm và dạo phố',
      pants: 'quần phom chuẩn hiện đại, tôn dáng đôi chân và thoải mái vận động',
      dress: 'thiết kế đầm tôn đường nét cơ thể nhẹ nhàng, thanh thoát',
      blazer: 'áo khoác/blazer phom dáng thanh lịch, chuẩn công sở & sự kiện',
    };
    const genderMap: Record<string, string> = {
      male: 'nam giới',
      female: 'nữ giới',
      unisex: 'cả nam và nữ (Unisex)',
    };
    const catDesc = catMap[payload.category] || 'trang phục thiết kế chuẩn phom hiện đại';
    const genderDesc = genderMap[payload.genderTarget] || 'mọi vóc dáng';
    const material = String(payload.fabricMaterial || 'Cotton cao cấp').trim();
    const stretch = String(payload.stretchType || 'Co giãn nhẹ (2-3%)').trim();
    const colors: string[] = Array.isArray(payload.colors) && payload.colors.length > 0
      ? payload.colors.filter(Boolean)
      : ['Màu tiêu chuẩn'];
    const sizes: string[] = Array.isArray(payload.sizes) && payload.sizes.length > 0
      ? payload.sizes
      : ['S', 'M', 'L', 'XL'];
    const toneHint = payload.visualTone?.dominantColor
      ? ` Sắc độ chủ đạo ${payload.visualTone.dominantColor}${payload.visualTone?.brightness === 'light' ? ' tươi sáng, dễ phối đồ' : payload.visualTone?.brightness === 'dark' ? ' trầm sang trọng, che khuyết điểm tốt' : ' hài hòa hiện đại'}.`
      : '';
    const videoLine = payload.hasVideo ? ' Có video quay cận chất vải & lên phom thực tế tại gian hàng.' : '';

    return [
      `${name} — mẫu ${catDesc}, thiết kế dành riêng cho ${genderDesc}.${toneHint}`,
      `• Chất liệu: ${material} kết hợp đặc tính ${stretch.toLowerCase()}, bề mặt vải mềm mịn, ít nhăn và giữ phom bền đẹp sau nhiều lần giặt.`,
      `• Bảng màu đa dạng (${colors.length} phiên bản): ${colors.join(', ')}.${videoLine}`,
      `• Đủ kích cỡ: ${sizes.join(' / ')} — Hỗ trợ công nghệ Quét AI 3D FitVision chỉ với 1 bức ảnh để chọn đúng size vừa vặn nhất theo chiều cao, cân nặng & 13 số đo cơ thể của bạn.`,
    ].join('\n');
  },

  async updateShopProduct(userId: string, isAdmin: boolean, productId: string, patch: any) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query('SELECT id, shop_name, size_specs FROM shops WHERE owner_id = $1 LIMIT 1', [userId]);
    const shop = shopRows[0];
    if (!shop && !isAdmin) return null;

    const ownerFilter = isAdmin ? 'TRUE' : '(shop_id = $2 OR LOWER(brand_name) = LOWER($3))';
    const lookupParams: any[] = isAdmin ? [productId] : [productId, shop.id, shop.shop_name];
    const existingRows = await query<any>(
      `SELECT * FROM products WHERE id = $1 AND ${ownerFilter} LIMIT 1`,
      lookupParams
    );
    const existing = existingRows[0];
    if (!existing) return null;

    const nextName =
      patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (nextName.length < 3) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Tên sản phẩm phải có tối thiểu 3 ký tự.');
    }
    const nextNameEn =
      patch.nameEn !== undefined
        ? String(patch.nameEn).trim() || existing.name_en || nextName
        : existing.name_en || nextName;

    const nextCategory =
      ['shirt', 'polo', 'pants', 'dress', 'blazer'].includes(patch.category)
        ? patch.category
        : existing.category;
    const nextGender =
      ['male', 'female', 'unisex'].includes(patch.genderTarget)
        ? patch.genderTarget
        : existing.gender_target;
    const nextPrice =
      patch.price !== undefined ? Math.max(1000, Number(patch.price) || existing.price) : existing.price;
    const nextSalePrice =
      patch.salePrice !== undefined
        ? patch.salePrice !== null && Number(patch.salePrice) >= 1000 && Number(patch.salePrice) < nextPrice
          ? Number(patch.salePrice)
          : null
        : existing.sale_price;
    const nextHidden =
      typeof patch.isHidden === 'boolean' ? patch.isHidden : Boolean(existing.is_hidden);
    const nextBespoke =
      typeof patch.isBespoke === 'boolean' ? patch.isBespoke : Boolean(existing.is_bespoke);
    const nextFabric =
      patch.fabricMaterial !== undefined
        ? String(patch.fabricMaterial).trim() || existing.fabric_material
        : existing.fabric_material;
    const nextFabricEn =
      patch.fabricMaterialEn !== undefined
        ? String(patch.fabricMaterialEn).trim() || existing.fabric_material_en || nextFabric
        : existing.fabric_material_en || nextFabric;
    const nextStretch =
      patch.stretchType !== undefined
        ? String(patch.stretchType).trim() || existing.stretch_type
        : existing.stretch_type;
    const nextDesc =
      patch.description !== undefined ? String(patch.description).trim() : existing.description;
    const nextDescEn =
      patch.descriptionEn !== undefined
        ? String(patch.descriptionEn).trim() || existing.description_en || nextDesc
        : existing.description_en || nextDesc;
    const nextVideoUrl =
      patch.videoUrl !== undefined ? (String(patch.videoUrl || '').trim() || null) : existing.video_url;
    if (nextVideoUrl && !isValidProductVideoUrl(nextVideoUrl)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Đường dẫn hoặc định dạng video sản phẩm không hợp lệ.'
      );
    }

    let nextVariants = existing.variants || [];
    let nextImageUrl =
      patch.imageUrl !== undefined
        ? String(patch.imageUrl || '').trim() || existing.image_url
        : existing.image_url;
    if (patch.imageUrl !== undefined && nextImageUrl && !isValidShopImageUrl(nextImageUrl)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Ảnh đại diện sản phẩm không hợp lệ hoặc vượt quá 500KB.'
      );
    }
    let nextSecondaryImageUrl = existing.secondary_image_url;

    const hasVariantRebuild =
      Array.isArray(patch.colorVariants) ||
      Array.isArray(patch.sizes) ||
      (patch.stockMap && typeof patch.stockMap === 'object');

    if (hasVariantRebuild) {
      const isPants = nextCategory === 'pants';
      const defaultTopSpecs: Record<string, any> = {
        XS: { chest_cm: 92, waist_cm: 78, shoulder_cm: 40.5, length_cm: 68, ease_min_cm: 3, ease_max_cm: 6 },
        S: { chest_cm: 96, waist_cm: 82, shoulder_cm: 42, length_cm: 70, ease_min_cm: 3, ease_max_cm: 7 },
        M: { chest_cm: 100, waist_cm: 86, shoulder_cm: 43.5, length_cm: 72, ease_min_cm: 4, ease_max_cm: 8 },
        L: { chest_cm: 104, waist_cm: 90, shoulder_cm: 45, length_cm: 74, ease_min_cm: 4, ease_max_cm: 8 },
        XL: { chest_cm: 108, waist_cm: 94, shoulder_cm: 46.5, length_cm: 76, ease_min_cm: 5, ease_max_cm: 9 },
        XXL: { chest_cm: 114, waist_cm: 100, shoulder_cm: 48.5, length_cm: 78, ease_min_cm: 5, ease_max_cm: 10 },
      };
      const defaultPantSpecs: Record<string, any> = {
        XS: { chest_cm: 0, waist_cm: 72, hip_cm: 90, shoulder_cm: 0, length_cm: 94, ease_min_cm: 1, ease_max_cm: 4 },
        S: { chest_cm: 0, waist_cm: 76, hip_cm: 94, shoulder_cm: 0, length_cm: 96, ease_min_cm: 1, ease_max_cm: 4 },
        M: { chest_cm: 0, waist_cm: 80, hip_cm: 98, shoulder_cm: 0, length_cm: 98, ease_min_cm: 1, ease_max_cm: 4 },
        L: { chest_cm: 0, waist_cm: 84, hip_cm: 102, shoulder_cm: 0, length_cm: 100, ease_min_cm: 2, ease_max_cm: 5 },
        XL: { chest_cm: 0, waist_cm: 88, hip_cm: 106, shoulder_cm: 0, length_cm: 102, ease_min_cm: 2, ease_max_cm: 5 },
        XXL: { chest_cm: 0, waist_cm: 94, hip_cm: 112, shoulder_cm: 0, length_cm: 104, ease_min_cm: 2, ease_max_cm: 5 },
      };

      const rawColors =
        Array.isArray(patch.colorVariants) && patch.colorVariants.length > 0
          ? patch.colorVariants.slice(0, 6).map((c: any) => ({
              colorName: String(c?.colorName || 'Default').trim(),
              colorHex: String(c?.colorHex || '#14171C').trim(),
              imageUrl: String(c?.imageUrl || nextImageUrl).trim(),
            }))
          : Array.from(
              new Map(
                (existing.variants || []).map((v: any) => [
                  `${String(v.color_hex || '#14171C').toLowerCase()}|${String(v.color_name || '').toLowerCase()}`,
                  {
                    colorName: v.color_name || 'Default',
                    colorHex: v.color_hex || '#14171C',
                    imageUrl: v.image_url || nextImageUrl,
                  },
                ])
              ).values()
            );

      for (const c of rawColors) {
        if (c.imageUrl && !isValidShopImageUrl(c.imageUrl)) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Ảnh của màu "${c.colorName}" không hợp lệ hoặc vượt quá 500KB.`
          );
        }
      }

      const validSizes: string[] =
        Array.isArray(patch.sizes) && patch.sizes.length > 0
          ? patch.sizes.filter((s: string) => ['XS', 'S', 'M', 'L', 'XL', 'XXL'].includes(s))
          : Array.from(new Set((existing.variants || []).map((v: any) => v.size_label).filter(Boolean)));
      const finalSizes = validSizes.length > 0 ? validSizes : ['S', 'M', 'L', 'XL'];
      const stockMap: Record<string, unknown> = patch.stockMap || {};

      // Index existing variants by (color_hex|color_name|size) and (color_hex|size) to preserve stable IDs, SKUs & stocks
      const existingByExact = new Map<string, any>();
      const existingByHexSize = new Map<string, any>();
      for (const v of existing.variants || []) {
        const hex = String(v.color_hex || '#14171C').toLowerCase();
        const cname = String(v.color_name || '').toLowerCase();
        const sz = String(v.size_label || '').toUpperCase();
        existingByExact.set(`${hex}|${cname}|${sz}`, v);
        if (!existingByHexSize.has(`${hex}|${sz}`)) {
          existingByHexSize.set(`${hex}|${sz}`, v);
        }
      }

      const usedTokens = new Set<string>();
      nextVariants = rawColors.flatMap((c: any) => {
        const baseToken = buildStableColorToken(c.colorHex, c.colorName);
        let colorToken = baseToken;
        let suffix = 1;
        while (usedTokens.has(colorToken)) {
          colorToken = `${baseToken}${suffix++}`;
        }
        usedTokens.add(colorToken);
        const colorKey = `${c.colorHex.toLowerCase()}|${c.colorName.toLowerCase()}`;

        return finalSizes.map((sz) => {
          const prevVariant =
            existingByExact.get(`${colorKey}|${sz}`) ||
            existingByHexSize.get(`${c.colorHex.toLowerCase()}|${sz}`);
          const prevStock =
            prevVariant && typeof prevVariant.stock === 'number' ? prevVariant.stock : 20;
          const explicitStock =
            stockMap[`${colorKey}|${sz}`] !== undefined
              ? stockMap[`${colorKey}|${sz}`]
              : stockMap[sz];

          return {
            id: prevVariant?.id || `${productId}-${colorToken}-${sz.toLowerCase()}`,
            size_label: sz,
            color_name: c.colorName,
            color_hex: c.colorHex,
            image_url: c.imageUrl || nextImageUrl,
            sku: prevVariant?.sku || `${productId.toUpperCase()}-${colorToken.toUpperCase()}-${sz}`,
            stock: parseStockValue(explicitStock, prevStock),
            spec: resolveShopSizeSpec(
              shop?.size_specs,
              nextCategory,
              sz,
              isPants ? defaultPantSpecs[sz] : defaultTopSpecs[sz]
            ),
          };
        });
      });

      if (rawColors[1]?.imageUrl && rawColors[1].imageUrl !== nextImageUrl) {
        nextSecondaryImageUrl = rawColors[1].imageUrl;
      } else {
        nextSecondaryImageUrl = null;
      }
    }

    const rows = await query(
      `UPDATE products SET
         name = $2,
         name_en = $3,
         category = $4,
         gender_target = $5,
         price = $6,
         sale_price = $7,
         is_hidden = $8,
         is_bespoke = $9,
         fabric_material = $10,
         fabric_material_en = $11,
         stretch_type = $12,
         image_url = $13,
         secondary_image_url = $14,
         video_url = $15,
         description = $16,
         description_en = $17,
         variants = $18::jsonb,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *, rating::float`,
      [
        productId,
        nextName,
        nextNameEn,
        nextCategory,
        nextGender,
        nextPrice,
        nextSalePrice,
        nextHidden,
        nextBespoke,
        nextFabric,
        nextFabricEn,
        nextStretch,
        nextImageUrl,
        nextSecondaryImageUrl,
        nextVideoUrl,
        nextDesc,
        nextDescEn,
        JSON.stringify(nextVariants),
      ]
    );
    return rows[0] || null;
  },

  async deleteShopProduct(userId: string, isAdmin: boolean, productId: string) {
    await ensureCommerceTablesAndSeed();
    const shopRows = await query('SELECT id, shop_name, size_specs FROM shops WHERE owner_id = $1 LIMIT 1', [userId]);
    const shop = shopRows[0];
    if (!shop && !isAdmin) return false;

    const ownerFilter = isAdmin ? 'TRUE' : '(shop_id = $2 OR LOWER(brand_name) = LOWER($3))';
    const params: any[] = isAdmin ? [productId] : [productId, shop.id, shop.shop_name];
    const rows = await query(`DELETE FROM products WHERE id = $1 AND ${ownerFilter} RETURNING id`, params);
    return rows.length > 0;
  },

  async listProductReviews(productId: string) {
    await ensureCommerceTablesAndSeed();
    return query(
      `SELECT id, product_id, user_id, user_name, rating, comment, is_verified_purchase, shop_reply, created_at
       FROM product_reviews
       WHERE product_id = $1
       ORDER BY created_at DESC`,
      [productId]
    );
  },

  async createProductReview(input: {
    productId: string;
    userId: string;
    userName: string;
    rating: number;
    comment: string;
  }) {
    await ensureCommerceTablesAndSeed();
    const purchased = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM orders
       WHERE customer_id = $1 AND status <> 'cancelled' AND (status = 'completed' OR payment_status = 'paid')
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(items) AS el
           WHERE el->'product'->>'id' = $2
         )`,
      [input.userId, input.productId]
    );
    const isVerifiedPurchase = parseInt(purchased[0]?.cnt || '0', 10) > 0;
    if (!isVerifiedPurchase) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Bạn cần mua và thanh toán hoặc hoàn tất đơn hàng chứa sản phẩm này trước khi gửi đánh giá.'
      );
    }

    const dupReview = await query<{ id: number }>(
      `SELECT id FROM product_reviews WHERE product_id = $1 AND user_id = $2 LIMIT 1`,
      [input.productId, input.userId]
    );
    if (dupReview.length > 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Bạn đã đánh giá sản phẩm này rồi.');
    }

    const inserted = await query(
      `INSERT INTO product_reviews (product_id, user_id, user_name, rating, comment, is_verified_purchase)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [input.productId, input.userId, input.userName, input.rating, input.comment, isVerifiedPurchase]
    );

    const stats = await query<{ avg_rating: string; total_cnt: string }>(
      `SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 5.0)::text AS avg_rating,
              COUNT(*)::text AS total_cnt
       FROM product_reviews
       WHERE product_id = $1`,
      [input.productId]
    );

    const newRating = parseFloat(stats[0]?.avg_rating || '5.0');
    const newCount = parseInt(stats[0]?.total_cnt || '1', 10);

    await query(
      `UPDATE products SET rating = $2, reviews_count = $3, updated_at = NOW() WHERE id = $1`,
      [input.productId, newRating, newCount]
    );

    return {
      review: inserted[0],
      rating: newRating,
      reviews_count: newCount,
    };
  },

  async replyProductReview(
    reviewId: number,
    shopReply: string,
    actor?: { sub: string; role: string }
  ) {
    await ensureCommerceTablesAndSeed();

    const reviewRows = await query<{
      id: number;
      product_id: string;
      shop_id: string | null;
      brand_name: string;
    }>(
      `SELECT r.id, r.product_id, p.shop_id, p.brand_name
       FROM product_reviews r
       INNER JOIN products p ON p.id = r.product_id
       WHERE r.id = $1
       LIMIT 1`,
      [reviewId]
    );
    const reviewRow = reviewRows[0];
    if (!reviewRow) return null;

    if (actor && actor.role !== 'ADMIN') {
      const shopRows = await query<{ id: string; shop_name: string }>(
        'SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1',
        [actor.sub]
      );
      const shop = shopRows[0];
      const ownsProduct =
        Boolean(shop) &&
        (String(reviewRow.shop_id || '') === String(shop.id) ||
          String(reviewRow.brand_name || '').toLowerCase() === String(shop.shop_name || '').toLowerCase());

      if (!ownsProduct) {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Bạn không có quyền phản hồi đánh giá thuộc sản phẩm của cửa hàng khác.'
        );
      }
    }

    const rows = await query(
      `UPDATE product_reviews SET shop_reply = $2 WHERE id = $1 RETURNING *`,
      [reviewId, shopReply]
    );
    return rows[0] || null;
  },
};
