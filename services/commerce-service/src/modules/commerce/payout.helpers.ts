export const DEFAULT_PAYPAL_VND_RATE = 25_400;
export const DEFAULT_PLATFORM_FEE_RATE = 0.05;
export const FREESHIP_THRESHOLD_VND = 1_000_000;
export const STANDARD_SHIPPING_FEE_VND = 30_000;

export interface OrderPayoutBreakdown {
  orderId: string;
  shopId: string | null;
  storeName: string;
  grossVnd: number;
  exchangeRateVnd: number;
  grossUsd: number;
  paypalFeeUsd: number;
  paypalFeeVnd: number;
  platformFeeRate: number;
  platformFeeVnd: number;
  netPayoutVnd: number;
  netPayoutUsd: number;
}

export function convertVndToUsd(amountVnd: number, exchangeRateVnd = DEFAULT_PAYPAL_VND_RATE): number {
  const safeRate = Number.isFinite(exchangeRateVnd) && exchangeRateVnd >= 1000 ? exchangeRateVnd : DEFAULT_PAYPAL_VND_RATE;
  const safeVnd = Number(amountVnd) || 0;
  if (safeVnd <= 0) return 0;
  return Math.max(0.01, Math.round((safeVnd / safeRate) * 100) / 100);
}

export function convertUsdToVnd(amountUsd: number, exchangeRateVnd = DEFAULT_PAYPAL_VND_RATE): number {
  const safeRate = Number.isFinite(exchangeRateVnd) && exchangeRateVnd >= 1000 ? exchangeRateVnd : DEFAULT_PAYPAL_VND_RATE;
  const safeUsd = Number(amountUsd) || 0;
  if (safeUsd <= 0) return 0;
  return Math.round(safeUsd * safeRate);
}

export function computeOrderPayoutBreakdown(
  order: any,
  defaultRateVnd = DEFAULT_PAYPAL_VND_RATE,
  defaultPlatformFeeRate = DEFAULT_PLATFORM_FEE_RATE
): OrderPayoutBreakdown {
  const grossVnd = Math.max(0, Math.round(Number(order.total_amount || 0)));
  const exchangeRateVnd =
    Number(order.exchange_rate_vnd) >= 1000 ? Number(order.exchange_rate_vnd) : defaultRateVnd;
  const platformFeeRate =
    order.platform_fee_rate !== undefined && order.platform_fee_rate !== null
      ? Number(order.platform_fee_rate)
      : defaultPlatformFeeRate;
  const grossUsd =
    order.paid_amount_usd != null && Number(order.paid_amount_usd) > 0
      ? Number(order.paid_amount_usd)
      : convertVndToUsd(grossVnd, exchangeRateVnd);
  const paypalFeeUsd = Math.max(0, Number(order.paypal_fee_usd || 0));
  const paypalFeeVnd = Math.round(paypalFeeUsd * exchangeRateVnd);
  const platformFeeVnd = Math.round(grossVnd * platformFeeRate);
  const netPayoutVnd = Math.max(0, grossVnd - paypalFeeVnd - platformFeeVnd);
  const netPayoutUsd = netPayoutVnd > 0 ? convertVndToUsd(netPayoutVnd, exchangeRateVnd) : 0;

  return {
    orderId: String(order.id),
    shopId: order.shop_id ? String(order.shop_id) : null,
    storeName: String(order.store_name || ''),
    grossVnd,
    exchangeRateVnd,
    grossUsd,
    paypalFeeUsd,
    paypalFeeVnd,
    platformFeeRate,
    platformFeeVnd,
    netPayoutVnd,
    netPayoutUsd,
  };
}

