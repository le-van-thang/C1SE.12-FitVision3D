import { query } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { AppError, ErrorCode } from '@fitvision3d/service-kit';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import {
  type CartPricingResult,
  type ComboDefinition,
  type PricingLineInput,
  type VoucherPricingRule,
  priceCheckoutCart,
} from '../combo.helpers.js';
import { assertVoucherApprovedAndActive } from '../voucher.helpers.js';
import {
  OFFER_COST_MAP,
  assertValidCheckoutItems,
  matchVariantIndex,
  parseStrictPositiveQuantity,
} from './commerce.shared.js';
import { membershipRepository } from './membership.repository.js';

export interface PublicComboItem {
  productId: string;
  requiredQuantity: number;
  sortOrder: number;
  name: string;
  nameEn: string | null;
  imageUrl: string;
  brandName: string;
  category: string;
  price: number;
  salePrice: number | null;
  unitPriceVnd: number;
  hasStock: boolean;
  variants: any[];
}

export interface PublicComboView {
  id: string;
  shopId: string;
  shopName: string;
  titleVi: string;
  titleEn: string;
  subtitleVi: string;
  subtitleEn: string;
  discountAmountVnd: number;
  effectiveDiscountVnd: number;
  originalTotalVnd: number;
  comboPriceVnd: number;
  isActive: boolean;
  isAvailable: boolean;
  items: PublicComboItem[];
}

/**
 * Loads active shop_combos + shop_combo_items for a given list of shop IDs.
 * Can run inside an active transaction with FOR UPDATE locking to prevent
 * mid-checkout combo edits/disabling.
 */
export async function loadActiveCombosForShops(
  executor: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
  shopIds: string[],
  forUpdate = false
): Promise<ComboDefinition[]> {
  const uniqueShopIds = Array.from(new Set(shopIds.filter(Boolean))).sort();
  if (uniqueShopIds.length === 0) return [];

  const lockClause = forUpdate ? ' FOR UPDATE' : '';
  const comboRes = await executor.query(
    `SELECT id, shop_id, title_vi, title_en, subtitle_vi, subtitle_en, discount_amount_vnd, is_active
     FROM shop_combos
     WHERE shop_id = ANY($1::uuid[])
       AND is_active = TRUE
     ORDER BY id ASC${lockClause}`,
    [uniqueShopIds]
  );

  const comboRows = comboRes.rows || [];
  if (comboRows.length === 0) return [];

  const comboIds = comboRows.map((c: any) => String(c.id));
  const itemsRes = await executor.query(
    `SELECT combo_id, product_id, required_quantity, sort_order
     FROM shop_combo_items
     WHERE combo_id = ANY($1::varchar[])
     ORDER BY combo_id ASC, sort_order ASC, product_id ASC`,
    [comboIds]
  );

  const itemsByCombo = new Map<string, Array<{ productId: string; requiredQuantity: number }>>();
  for (const row of itemsRes.rows || []) {
    const cid = String(row.combo_id);
    const list = itemsByCombo.get(cid) || [];
    list.push({
      productId: String(row.product_id),
      requiredQuantity: Math.max(1, Number(row.required_quantity || 1)),
    });
    itemsByCombo.set(cid, list);
  }

  return comboRows
    .map((c: any): ComboDefinition => ({
      id: String(c.id),
      shopId: String(c.shop_id),
      titleVi: String(c.title_vi || ''),
      titleEn: String(c.title_en || ''),
      subtitleVi: String(c.subtitle_vi || ''),
      subtitleEn: String(c.subtitle_en || ''),
      discountAmountVnd: Math.max(0, Math.round(Number(c.discount_amount_vnd || 0))),
      isActive: Boolean(c.is_active),
      items: itemsByCombo.get(String(c.id)) || [],
    }))
    .filter((c) => c.items.length > 0);
}

