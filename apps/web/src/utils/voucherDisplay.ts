export interface VoucherLike {
  code: string;
  discountType?: 'fixed' | 'percent';
  discount_type?: 'fixed' | 'percent';
  discountValue?: number;
  discount_value?: number;
  active?: boolean;
  is_active?: boolean;
  startsAt?: string | null;
  starts_at?: string | null;
  expiresAt?: string | null;
  expires_at?: string | null;
  minOrderAmount?: number;
  min_order_amount?: number;
  maxDiscountAmount?: number | null;
  max_discount_amount?: number | null;
  usageLimit?: number | null;
  usage_limit?: number | null;
  usedCount?: number;
  used_count?: number;
  shopName?: string | null;
  shop_name?: string | null;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string | null;
  rejection_reason?: string | null;
}

export interface VoucherRuntimeMeta {
  discountType: 'fixed' | 'percent';
  discountValue: number;
  discountLabel: string;
  isActive: boolean;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  shopName: string | null;
  rejectionReason: string | null;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  isNotStarted: boolean;
  isExpired: boolean;
  isDepleted: boolean;
  isUsableNow: boolean;
  startsLabel: string | null;
  expiresLabel: string | null;
}

export function formatVoucherDateTime(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getVoucherRuntimeMeta(
  v: VoucherLike,
  locale: string = 'vi',
  nowMs: number = Date.now()
): VoucherRuntimeMeta {
  const discountType = v.discountType ?? v.discount_type ?? 'fixed';
  const discountValue = Number(v.discountValue ?? v.discount_value ?? 0);
  const isActive = Boolean(v.active ?? v.is_active ?? false);
  const approvalStatus = (v.approvalStatus ?? v.approval_status ?? 'APPROVED') as
    | 'PENDING'
    | 'APPROVED'
    | 'REJECTED';
  const startsAt = v.startsAt ?? v.starts_at ?? null;
  const expiresAt = v.expiresAt ?? v.expires_at ?? null;
  const minOrderAmount = Math.max(0, Number(v.minOrderAmount ?? v.min_order_amount ?? 0));
  const rawMax = v.maxDiscountAmount ?? v.max_discount_amount ?? null;
  const maxDiscountAmount = rawMax !== null && Number(rawMax) > 0 ? Number(rawMax) : null;
  const rawLimit = v.usageLimit ?? v.usage_limit ?? null;
  const usageLimit = rawLimit !== null && Number(rawLimit) > 0 ? Number(rawLimit) : null;
  const usedCount = Math.max(0, Number(v.usedCount ?? v.used_count ?? 0));

  const startMs = startsAt ? new Date(startsAt).getTime() : NaN;
  const expMs = expiresAt ? new Date(expiresAt).getTime() : NaN;

  const isNotStarted = Number.isFinite(startMs) && startMs > nowMs;
  const isExpired = Number.isFinite(expMs) && expMs < nowMs;
  const isDepleted = usageLimit !== null && usedCount >= usageLimit;
  const isUsableNow =
    approvalStatus === 'APPROVED' && isActive && !isNotStarted && !isExpired && !isDepleted;

  const discountLabel =
    discountType === 'percent'
      ? `-${discountValue}%`
      : `-${discountValue.toLocaleString('vi-VN')}₫`;

  return {
    discountType,
    discountValue,
    discountLabel,
    isActive,
    approvalStatus,
    shopName: v.shopName ?? v.shop_name ?? null,
    rejectionReason: v.rejectionReason ?? v.rejection_reason ?? null,
    minOrderAmount,
    maxDiscountAmount,
    usageLimit,
    usedCount,
    isNotStarted,
    isExpired,
    isDepleted,
    isUsableNow,
    startsLabel: formatVoucherDateTime(startsAt, locale),
    expiresLabel: formatVoucherDateTime(expiresAt, locale),
  };
}

export function validateVoucherFormInput(
  input: {
    code: string;
    discountType: 'fixed' | 'percent';
    discountValue: string | number;
    minOrder?: string | number;
    maxDiscount?: string | number;
    usageLimit?: string | number;
    expiresAt?: string;
  },
  locale: string = 'vi',
  nowMs: number = Date.now()
): {
  ok: true;
  cleanCode: string;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  expiresAtIso: string | null;
} | { ok: false; error: string } {
  const isEn = locale === 'en';
  const cleanCode = String(input.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  const val = Number(input.discountValue);

  if (cleanCode.length < 3 || !Number.isFinite(val) || val <= 0) {
    return {
      ok: false,
      error: isEn
        ? 'Enter a valid voucher code (>= 3 chars) and discount value > 0.'
        : 'Nhập mã voucher (>= 3 ký tự) và giá trị giảm lớn hơn 0.',
    };
  }
  if (input.discountType === 'percent' && val > 100) {
    return {
      ok: false,
      error: isEn ? 'Percent discount cannot exceed 100%.' : 'Phần trăm giảm giá không được vượt quá 100%.',
    };
  }

  let expiresAtIso: string | null = null;
  if (input.expiresAt && String(input.expiresAt).trim()) {
    const expDate = new Date(input.expiresAt);
    if (Number.isNaN(expDate.getTime()) || expDate.getTime() <= nowMs) {
      return {
        ok: false,
        error: isEn
          ? 'Expiration date & time must be in the future.'
          : 'Ngày giờ hết hạn phải nằm ở tương lai.',
      };
    }
    expiresAtIso = expDate.toISOString();
  }

  const minOrderAmount = input.minOrder ? Math.max(0, Math.round(Number(input.minOrder) || 0)) : 0;
  const maxDiscountAmount =
    input.discountType === 'percent' && input.maxDiscount && Number(input.maxDiscount) > 0
      ? Math.round(Number(input.maxDiscount))
      : null;
  const usageLimit =
    input.usageLimit && Number(input.usageLimit) > 0 ? Math.max(1, Math.round(Number(input.usageLimit))) : null;

  return {
    ok: true,
    cleanCode,
    discountValue: Math.round(val),
    minOrderAmount,
    maxDiscountAmount,
    usageLimit,
    expiresAtIso,
  };
}