export function evaluateOrderPayoutEligibility(
  order: any,
  shop: { status?: string | null; paypal_payout_email?: string | null } | null,
  holdDays = 0,
  nowMs = Date.now()
): { eligible: boolean; reason: string | null; eligibleAt: string | null } {
  if (order.payment_status !== 'paid') {
    return { eligible: false, reason: 'Chưa xác nhận thanh toán PayPal', eligibleAt: null };
  }
  const paymentMethod = String(order.payment_method || 'paypal').trim().toLowerCase();
  const hasVerifiedCapture = paymentMethod !== 'paypal' || Boolean(String(order.paypal_capture_id || '').trim());
  if (!hasVerifiedCapture) {
    return { eligible: false, reason: 'Thiếu mã giao dịch PayPal Capture hợp lệ', eligibleAt: null };
  }
  if (order.status === 'cancelled') {
    return { eligible: false, reason: 'Đơn hàng đã bị hủy', eligibleAt: null };
  }
  if (order.status !== 'completed') {
    return { eligible: false, reason: 'Đơn hàng chưa hoàn tất giao', eligibleAt: null };
  }
  if (order.payout_status === 'PAID_OUT' || order.payout_status === 'PROCESSING' || order.payout_status === 'EXCLUDED') {
    return { eligible: false, reason: `Đơn đang ở trạng thái ${order.payout_status}`, eligibleAt: null };
  }
  if (!shop || shop.status !== 'APPROVED') {
    return { eligible: false, reason: 'Shop chưa ở trạng thái APPROVED', eligibleAt: null };
  }
  const email = String(shop.paypal_payout_email || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { eligible: false, reason: 'Shop chưa cấu hình Email PayPal nhận tiền', eligibleAt: null };
  }
  const completedRef = order.completed_at || order.updated_at || order.created_at;
  const completedMs = completedRef ? new Date(completedRef).getTime() : nowMs;
  const safeHoldDays = Math.max(0, Number(holdDays) || 0);
  const eligibleMs = completedMs + safeHoldDays * 86_400_000;
  const eligibleAt = new Date(eligibleMs).toISOString();
  if (safeHoldDays > 0 && nowMs < eligibleMs) {
    return {
      eligible: false,
      reason: `Đang trong thời gian giữ tiền đối soát (${safeHoldDays} ngày)`,
      eligibleAt,
    };
  }
  return { eligible: true, reason: null, eligibleAt };
}

export const PAYPAL_PAYOUT_FAILED_STATUSES = new Set([
  'FAILED',
  'DENIED',
  'BLOCKED',
  'RETURNED',
  'REFUNDED',
  'CANCELED',
]);

export function resolvePayPalPayoutItemOutcome(
  transactionStatus: string | null | undefined,
  batchStatus?: string | null,
  itemError?: string | null
): {
  status: 'SUCCESS' | 'FAILED' | 'PROCESSING';
  orderPayoutStatus: 'PAID_OUT' | 'READY_FOR_PAYOUT' | 'PROCESSING';
  failureReason: string | null;
} {
  const normalizedItem = String(transactionStatus || '').trim().toUpperCase();
  const normalizedBatch = String(batchStatus || '').trim().toUpperCase();
  const cleanError = itemError ? String(itemError).trim() : null;

  if (PAYPAL_PAYOUT_FAILED_STATUSES.has(normalizedItem) || (!normalizedItem && cleanError)) {
    return {
      status: 'FAILED',
      orderPayoutStatus: 'READY_FOR_PAYOUT',
      failureReason: cleanError || `PayPal item status: ${normalizedItem || 'FAILED'}`,
    };
  }
  if (normalizedItem === 'SUCCESS') {
    return {
      status: 'SUCCESS',
      orderPayoutStatus: 'PAID_OUT',
      failureReason: null,
    };
  }
  if (!normalizedItem && normalizedBatch === 'SUCCESS' && !cleanError) {
    return {
      status: 'SUCCESS',
      orderPayoutStatus: 'PAID_OUT',
      failureReason: null,
    };
  }
  return {
    status: 'PROCESSING',
    orderPayoutStatus: 'PROCESSING',
    failureReason:
      normalizedItem === 'UNCLAIMED'
        ? cleanError || 'Chờ người nhận xác nhận tài khoản PayPal (UNCLAIMED).'
        : null,
  };
}

export function computeSubOrderShippingFee(
  subtotalVnd: number,
  tierId?: string | null,
  appliedCouponCode?: string | null,
  isCouponEligibleSubOrder = true,
  policy?: { standardShippingFeeVnd?: number; freeshipThresholdVnd?: number }
): number {
  const safeSubtotal = Math.max(0, Math.round(Number(subtotalVnd) || 0));
  const cleanTier = String(tierId || '').trim().toLowerCase();
  const cleanCoupon = String(appliedCouponCode || '').trim().toUpperCase();
  const threshold =
    policy?.freeshipThresholdVnd !== undefined && Number.isFinite(Number(policy.freeshipThresholdVnd))
      ? Math.max(0, Math.round(Number(policy.freeshipThresholdVnd)))
      : FREESHIP_THRESHOLD_VND;
  const standardFee =
    policy?.standardShippingFeeVnd !== undefined && Number.isFinite(Number(policy.standardShippingFeeVnd))
      ? Math.max(0, Math.round(Number(policy.standardShippingFeeVnd)))
      : STANDARD_SHIPPING_FEE_VND;
  const isFreeShipping =
    safeSubtotal >= threshold ||
    cleanTier === 'gold' ||
    cleanTier === 'vip' ||
    (isCouponEligibleSubOrder && cleanCoupon === 'FREESHIP3D');
  return isFreeShipping ? 0 : standardFee;
}

