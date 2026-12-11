import { AppError, ErrorCode } from '@fitvision3d/service-kit';

export type VoucherApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ScopedVoucherRecord {
  code: string;
  is_active: boolean;
  approval_status?: string | null;
  shop_id?: string | null;
  shop_name?: string | null;
}

export interface VoucherCartItemInput {
  shop_id?: string | null;
  store_name?: string | null;
  brand_name?: string | null;
  unit_price?: number;
  price?: number;
  quantity?: number;
  line_total?: number;
  product?: {
    shop_id?: string | null;
    brand_name?: string | null;
    price?: number;
    sale_price?: number | null;
  };
}

/**
 * Ensures a voucher is APPROVED by Admin and active before checkout/validation.
 */
export function assertVoucherApprovedAndActive(voucher: ScopedVoucherRecord | null | undefined, code: string): void {
  if (!voucher) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${code}" không tồn tại hoặc đã bị tắt.`);
  }
  const approval = String(voucher.approval_status || 'APPROVED').toUpperCase();
  if (approval === 'PENDING') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${code}" đang chờ Quản trị viên duyệt.`);
  }
  if (approval === 'REJECTED') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${code}" đã bị từ chối và không thể sử dụng.`);
  }
  if (!voucher.is_active) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${code}" không tồn tại hoặc đã bị tắt.`);
  }
}

export function doesItemMatchVoucherShop(
  item: VoucherCartItemInput,
  voucherShopId: string,
  voucherShopName?: string | null
): boolean {
  const itemShopId = String(item.shop_id || item.product?.shop_id || '').trim();
  if (itemShopId && itemShopId === String(voucherShopId).trim()) {
    return true;
  }
  const cleanVoucherBrand = String(voucherShopName || '').trim().toLowerCase();
  const itemBrand = String(item.brand_name || item.store_name || item.product?.brand_name || '').trim().toLowerCase();
  return Boolean(cleanVoucherBrand && itemBrand && itemBrand === cleanVoucherBrand);
}

/**
 * Computes the eligible subtotal for a voucher.
 * - Platform-wide voucher (shop_id == null): returns full fallbackSubtotalVnd.
 * - Shop-scoped voucher (shop_id != null): computes subtotal strictly from items
 *   belonging to that shop, throwing 400 if none exist in the cart.
 */
export function computeScopedVoucherSubtotal(
  voucher: Pick<ScopedVoucherRecord, 'code' | 'shop_id' | 'shop_name'>,
  items: VoucherCartItemInput[] | undefined,
  fallbackSubtotalVnd: number
): { eligibleSubtotalVnd: number; isShopScoped: boolean } {
  const cleanShopId = voucher.shop_id ? String(voucher.shop_id).trim() : '';
  if (!cleanShopId) {
    return {
      eligibleSubtotalVnd: Math.max(0, Math.round(Number(fallbackSubtotalVnd) || 0)),
      isShopScoped: false,
    };
  }

  const label = voucher.shop_name || 'gian hàng phát hành';
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Mã ${voucher.code} chỉ áp dụng cho sản phẩm của gian hàng "${label}".`
    );
  }

  let eligible = 0;
  let matchedCount = 0;
  for (const item of items) {
    if (!doesItemMatchVoucherShop(item, cleanShopId, voucher.shop_name)) continue;
    matchedCount += 1;
    if (item.line_total !== undefined && Number.isFinite(Number(item.line_total))) {
      eligible += Math.max(0, Math.round(Number(item.line_total)));
    } else {
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const rawPrice =
        item.unit_price ??
        (item.product?.sale_price != null && Number(item.product.sale_price) > 0
          ? item.product.sale_price
          : item.product?.price) ??
        item.price ??
        0;
      eligible += Math.max(0, Math.round(Number(rawPrice) || 0)) * qty;
    }
  }

  if (matchedCount === 0 || eligible <= 0) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Mã ${voucher.code} chỉ áp dụng cho sản phẩm của gian hàng "${label}". Vui lòng chọn sản phẩm thuộc gian hàng này.`
    );
  }

  return { eligibleSubtotalVnd: eligible, isShopScoped: true };
}

/**
 * Resolves which sub-order group index in a multi-shop checkout should receive the voucher.
 */
export function resolveVoucherTargetGroupIndex(
  groups: Array<{ shopId?: string | null; storeName: string }>,
  voucher: Pick<ScopedVoucherRecord, 'code' | 'shop_id' | 'shop_name'> | null | undefined
): number {
  if (!voucher || !voucher.shop_id) {
    return 0;
  }
  const cleanShopId = String(voucher.shop_id).trim();
  const cleanShopName = String(voucher.shop_name || '').trim().toLowerCase();
  const idx = groups.findIndex(
    (g) =>
      (g.shopId && String(g.shopId).trim() === cleanShopId) ||
      (cleanShopName && String(g.storeName || '').trim().toLowerCase() === cleanShopName)
  );
  if (idx < 0) {
    const label = voucher.shop_name || 'gian hàng phát hành';
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Mã ${voucher.code} chỉ áp dụng cho sản phẩm của gian hàng "${label}".`
    );
  }
  return idx;
}
