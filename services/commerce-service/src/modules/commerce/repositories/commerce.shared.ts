import { pool } from '../../../config/database.js';
import { env } from '../../../config/env.js';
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

export function computeTierFromSpend(totalSpend: number): MembershipTierId {
  if (totalSpend >= 15_000_000) return 'vip';
  if (totalSpend >= 5_000_000) return 'gold';
  if (totalSpend >= 2_000_000) return 'silver';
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

export async function expireStaleUnpaidPayPalOrders(force = false): Promise<void> {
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