export function calculateCouponDiscount(
  subtotalVnd: number,
  discountType: string,
  discountValue: number,
  maxDiscountAmount?: number | null
): number {
  const safeSub = Math.max(0, Math.round(Number(subtotalVnd) || 0));
  const safeVal = Math.max(0, Number(discountValue) || 0);
  let rawDiscount: number;
  if (discountType === 'percent') {
    rawDiscount = Math.min(safeSub, Math.round((safeSub * Math.min(100, safeVal)) / 100));
  } else {
    rawDiscount = Math.min(safeSub, Math.round(safeVal));
  }
  const safeMax =
    maxDiscountAmount !== undefined && maxDiscountAmount !== null && Number(maxDiscountAmount) > 0
      ? Math.round(Number(maxDiscountAmount))
      : null;
  return safeMax !== null ? Math.min(rawDiscount, safeMax) : rawDiscount;
}

export function extractPayPalErrorReason(errors: any): string | null {
  if (!errors) return null;
  if (typeof errors === 'string') return errors.trim() || null;
  if (Array.isArray(errors)) {
    const msgs = errors.map((e) => extractPayPalErrorReason(e)).filter(Boolean);
    return msgs.length > 0 ? msgs.join('; ') : null;
  }
  if (typeof errors === 'object') {
    const parts = [errors.name, errors.message, errors.debug_id ? `debug_id=${errors.debug_id}` : null]
      .filter((v) => v && String(v).trim())
      .map((v) => String(v).trim());
    if (parts.length > 0) return parts.join(' — ');
  }
  return null;
}