export const comboRepository = {
  async listPublicCombos(): Promise<PublicComboView[]> {
    await ensureCommerceTablesAndSeed();

    const comboRows = await query<any>(
      `SELECT c.id, c.shop_id, s.shop_name, c.title_vi, c.title_en,
              c.subtitle_vi, c.subtitle_en, c.discount_amount_vnd, c.is_active
       FROM shop_combos c
       JOIN shops s ON s.id = c.shop_id
       WHERE c.is_active = TRUE
         AND s.status = 'APPROVED'
         AND COALESCE(s.operational_mode, 'ACTIVE') = 'ACTIVE'
       ORDER BY c.id ASC`
    );

    if (comboRows.length === 0) return [];

    const comboIds = comboRows.map((c) => String(c.id));
    const itemRows = await query<any>(
      `SELECT ci.combo_id, ci.product_id, ci.required_quantity, ci.sort_order,
              p.name, p.name_en, p.image_url, p.brand_name, p.category,
              p.price, p.sale_price, p.is_hidden, p.shop_id AS product_shop_id, p.variants
       FROM shop_combo_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.combo_id = ANY($1::varchar[])
       ORDER BY ci.combo_id ASC, ci.sort_order ASC, ci.product_id ASC`,
      [comboIds]
    );

    const itemsByCombo = new Map<string, any[]>();
    for (const r of itemRows) {
      const cid = String(r.combo_id);
      const list = itemsByCombo.get(cid) || [];
      list.push(r);
      itemsByCombo.set(cid, list);
    }

    const result: PublicComboView[] = [];
    for (const c of comboRows) {
      const rawItems = itemsByCombo.get(String(c.id)) || [];
      // Hide combo if missing items, any item is hidden, or shop mismatch
      if (rawItems.length < 2) continue;
      const allValid = rawItems.every(
        (it) => !it.is_hidden && String(it.product_shop_id || '') === String(c.shop_id)
      );
      if (!allValid) continue;

      const mappedItems: PublicComboItem[] = rawItems.map((it) => {
        const reqQty = Math.max(1, Number(it.required_quantity || 1));
        const unitPriceVnd = Number(it.sale_price != null && Number(it.sale_price) > 0 ? it.sale_price : it.price);
        const variants = Array.isArray(it.variants) ? it.variants : [];
        const hasStock =
          variants.length === 0 ||
          variants.some((v: any) => Number(v?.stock ?? 0) >= reqQty);
        return {
          productId: String(it.product_id),
          requiredQuantity: reqQty,
          sortOrder: Number(it.sort_order || 0),
          name: String(it.name || ''),
          nameEn: it.name_en ? String(it.name_en) : null,
          imageUrl: String(it.image_url || ''),
          brandName: String(it.brand_name || ''),
          category: String(it.category || ''),
          price: Number(it.price || 0),
          salePrice: it.sale_price != null ? Number(it.sale_price) : null,
          unitPriceVnd,
          hasStock,
          variants,
        };
      });

      const originalTotalVnd = mappedItems.reduce(
        (sum, it) => sum + it.unitPriceVnd * it.requiredQuantity,
        0
      );
      const discountAmountVnd = Math.max(0, Math.round(Number(c.discount_amount_vnd || 0)));
      const effectiveDiscountVnd = Math.min(discountAmountVnd, originalTotalVnd);
      const comboPriceVnd = Math.max(0, originalTotalVnd - effectiveDiscountVnd);
      const isAvailable = mappedItems.every((it) => it.hasStock);

      result.push({
        id: String(c.id),
        shopId: String(c.shop_id),
        shopName: String(c.shop_name || ''),
        titleVi: String(c.title_vi || ''),
        titleEn: String(c.title_en || ''),
        subtitleVi: String(c.subtitle_vi || ''),
        subtitleEn: String(c.subtitle_en || ''),
        discountAmountVnd,
        effectiveDiscountVnd,
        originalTotalVnd,
        comboPriceVnd,
        isActive: Boolean(c.is_active),
        isAvailable,
        items: mappedItems,
      });
    }

    return result;
  },

  /**
   * Computes authoritative checkout/cart pricing using the exact same pure pricing engine
   * (`priceCheckoutCart`) used by `createPayPalCheckoutGroup`.
   */
  async previewCheckoutPricing(input: {
    customerId?: string | null;
    items: any[];
    couponCode?: string;
  }): Promise<CartPricingResult & { voucherWarning?: string | null }> {
    await ensureCommerceTablesAndSeed();
    assertValidCheckoutItems(input.items);

    const productIds = Array.from(
      new Set(
        input.items
          .map((item) => item?.product_id || item?.product?.id)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    ).sort();

    if (productIds.length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm hợp lệ.');
    }

    const prodRows = await query<any>(
      `SELECT id, name, image_url, price, sale_price, variants, is_hidden, shop_id, brand_name
       FROM products
       WHERE id = ANY($1::varchar[])
       ORDER BY id ASC`,
      [productIds]
    );
    const prodById = new Map(prodRows.map((p) => [String(p.id), p]));

    const lines: PricingLineInput[] = [];
    const shopIds = new Set<string>();
    for (let i = 0; i < input.items.length; i++) {
      const item = input.items[i];
      const pid = String(item?.product_id || item?.product?.id || '').trim();
      const dbProd = prodById.get(pid);
      if (!dbProd || dbProd.is_hidden) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Một số sản phẩm trong giỏ hàng không tồn tại hoặc đã ngừng kinh doanh. Vui lòng cập nhật lại giỏ hàng.'
        );
      }

      const qty = parseStrictPositiveQuantity(item?.quantity, dbProd.name || pid);
      const variants = Array.isArray(dbProd.variants) ? dbProd.variants : [];
      const { index: vIdx } = matchVariantIndex(variants, item);
      const matchedVariant = vIdx >= 0 ? variants[vIdx] : item?.variant || null;
      const unitPriceVnd = Number(
        dbProd.sale_price != null && Number(dbProd.sale_price) > 0 ? dbProd.sale_price : dbProd.price
      );
      if (dbProd.shop_id) shopIds.add(String(dbProd.shop_id));

      lines.push({
        lineKey: String(item?.id || item?.lineKey || `line-${i}`),
        productId: String(dbProd.id),
        shopId: dbProd.shop_id ? String(dbProd.shop_id) : null,
        storeName: String(dbProd.brand_name || 'FitVision Store'),
        variantId: matchedVariant?.id ? String(matchedVariant.id) : null,
        sizeLabel: matchedVariant?.size_label ? String(matchedVariant.size_label) : item?.size_label || null,
        unitPriceVnd,
        quantity: qty,
      });
    }

    const [combos, settingsRows, wallet] = await Promise.all([
      loadActiveCombosForShops(
        { query: async (sql, params) => ({ rows: await query(sql, params) }) },
        Array.from(shopIds),
        false
      ),
      query<any>(
        `SELECT COALESCE(standard_shipping_fee_vnd, 30000) AS standard_shipping_fee_vnd,
                COALESCE(freeship_threshold_vnd, 1000000) AS freeship_threshold_vnd,
                COALESCE(paypal_vnd_rate, $1) AS paypal_vnd_rate,
                COALESCE(paypal_platform_fee_rate, $2)::float AS paypal_platform_fee_rate
         FROM platform_settings WHERE id = 'default' LIMIT 1`,
        [env.PAYPAL_VND_RATE, env.PAYPAL_PLATFORM_FEE_RATE]
      ).catch(() => []),
      input.customerId
        ? membershipRepository.getMembershipWallet(input.customerId).catch(() => null)
        : Promise.resolve(null),
    ]);

    const settings = settingsRows[0];
    let voucherRule: VoucherPricingRule | null = null;
    let voucherWarning: string | null = null;
    const cleanCoupon = input.couponCode ? String(input.couponCode).trim().toUpperCase() : '';

    if (cleanCoupon) {
      const vRows = await query<any>(
        `SELECT code, discount_type, discount_value, is_active,
                starts_at, expires_at,
                COALESCE(min_order_amount, 0) AS min_order_amount,
                max_discount_amount, usage_limit, COALESCE(used_count, 0) AS used_count,
                shop_id, shop_name, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM vouchers
         WHERE UPPER(code) = UPPER($1)
         LIMIT 1`,
        [cleanCoupon]
      );
      const voucher = vRows[0];
      try {
        assertVoucherApprovedAndActive(voucher, cleanCoupon);
        const nowMs = Date.now();
        if (voucher.starts_at && new Date(voucher.starts_at).getTime() > nowMs) {
          throw new Error(`Mã giảm giá "${cleanCoupon}" chưa đến thời gian áp dụng.`);
        }
        if (voucher.expires_at && new Date(voucher.expires_at).getTime() < nowMs) {
          throw new Error(`Mã giảm giá "${cleanCoupon}" đã hết hạn sử dụng.`);
        }
        if (voucher.usage_limit !== null && Number(voucher.used_count || 0) >= Number(voucher.usage_limit)) {
          throw new Error(`Mã giảm giá "${cleanCoupon}" đã hết lượt sử dụng.`);
        }
        if (OFFER_COST_MAP[cleanCoupon] && wallet && !wallet.unlockedCodes.includes(cleanCoupon)) {
          throw new Error(`Mã ${cleanCoupon} cần đổi bằng FitPoints trong mục Hội Viên trước khi sử dụng.`);
        }
        if (cleanCoupon === 'FITSILVER5' && wallet && wallet.tierId === 'member') {
          throw new Error('Mã FITSILVER5 chỉ áp dụng từ hạng Hội Viên Bạc trở lên.');
        }
        const effectiveMinOrder = Math.max(
          Number(voucher.min_order_amount || 0),
          cleanCoupon === 'FITVISION50' ? 600_000 : 0
        );
        voucherRule = {
          code: String(voucher.code),
          discountType: String(voucher.discount_type),
          discountValue: Number(voucher.discount_value || 0),
          maxDiscountAmount: voucher.max_discount_amount != null ? Number(voucher.max_discount_amount) : null,
          minOrderAmount: effectiveMinOrder,
          shopId: voucher.shop_id ? String(voucher.shop_id) : null,
          shopName: voucher.shop_name ? String(voucher.shop_name) : null,
        };
      } catch (err: any) {
        voucherWarning = err?.message || `Mã ${cleanCoupon} không hợp lệ.`;
      }
    }

    const pricing = priceCheckoutCart({
      lines,
      combos,
      voucher: voucherRule,
      tierId: wallet?.tierId || 'member',
      shippingPolicy: settings
        ? {
            standardShippingFeeVnd: Number(settings.standard_shipping_fee_vnd),
            freeshipThresholdVnd: Number(settings.freeship_threshold_vnd),
          }
        : undefined,
      exchangeRateVnd: Number(settings?.paypal_vnd_rate || env.PAYPAL_VND_RATE),
      platformFeeRate:
        settings?.paypal_platform_fee_rate !== undefined
          ? Number(settings.paypal_platform_fee_rate)
          : env.PAYPAL_PLATFORM_FEE_RATE,
    });

    if (voucherRule && !pricing.voucherUsed && !voucherWarning) {
      const minOrder = Number(voucherRule.minOrderAmount || 0);
      if (voucherRule.shopId) {
        const matchingSub = pricing.subOrders.find(
          (s) =>
            (s.shopId && String(s.shopId) === String(voucherRule!.shopId)) ||
            (voucherRule!.shopName &&
              s.storeName.trim().toLowerCase() === voucherRule!.shopName.trim().toLowerCase())
        );
        if (!matchingSub) {
          voucherWarning = `Mã giảm giá "${voucherRule.code}" chỉ áp dụng cho sản phẩm của gian hàng ${
            voucherRule.shopName || 'được chỉ định'
          }.`;
        } else if (matchingSub.subtotalVnd < minOrder) {
          voucherWarning = `Đơn hàng tại ${
            voucherRule.shopName || matchingSub.storeName
          } chưa đạt mức tối thiểu ${minOrder.toLocaleString('vi-VN')}đ để dùng mã ${
            voucherRule.code
          }.`;
        } else {
          voucherWarning = `Ưu đãi Combo đang có lợi hơn mã ${voucherRule.code}, hệ thống tự giữ ưu đãi tốt nhất cho bạn.`;
        }
      } else {
        if (minOrder > 0 && pricing.subtotalVnd < minOrder) {
          voucherWarning = `Đơn hàng chưa đạt giá trị tối thiểu ${minOrder.toLocaleString('vi-VN')}đ để áp dụng mã ${voucherRule.code}.`;
        } else {
          voucherWarning = `Ưu đãi Combo đang có lợi hơn mã ${voucherRule.code}, hệ thống tự giữ ưu đãi tốt nhất cho bạn.`;
        }
      }
    }

    return {
      ...pricing,
      voucherWarning,
    };
  },
};