export function extractPayPalCaptureIdFromWebhookEvent(eventType: string, resource: any): string | null {
  const cleanType = String(eventType || '').trim().toUpperCase();
  if (cleanType === 'PAYMENT.CAPTURE.REVERSED') {
    const id = String(resource?.id || '').trim();
    return id || null;
  }
  if (cleanType === 'PAYMENT.CAPTURE.REFUNDED') {
    const relatedCaptureId = String(resource?.supplementary_data?.related_ids?.capture_id || '').trim();
    if (relatedCaptureId) return relatedCaptureId;
    const links = Array.isArray(resource?.links) ? resource.links : [];
    const upLink = links.find((l: any) => String(l?.rel || '').toLowerCase() === 'up' && typeof l?.href === 'string');
    if (upLink?.href) {
      const match = String(upLink.href).match(/\/captures\/([^/?#]+)/i);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  }
  return null;
}

export const MIN_USD_VND_RATE = 15_000;
export const MAX_USD_VND_RATE = 40_000;

export interface LiveExchangeRateResult {
  rateVnd: number;
  source: string;
  fetchedAt: string;
  isFallback: boolean;
}

/**
 * Safely parses a live USD -> VND exchange rate from an external JSON payload
 * (e.g. open.er-api.com `{ rates: { VND: 25480.5 } }`) with strict sanity bounds.
 */
export function parseLiveUsdVndRate(
  payload: any,
  fallbackRate = DEFAULT_PAYPAL_VND_RATE
): { rateVnd: number; isFallback: boolean } {
  const safeFallback =
    Number.isFinite(fallbackRate) && fallbackRate >= MIN_USD_VND_RATE && fallbackRate <= MAX_USD_VND_RATE
      ? Math.round(fallbackRate)
      : DEFAULT_PAYPAL_VND_RATE;

  const rawRate = Number(payload?.rates?.VND ?? payload?.conversion_rates?.VND);
  if (!Number.isFinite(rawRate) || rawRate < MIN_USD_VND_RATE || rawRate > MAX_USD_VND_RATE) {
    return { rateVnd: safeFallback, isFallback: true };
  }
  return { rateVnd: Math.round(rawRate), isFallback: false };
}

export async function fetchLiveUsdVndRate(
  fallbackRate = DEFAULT_PAYPAL_VND_RATE
): Promise<LiveExchangeRateResult> {
  const fetchedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`FX HTTP ${res.status}`);
    }
    const json = await res.json();
    const parsed = parseLiveUsdVndRate(json, fallbackRate);
    return {
      rateVnd: parsed.rateVnd,
      source: parsed.isFallback ? 'platform_settings_fallback' : 'open.er-api.com',
      fetchedAt,
      isFallback: parsed.isFallback,
    };
  } catch {
    const parsed = parseLiveUsdVndRate(null, fallbackRate);
    return {
      rateVnd: parsed.rateVnd,
      source: 'platform_settings_fallback',
      fetchedAt,
      isFallback: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

export type PayPalWalletStatus = 'VALID' | 'MISSING' | 'INVALID_FORMAT' | 'PLACEHOLDER_UNVERIFIED';

export interface PayPalWalletCheckResult {
  email: string;
  status: PayPalWalletStatus;
  severity: 'ok' | 'warning' | 'error';
  canDisburseSafely: boolean;
  reasonVi: string;
  reasonEn: string;
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set(['example.com', 'example.org', 'example.net', 'test.com', 'invalid']);
// PayPal Developer Sandbox auto-generated accounts follow sb-<letters><6+ digits>@business|personal.example.com
const REAL_PAYPAL_SANDBOX_EMAIL_RE = /^sb-[a-z0-9]{3,12}\d{6,}@(business|personal)\.example\.com$/i;

export function inspectPayPalWalletEmail(
  rawEmail: string | null | undefined,
  mode: 'sandbox' | 'live' = 'sandbox'
): PayPalWalletCheckResult {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) {
    return {
      email: '',
      status: 'MISSING',
      severity: 'error',
      canDisburseSafely: false,
      reasonVi: 'Chưa gắn tài khoản ví PayPal nhận tiền — không thể giải ngân.',
      reasonEn: 'No PayPal payout email linked — disbursement will fail.',
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return {
      email,
      status: 'INVALID_FORMAT',
      severity: 'error',
      canDisburseSafely: false,
      reasonVi: 'Định dạng Email ví PayPal không hợp lệ.',
      reasonEn: 'Invalid PayPal email format.',
    };
  }

  const domain = email.split('@')[1] || '';
  const isExampleSubdomain =
    PLACEHOLDER_EMAIL_DOMAINS.has(domain) ||
    domain.endsWith('.example.com') ||
    domain.endsWith('.example.org') ||
    domain.endsWith('.test');

  if (isExampleSubdomain) {
    if (mode === 'live') {
      return {
        email,
        status: 'PLACEHOLDER_UNVERIFIED',
        severity: 'error',
        canDisburseSafely: false,
        reasonVi: 'Email ví dạng Sandbox/mẫu không thể nhận tiền ở môi trường LIVE.',
        reasonEn: 'Sandbox/placeholder email cannot receive payouts in LIVE mode.',
      };
    }
    if (!REAL_PAYPAL_SANDBOX_EMAIL_RE.test(email)) {
      return {
        email,
        status: 'PLACEHOLDER_UNVERIFIED',
        severity: 'warning',
        canDisburseSafely: false,
        reasonVi:
          'Email ví dạng mẫu giả lập (không có mã ID tài khoản PayPal Sandbox thật như sb-xxxxx12345678@business.example.com) — giải ngân sẽ bị kẹt trạng thái PROCESSING / UNCLAIMED.',
        reasonEn:
          'Placeholder sandbox email (missing real PayPal Sandbox account ID like sb-xxxxx12345678@business.example.com) — payout will get stuck in PROCESSING / UNCLAIMED.',
      };
    }
  }

  return {
    email,
    status: 'VALID',
    severity: 'ok',
    canDisburseSafely: true,
    reasonVi:
      mode === 'sandbox' && isExampleSubdomain
        ? 'Đúng định dạng tài khoản PayPal Sandbox — sẵn sàng nhận giải ngân.'
        : 'Định dạng ví PayPal hợp lệ — sẵn sàng nhận giải ngân.',
    reasonEn:
      mode === 'sandbox' && isExampleSubdomain
        ? 'Valid PayPal Sandbox account format — ready for payout.'
        : 'Valid PayPal wallet email format — ready for payout.',
  };
}
