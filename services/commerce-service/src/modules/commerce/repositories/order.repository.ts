import { pool, query } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { paypalService } from '../paypal.service.js';
import { AppError } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';
import {
  calculateCouponDiscount,
  computeSubOrderShippingFee,
  convertVndToUsd,
} from '../payout.helpers.js';
import {
  assertVoucherApprovedAndActive,
  resolveVoucherTargetGroupIndex,
} from '../voucher.helpers.js';
import {
  assertAdminCanCompleteRefund,
  assertBuyerCanConfirmDelivery,
  assertBuyerCanRequestReturn,
  assertEscrowOrderTransition,
  assertShopCanReviewReturn,
} from '../orderLifecycle.helpers.js';
import {
  MembershipTierId,
  OFFER_COST_MAP,
  assertValidCheckoutItems,
  expireStaleUnpaidPayPalOrders,
  matchVariantIndex,
  parseStrictPositiveQuantity,
} from './commerce.shared.js';
import {
  type PricingLineInput,
  type VoucherPricingRule,
  priceCheckoutCart,
} from '../combo.helpers.js';
import { loadActiveCombosForShops } from './combo.repository.js';
import { membershipRepository } from './membership.repository.js';
import { authInternalClient } from '../../../services/internalClients.js';

export async function hydrateOrderItemsImages(orders: any[]): Promise<any[]> {
  if (!Array.isArray(orders) || orders.length === 0) return orders;
  const missingProductIds = new Set<string>();
  for (const ord of orders) {
    const items = Array.isArray(ord?.items) ? ord.items : [];
    for (const it of items) {
      const pid = it?.product?.id || it?.product_id;
      if (pid && !it?.product?.image_url) {
        missingProductIds.add(String(pid));
      }
    }
  }
  if (missingProductIds.size === 0) return orders;

  const prodRows = await query<{ id: string; image_url: string }>(
    'SELECT id, image_url FROM products WHERE id = ANY($1::varchar[])',
    [Array.from(missingProductIds)]
  );
  const imageMap = new Map<string, string>();
  for (const row of prodRows) {
    if (row.image_url) imageMap.set(String(row.id), row.image_url);
  }
  if (imageMap.size === 0) return orders;

  return orders.map((ord) => {
    if (!Array.isArray(ord?.items)) return ord;
    let changed = false;
    const nextItems = ord.items.map((it: any) => {
      const pid = it?.product?.id || it?.product_id;
      if (pid && !it?.product?.image_url) {
        const hydrated = imageMap.get(String(pid));
        if (hydrated) {
          changed = true;
          return {
            ...it,
            product: {
              ...(it.product || {}),
              image_url: hydrated,
            },
          };
        }
      }
      return it;
    });
    return changed ? { ...ord, items: nextItems } : ord;
  });
}

export const orderRepository = {
  async listOrdersForActor(actor: { sub: string; role: string }) {
    await ensureCommerceTablesAndSeed();
    const orderCols = `id, customer_id, customer_name, recipient, items,
                subtotal, shipping_fee, discount_amount, total_amount,
                coupon_code, applied_combo_id, COALESCE(combo_discount_amount, 0) AS combo_discount_amount,
                COALESCE(discount_source, 'NONE') AS discount_source,
                payment_method, payment_status, status, store_name, shop_id,
                measurement_snapshot,
                payment_group_id, paypal_order_id, paypal_capture_id, paypal_refund_id,
                exchange_rate_vnd, paid_amount_usd::float, paypal_fee_usd::float,
                platform_fee_rate::float, completed_at, payout_status,
                shipping_carrier, tracking_code, shipped_at, buyer_confirmed_at,
                COALESCE(return_status, 'NONE') AS return_status,
                return_reason, return_requested_at, return_resolved_at,
                estimated_delivery, created_at, updated_at`;

    let rows: any[];
    if (actor.role === 'ADMIN') {
      rows = await query(
        `SELECT ${orderCols}
         FROM orders
         ORDER BY created_at DESC`
      );
      return hydrateOrderItemsImages(rows);
    }

    if (actor.role === 'SHOP_OWNER') {
      const shopRows = await query<{ id: string; shop_name: string }>(
        'SELECT id, shop_name FROM shops WHERE owner_id = $1 LIMIT 1',
        [actor.sub]
      );
      const shop = shopRows[0];
      if (!shop) {
        rows = await query(
          `SELECT ${orderCols}
           FROM orders
           WHERE customer_id = $1
           ORDER BY created_at DESC`,
          [actor.sub]
        );
        return hydrateOrderItemsImages(rows);
      }

      rows = await query(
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
      return hydrateOrderItemsImages(rows);
    }

    rows = await query(
      `SELECT ${orderCols}
       FROM orders
       WHERE customer_id = $1
       ORDER BY created_at DESC`,
      [actor.sub]
    );
    return hydrateOrderItemsImages(rows);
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
      const qty = parseStrictPositiveQuantity(item?.quantity, item?.product?.name || productId);
      if (!productId) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm trong đơn hàng.');
      }

      const prodRes = await client.query(
        `SELECT id, name, image_url, price, sale_price, variants, is_hidden, shop_id, brand_name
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
          `SELECT id, owner_id, shop_name, status, COALESCE(operational_mode, 'ACTIVE') AS operational_mode, vacation_note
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
        if (ownerShop.owner_id && String(ownerShop.owner_id) === String(order.customer_id)) {
          throw new AppError(
            403,
            ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
            'Chủ gian hàng không thể tự đặt mua sản phẩm của chính gian hàng mình.'
          );
        }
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
          image_url: dbProd.image_url || item?.product?.image_url || '',
          brand_name: dbProd.brand_name,
          shop_id: dbProd.shop_id ?? item?.product?.shop_id ?? resolvedShopId ?? null,
          price: Number(dbProd.price),
          sale_price: dbProd.sale_price != null ? Number(dbProd.sale_price) : undefined,
        },
      });
    }

    const wallet = order.preloaded_wallet ?? (await membershipRepository.getMembershipWallet(order.customer_id));
    const cleanCoupon = order.coupon_code ? order.coupon_code.trim().toUpperCase() : '';
    let computedDiscount = 0;

    if (cleanCoupon) {
      const voucherRes = await client.query(
        `SELECT code, discount_type, discount_value, is_active,
                starts_at, expires_at,
                COALESCE(min_order_amount, 0) AS min_order_amount,
                max_discount_amount, usage_limit, COALESCE(used_count, 0) AS used_count,
                shop_id, shop_name, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM vouchers
         WHERE UPPER(code) = UPPER($1)
         LIMIT 1
         FOR UPDATE`,
        [cleanCoupon]
      );
      const voucher = voucherRes.rows[0];
      assertVoucherApprovedAndActive(voucher, cleanCoupon);
      if (voucher.shop_id) {
        const matchesShop =
          (resolvedShopId && String(resolvedShopId) === String(voucher.shop_id)) ||
          (voucher.shop_name &&
            String(resolvedStoreName || '').trim().toLowerCase() ===
              String(voucher.shop_name).trim().toLowerCase());
        if (!matchesShop) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Mã ${cleanCoupon} chỉ áp dụng cho sản phẩm của gian hàng "${voucher.shop_name || 'phát hành'}".`
          );
        }
      }
      const nowMs = Date.now();
      if (voucher.starts_at && new Date(voucher.starts_at).getTime() > nowMs) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" chưa đến thời gian áp dụng.`);
      }
      if (voucher.expires_at && new Date(voucher.expires_at).getTime() < nowMs) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" đã hết hạn sử dụng.`);
      }
      if (voucher.usage_limit !== null && Number(voucher.used_count || 0) >= Number(voucher.usage_limit)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" đã hết lượt sử dụng.`);
      }
      if (OFFER_COST_MAP[cleanCoupon] && !wallet.unlockedCodes.includes(cleanCoupon)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã ${cleanCoupon} cần đổi bằng FitPoints trong mục Hội Viên trước khi sử dụng.`);
      }
      if (cleanCoupon === 'FITSILVER5' && wallet.tierId === 'member') {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã FITSILVER5 chỉ áp dụng từ hạng Hội Viên Bạc trở lên.');
      }
      const thresholdSubtotal = voucher.shop_id ? computedSubtotal : (order.group_subtotal ?? computedSubtotal);
      const effectiveMinOrder = Math.max(
        Number(voucher.min_order_amount || 0),
        cleanCoupon === 'FITVISION50' ? 600_000 : 0
      );
      if (effectiveMinOrder > 0 && thresholdSubtotal < effectiveMinOrder) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          `Mã ${cleanCoupon} yêu cầu đơn hàng tối thiểu ${effectiveMinOrder.toLocaleString('vi-VN')}₫.`
        );
      }
      computedDiscount = calculateCouponDiscount(
        computedSubtotal,
        voucher.discount_type,
        Number(voucher.discount_value || 0),
        voucher.max_discount_amount
      );
      await client.query(
        `UPDATE vouchers SET used_count = COALESCE(used_count, 0) + 1, updated_at = NOW() WHERE code = $1`,
        [voucher.code]
      );
    }

    const settingsRes = await client
      .query(
        `SELECT COALESCE(standard_shipping_fee_vnd, 30000) AS standard_shipping_fee_vnd,
                COALESCE(freeship_threshold_vnd, 1000000) AS freeship_threshold_vnd
         FROM platform_settings WHERE id = 'default' LIMIT 1`
      )
      .catch(() => ({ rows: [] as any[] }));
    const shipPolicy = settingsRes.rows[0];

    const computedShippingFee = computeSubOrderShippingFee(
      computedSubtotal,
      wallet.tierId,
      cleanCoupon,
      Boolean(cleanCoupon),
      shipPolicy
        ? {
            standardShippingFeeVnd: Number(shipPolicy.standard_shipping_fee_vnd),
            freeshipThresholdVnd: Number(shipPolicy.freeship_threshold_vnd),
          }
        : undefined
    );
    const computedTotal = Math.max(0, computedSubtotal - computedDiscount + computedShippingFee);

    const rateVnd = order.exchange_rate_vnd || env.PAYPAL_VND_RATE;
    const feeRate = order.platform_fee_rate ?? env.PAYPAL_PLATFORM_FEE_RATE;
    const rows = await client.query(
      `INSERT INTO orders (
         id, customer_id, customer_name, recipient, items,
         subtotal, shipping_fee, discount_amount, total_amount,
         payment_method, payment_status, status, store_name, shop_id,
         measurement_snapshot, payment_group_id, paypal_order_id,
         exchange_rate_vnd, platform_fee_rate, payout_status, estimated_delivery
       ) VALUES (
         $1,$2,$3,$4::jsonb,$5::jsonb,
         $6,$7,$8,$9,
         'paypal','unpaid','pending',$10,$11,
         $12::jsonb,$13,$14,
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
      const created = await orderRepository.insertValidatedSubOrder(client, order);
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
    expectedPricing?: {
      totalAmountVnd?: number;
      comboDiscountVnd?: number;
      appliedComboIds?: string[];
    };
  }) {
    await ensureCommerceTablesAndSeed();
    assertValidCheckoutItems(input.items);

    await expireStaleUnpaidPayPalOrders();

    // Collect unique product IDs across the ENTIRE cart, sorted ascending for deadlock-free locking
    const requestedProductIds = Array.from(
      new Set(
        input.items
          .map((item) => item?.product_id || item?.product?.id)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    ).sort();

    if (requestedProductIds.length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm trong đơn hàng.');
    }

    const paymentGroupId = `FV3DPAY-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    const estDelivery =
      input.estimatedDelivery ||
      new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('vi-VN');
    const preloadedWallet = await membershipRepository.getMembershipWallet(input.customerId);
    const cleanCoupon = input.couponCode ? String(input.couponCode).trim().toUpperCase() : '';

    const client = await pool.connect();
    const createdSubOrders: any[] = [];
    let exchangeRateVnd = env.PAYPAL_VND_RATE;
    try {
      await client.query('BEGIN');

      // 1. Lock ALL products of the entire cart ONCE in ascending product_id order
      const lockedProdRes = await client.query<any>(
        `SELECT id, name, image_url, price, sale_price, variants, is_hidden, shop_id, brand_name
         FROM products
         WHERE id = ANY($1::varchar[])
         ORDER BY id ASC
         FOR UPDATE`,
        [requestedProductIds]
      );
      const lockedProdById = new Map<string, any>();
      const workingVariantsById = new Map<string, any[]>();
      for (const row of lockedProdRes.rows) {
        const pid = String(row.id);
        lockedProdById.set(pid, row);
        workingVariantsById.set(pid, Array.isArray(row.variants) ? row.variants.map((v: any) => ({ ...v })) : []);
      }

      // 2. Validate every cart line, shop status, variant match, and cumulative stock deduction
      const shopCache = new Map<string, any>();
      const resolvedShopIds = new Set<string>();
      const dirtyProductIds = new Set<string>();
      const pricingLines: PricingLineInput[] = [];
      const lineContextByKey = new Map<string, { rawItem: any; dbProd: any; matchedVariant: any; resolvedShopId: string | null }>();

      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i];
        const productId = String(item?.product_id || item?.product?.id || '').trim();
        const qty = parseStrictPositiveQuantity(item?.quantity, item?.product?.name || productId);
        if (!productId) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã sản phẩm trong đơn hàng.');
        }

        const dbProd = lockedProdById.get(productId);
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

        const shopLookupKey = dbProd.shop_id
          ? `id:${dbProd.shop_id}`
          : `brand:${String(dbProd.brand_name || '').trim().toLowerCase()}`;
        let ownerShop = shopCache.get(shopLookupKey);
        if (ownerShop === undefined) {
          const shopCheck = await client.query(
            `SELECT id, owner_id, shop_name, status, COALESCE(operational_mode, 'ACTIVE') AS operational_mode, vacation_note
             FROM shops
             WHERE id = $1 OR LOWER(shop_name) = LOWER($2)
             LIMIT 1`,
            [dbProd.shop_id, dbProd.brand_name]
          );
          ownerShop = shopCheck.rows[0] ?? null;
          shopCache.set(shopLookupKey, ownerShop);
        }

        const resolvedShopId = dbProd.shop_id ? String(dbProd.shop_id) : ownerShop?.id ? String(ownerShop.id) : null;
        if (ownerShop) {
          if (ownerShop.owner_id && String(ownerShop.owner_id) === String(input.customerId)) {
            throw new AppError(
              403,
              ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
              'Chủ gian hàng không thể tự đặt mua sản phẩm của chính gian hàng mình.'
            );
          }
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
        if (resolvedShopId) resolvedShopIds.add(resolvedShopId);

        const variants = workingVariantsById.get(productId) || [];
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
          dirtyProductIds.add(productId);
        }

        const authoritativePrice = Number(
          dbProd.sale_price != null && Number(dbProd.sale_price) > 0 ? dbProd.sale_price : dbProd.price
        );
        const lineKey = `line-${i}`;
        pricingLines.push({
          lineKey,
          productId,
          shopId: resolvedShopId,
          storeName: String(dbProd.brand_name || ownerShop?.shop_name || 'FitVision Store'),
          variantId: matchedVariant?.id ? String(matchedVariant.id) : null,
          sizeLabel: matchedVariant?.size_label ? String(matchedVariant.size_label) : item?.size_label || null,
          unitPriceVnd: authoritativePrice,
          quantity: qty,
        });
        lineContextByKey.set(lineKey, { rawItem: item, dbProd, matchedVariant, resolvedShopId });
      }

      // 3. Load platform shipping & PayPal settings inside transaction
      const settingsRes = await client
        .query(
          `SELECT COALESCE(standard_shipping_fee_vnd, 30000) AS standard_shipping_fee_vnd,
                  COALESCE(freeship_threshold_vnd, 1000000) AS freeship_threshold_vnd,
                  COALESCE(paypal_vnd_rate, $1) AS paypal_vnd_rate,
                  COALESCE(paypal_platform_fee_rate, $2)::float AS paypal_platform_fee_rate
           FROM platform_settings WHERE id = 'default' LIMIT 1`,
          [env.PAYPAL_VND_RATE, env.PAYPAL_PLATFORM_FEE_RATE]
        )
        .catch(() => ({ rows: [] as any[] }));
      const policyRow = settingsRes.rows[0];
      exchangeRateVnd = Number(policyRow?.paypal_vnd_rate || env.PAYPAL_VND_RATE);
      const platformFeeRate =
        policyRow?.paypal_platform_fee_rate !== undefined
          ? Number(policyRow.paypal_platform_fee_rate)
          : env.PAYPAL_PLATFORM_FEE_RATE;

      // 4. Lock active shop combos for all shops in the cart inside the SAME transaction
      const lockedCombos = await loadActiveCombosForShops(client, Array.from(resolvedShopIds), true);

      // 5. Lock & validate voucher inside the SAME transaction (if supplied)
      let lockedVoucherRow: any = null;
      let voucherRule: VoucherPricingRule | null = null;
      if (cleanCoupon) {
        const voucherRes = await client.query(
          `SELECT code, discount_type, discount_value, is_active,
                  starts_at, expires_at,
                  COALESCE(min_order_amount, 0) AS min_order_amount,
                  max_discount_amount, usage_limit, COALESCE(used_count, 0) AS used_count,
                  shop_id, shop_name, COALESCE(approval_status, 'APPROVED') AS approval_status
           FROM vouchers
           WHERE UPPER(code) = UPPER($1)
           LIMIT 1
           FOR UPDATE`,
          [cleanCoupon]
        );
        lockedVoucherRow = voucherRes.rows[0];
        assertVoucherApprovedAndActive(lockedVoucherRow, cleanCoupon);

        const nowMs = Date.now();
        if (lockedVoucherRow.starts_at && new Date(lockedVoucherRow.starts_at).getTime() > nowMs) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" chưa đến thời gian áp dụng.`);
        }
        if (lockedVoucherRow.expires_at && new Date(lockedVoucherRow.expires_at).getTime() < nowMs) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" đã hết hạn sử dụng.`);
        }
        if (
          lockedVoucherRow.usage_limit !== null &&
          Number(lockedVoucherRow.used_count || 0) >= Number(lockedVoucherRow.usage_limit)
        ) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, `Mã giảm giá "${cleanCoupon}" đã hết lượt sử dụng.`);
        }
        if (OFFER_COST_MAP[cleanCoupon] && !preloadedWallet.unlockedCodes.includes(cleanCoupon)) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Mã ${cleanCoupon} cần đổi bằng FitPoints trong mục Hội Viên trước khi sử dụng.`
          );
        }
        if (cleanCoupon === 'FITSILVER5' && preloadedWallet.tierId === 'member') {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã FITSILVER5 chỉ áp dụng từ hạng Hội Viên Bạc trở lên.');
        }

        // Verify shop-scoped voucher matches at least one shop in the cart
        if (lockedVoucherRow.shop_id) {
          const hasMatchingShop = pricingLines.some(
            (l) =>
              (l.shopId && String(l.shopId) === String(lockedVoucherRow.shop_id)) ||
              (lockedVoucherRow.shop_name &&
                l.storeName.trim().toLowerCase() === String(lockedVoucherRow.shop_name).trim().toLowerCase())
          );
          if (!hasMatchingShop) {
            throw new AppError(
              400,
              ErrorCode.VALIDATION_FAILED,
              `Mã ${cleanCoupon} chỉ áp dụng cho sản phẩm của gian hàng "${lockedVoucherRow.shop_name || 'phát hành'}".`
            );
          }
        }

        const effectiveMinOrder = Math.max(
          Number(lockedVoucherRow.min_order_amount || 0),
          cleanCoupon === 'FITVISION50' ? 600_000 : 0
        );
        const eligibleSubtotalForMinCheck = lockedVoucherRow.shop_id
          ? pricingLines
              .filter(
                (l) =>
                  (l.shopId && String(l.shopId) === String(lockedVoucherRow.shop_id)) ||
                  (lockedVoucherRow.shop_name &&
                    l.storeName.trim().toLowerCase() === String(lockedVoucherRow.shop_name).trim().toLowerCase())
              )
              .reduce((s, l) => s + l.unitPriceVnd * l.quantity, 0)
          : pricingLines.reduce((s, l) => s + l.unitPriceVnd * l.quantity, 0);

        if (effectiveMinOrder > 0 && eligibleSubtotalForMinCheck < effectiveMinOrder) {
          throw new AppError(
            400,
            ErrorCode.VALIDATION_FAILED,
            `Mã ${cleanCoupon} yêu cầu đơn hàng tối thiểu ${effectiveMinOrder.toLocaleString('vi-VN')}₫.`
          );
        }

        voucherRule = {
          code: String(lockedVoucherRow.code),
          discountType: String(lockedVoucherRow.discount_type),
          discountValue: Number(lockedVoucherRow.discount_value || 0),
          maxDiscountAmount:
            lockedVoucherRow.max_discount_amount != null ? Number(lockedVoucherRow.max_discount_amount) : null,
          minOrderAmount: effectiveMinOrder,
          shopId: lockedVoucherRow.shop_id ? String(lockedVoucherRow.shop_id) : null,
          shopName: lockedVoucherRow.shop_name ? String(lockedVoucherRow.shop_name) : null,
        };
      }

      // 6. Run the shared pure pricing engine (exact parity with previewCheckoutPricing)
      const pricing = priceCheckoutCart({
        lines: pricingLines,
        combos: lockedCombos,
        voucher: voucherRule,
        tierId: preloadedWallet.tierId,
        shippingPolicy: policyRow
          ? {
              standardShippingFeeVnd: Number(policyRow.standard_shipping_fee_vnd),
              freeshipThresholdVnd: Number(policyRow.freeship_threshold_vnd),
            }
          : undefined,
        exchangeRateVnd,
        platformFeeRate,
      });

      // 7. Compare against client's expectedPricing (only for stale combo/price guard -> 409 + fresh pricing)
      if (input.expectedPricing) {
        const exp = input.expectedPricing;
        const actualComboIds = pricing.subOrders
          .map((s) => s.appliedComboId)
          .filter((id): id is string => Boolean(id))
          .sort();
        const expectedComboIds = Array.isArray(exp.appliedComboIds)
          ? [...exp.appliedComboIds].filter(Boolean).sort()
          : null;

        const totalChanged =
          exp.totalAmountVnd !== undefined &&
          Math.round(Number(exp.totalAmountVnd)) !== pricing.totalAmountVnd;
        const comboDiscountChanged =
          exp.comboDiscountVnd !== undefined &&
          Math.round(Number(exp.comboDiscountVnd)) !== pricing.comboDiscountVnd;
        const comboIdsChanged =
          expectedComboIds !== null &&
          (expectedComboIds.length !== actualComboIds.length ||
            expectedComboIds.some((id, idx) => id !== actualComboIds[idx]));

        if (totalChanged || comboDiscountChanged || comboIdsChanged) {
          const conflictErr = new AppError(
            409,
            ErrorCode.VALIDATION_FAILED,
            'Giá hoặc ưu đãi combo vừa thay đổi. Vui lòng xác nhận lại giá mới trước khi thanh toán.',
            [
              { field: 'reason', issue: 'COMBO_OR_PRICE_CHANGED' },
              { field: 'totalAmountVnd', issue: String(pricing.totalAmountVnd) },
              { field: 'comboDiscountVnd', issue: String(pricing.comboDiscountVnd) },
            ]
          );
          (conflictErr as any).pricing = pricing;
          (conflictErr as any).reason = 'COMBO_OR_PRICE_CHANGED';
          throw conflictErr;
        }
      }

      // 8. Persist stock deductions in ascending product_id order
      for (const pid of requestedProductIds) {
        if (!dirtyProductIds.has(pid)) continue;
        await client.query(`UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
          pid,
          JSON.stringify(workingVariantsById.get(pid)),
        ]);
      }

      // 9. Increment voucher used_count ONLY if voucher actually won on a sub-order
      if (pricing.voucherUsed && lockedVoucherRow) {
        await client.query(
          `UPDATE vouchers SET used_count = COALESCE(used_count, 0) + 1, updated_at = NOW() WHERE code = $1`,
          [lockedVoucherRow.code]
        );
      }

      // 10. Insert all sub-orders atomically inside the SAME transaction
      for (let i = 0; i < pricing.subOrders.length; i++) {
        const sub = pricing.subOrders[i];
        const subOrderId = `FV3D-${Date.now().toString().slice(-5)}${i}${Math.floor(10 + Math.random() * 89)}`;

        const normalizedItems = sub.lines.map((line) => {
          const ctx = lineContextByKey.get(line.lineKey)!;
          return {
            ...ctx.rawItem,
            quantity: line.quantity,
            unit_price_vnd: line.unitPriceVnd,
            bundle_quantity: line.bundleQuantity,
            combo_id: line.comboId,
            combo_discount_vnd: line.comboDiscountVnd,
            line_net_vnd: line.lineNetVnd,
            variant: ctx.matchedVariant,
            product: {
              ...(ctx.rawItem?.product || {}),
              id: ctx.dbProd.id,
              name: ctx.dbProd.name,
              image_url: ctx.dbProd.image_url || ctx.rawItem?.product?.image_url || '',
              brand_name: ctx.dbProd.brand_name,
              shop_id: ctx.resolvedShopId,
              price: Number(ctx.dbProd.price),
              sale_price: ctx.dbProd.sale_price != null ? Number(ctx.dbProd.sale_price) : undefined,
            },
          };
        });

        const insRes = await client.query(
          `INSERT INTO orders (
             id, customer_id, customer_name, recipient, items,
             subtotal, shipping_fee, discount_amount, total_amount,
             coupon_code, applied_combo_id, combo_discount_amount, discount_source,
             payment_method, payment_status, status, store_name, shop_id,
             measurement_snapshot, payment_group_id, paypal_order_id,
             exchange_rate_vnd, paid_amount_usd, platform_fee_rate, payout_status, estimated_delivery
           ) VALUES (
             $1,$2,$3,$4::jsonb,$5::jsonb,
             $6,$7,$8,$9,
             $10,$11,$12,$13,
             'paypal','unpaid','pending',$14,$15,
             $16::jsonb,$17,$18,
             $19,$20,$21,'PENDING_DELIVERY',$22
           )
           RETURNING *`,
          [
            subOrderId,
            input.customerId,
            input.customerName,
            JSON.stringify(input.recipient),
            JSON.stringify(normalizedItems),
            sub.subtotalVnd,
            sub.shippingFeeVnd,
            sub.discountAmount,
            sub.totalAmountVnd,
            sub.appliedCouponCode,
            sub.appliedComboId,
            sub.comboDiscountAmount,
            sub.discountSource,
            sub.storeName,
            sub.shopId,
            input.measurementSnapshot ? JSON.stringify(input.measurementSnapshot) : null,
            paymentGroupId,
            null,
            sub.exchangeRateVnd,
            sub.totalAmountUsd,
            sub.platformFeeRate,
            estDelivery,
          ]
        );
        createdSubOrders.push(insRes.rows[0]);
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const totalVnd = createdSubOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    // Exact PayPal USD parity: sum of paid_amount_usd across all sub-orders
    const totalUsd =
      Math.round(createdSubOrders.reduce((s, o) => s + Number(o.paid_amount_usd || 0), 0) * 100) / 100;
    const storeNamesSummary = createdSubOrders.map((o) => o.store_name).join(', ');

    let paypalOrder: { id: string; status: string; approveUrl: string | null };
    try {
      paypalOrder = await paypalService.createOrder({
        referenceId: paymentGroupId,
        totalUsd,
        description: `FitVision3D (${createdSubOrders.length} don): ${storeNamesSummary}`,
      });
    } catch (ppErr) {
      for (const o of createdSubOrders) {
        await orderRepository.updateOrderStatus(o.id, 'cancelled', {
          sub: input.customerId,
          role: 'USER',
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

  async updateOrderStatus(
    orderId: string,
    nextStatus: string,
    actor: { sub: string; role: string },
    proof?: { shippingCarrier?: string; trackingCode?: string }
  ) {
    await ensureCommerceTablesAndSeed();

    // Phase 1: Validate permissions, state transitions, and reserve 'refund_pending' BEFORE external PayPal Refund HTTP call
    let pendingRefundMeta: { captureId: string; amountUsd: number } | null = null;
    const preClient = await pool.connect();
    try {
      await preClient.query('BEGIN');
      const orderRes = await preClient.query(
        `SELECT * FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId]
      );
      const existing = orderRes.rows[0];
      if (!existing) {
        await preClient.query('ROLLBACK');
        return null;
      }

      if (actor.role === 'USER') {
        if (existing.customer_id !== actor.sub) {
          throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền thao tác đơn hàng này.');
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

      assertEscrowOrderTransition({
        role: actor.role,
        currentStatus: existing.status,
        nextStatus,
        paymentStatus: existing.payment_status,
        trackingCode: proof?.trackingCode,
        existingTrackingCode: existing.tracking_code,
        buyerConfirmedAt: existing.buyer_confirmed_at,
        returnStatus: existing.return_status,
      });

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
    let buyerCancelRefundId: string | null = null;
    if (pendingRefundMeta) {
      try {
        const refundRes = await paypalService.refundCapture({
          captureId: pendingRefundMeta.captureId,
          orderId,
          amountUsd: pendingRefundMeta.amountUsd,
          noteToPayer: `Hoàn tiền hủy đơn hàng ${orderId}`,
          idempotencyKey: `fv3d-refund-${orderId}`,
        });
        buyerCancelRefundId = refundRes?.refundId || null;
        const refundStatus = String(refundRes?.status || 'COMPLETED').toUpperCase();
        if (refundStatus === 'PENDING') {
          const pendRows = await query<any>(
            `UPDATE orders
             SET payment_status = 'refund_pending',
                 paypal_refund_id = COALESCE($2::varchar, paypal_refund_id),
                 updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [orderId, buyerCancelRefundId]
          );
          return pendRows[0] ? { ...pendRows[0], refundPending: true } : null;
        }
        if (refundStatus !== 'COMPLETED') {
          throw new AppError(
            502,
            ErrorCode.INTERNAL_SERVER_ERROR,
            `Hoàn tiền PayPal chưa thành công (trạng thái: ${refundStatus || 'UNKNOWN'}). Vui lòng thử lại.`
          );
        }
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
      const orderRes = await client.query(
        `SELECT * FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId]
      );
      const existing = orderRes.rows[0];
      if (!existing) {
        await client.query('ROLLBACK');
        return null;
      }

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
        if (existing.coupon_code) {
          await client.query(
            `UPDATE vouchers
             SET used_count = GREATEST(0, COALESCE(used_count, 0) - 1), updated_at = NOW()
             WHERE UPPER(code) = UPPER($1)`,
            [String(existing.coupon_code)]
          );
        }
      }

      const isPayPalRefundedOnCancel = Boolean(pendingRefundMeta);
      const cleanCarrier = proof?.shippingCarrier ? String(proof.shippingCarrier).trim().slice(0, 80) : null;
      const cleanTracking = proof?.trackingCode ? String(proof.trackingCode).trim().slice(0, 100) : null;
      const isBuyerConfirming = actor.role === 'USER' && nextStatus === 'completed';

      const updRes = await client.query(
        `UPDATE orders
         SET status = $2::varchar,
             payment_status = CASE WHEN $3 THEN 'refunded' ELSE payment_status END,
             paypal_refund_id = COALESCE($7::varchar, paypal_refund_id),
             payout_status = CASE
               WHEN $3 THEN 'EXCLUDED'
               WHEN $2::varchar = 'completed' AND payment_status = 'paid' AND COALESCE(payout_status, 'PENDING_DELIVERY') = 'PENDING_DELIVERY' THEN 'READY_FOR_PAYOUT'
               ELSE payout_status
             END,
             shipping_carrier = COALESCE($4::varchar, shipping_carrier),
             tracking_code = COALESCE($5::varchar, tracking_code),
             shipped_at = CASE WHEN $2::varchar = 'shipping' AND shipped_at IS NULL THEN NOW() ELSE shipped_at END,
             buyer_confirmed_at = CASE WHEN $6 AND buyer_confirmed_at IS NULL THEN NOW() ELSE buyer_confirmed_at END,
             completed_at = CASE WHEN $2::varchar = 'completed' AND completed_at IS NULL THEN NOW() ELSE completed_at END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [orderId, nextStatus, isPayPalRefundedOnCancel, cleanCarrier, cleanTracking, isBuyerConfirming, buyerCancelRefundId]
      );

      await client.query('COMMIT');
      const updated = updRes.rows[0];
      if (updated?.customer_id) {
        if (nextStatus === 'completed') {
          await membershipRepository.awardOrderEarnPointsIfNeeded(updated);
        } else if (nextStatus === 'cancelled') {
          await membershipRepository.reconcileCancelledOrderPoints(updated);
        }
        await membershipRepository.syncMembershipSpend(updated.customer_id);
      }
      return updated || null;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async buyerConfirmOrderDelivery(orderId: string, userId: string) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
    const existing = rows[0];
    if (!existing) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
    }
    if (existing.customer_id !== userId) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Bạn không có quyền xác nhận đơn hàng này. Vui lòng đăng nhập đúng tài khoản đã đặt đơn.'
      );
    }
    assertBuyerCanConfirmDelivery(existing);
    const upd = await query<any>(
      `UPDATE orders
       SET buyer_confirmed_at = COALESCE(buyer_confirmed_at, NOW()),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [orderId]
    );
    return upd[0];
  },

  async buyerRequestOrderReturn(orderId: string, userId: string, reason: string, returnItemIds?: string[]) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
    const existing = rows[0];
    if (!existing) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
    }
    if (existing.customer_id !== userId) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Bạn không có quyền gửi yêu cầu hoàn hàng cho đơn này. Vui lòng đăng nhập đúng tài khoản đã đặt đơn.'
      );
    }
    const settingsRows = await query<{ return_window_days: number }>(
      `SELECT COALESCE(return_window_days, 14) AS return_window_days
       FROM platform_settings WHERE id = 'default' LIMIT 1`
    ).catch(() => [] as Array<{ return_window_days: number }>);
    const returnWindowDays = Math.max(1, Number(settingsRows[0]?.return_window_days || 14));
    assertBuyerCanRequestReturn(existing, reason, returnWindowDays);

    // MVP Combo Return Policy: if order has an applied combo and caller requests partial items, require full combo
    if (existing.applied_combo_id && Array.isArray(returnItemIds) && returnItemIds.length > 0) {
      const orderItems = Array.isArray(existing.items) ? existing.items : [];
      const comboProductIds: string[] = Array.from(
        new Set(
          orderItems
            .filter((it: any) => Boolean(it?.combo_id))
            .map((it: any) => String(it?.product_id || it?.product?.id || ''))
            .filter((pid: string) => pid.length > 0)
        )
      );
      const requestedSet = new Set(returnItemIds.map((id) => String(id).trim()));
      const missingComboItem = comboProductIds.some((pid) => !requestedSet.has(pid));
      if (missingComboItem) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Đơn hàng áp dụng ưu đãi Combo bắt buộc phải hoàn trả trọn bộ sản phẩm trong combo.'
        );
      }
    }

    const upd = await query<any>(
      `UPDATE orders
       SET return_status = 'REQUESTED',
           return_reason = $2,
           return_requested_at = NOW(),
           return_resolved_at = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [orderId, String(reason).trim().slice(0, 600)]
    );
    return upd[0];
  },

  async shopReviewOrderReturn(orderId: string, shopOwnerId: string, decision: string) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
    const existing = rows[0];
    if (!existing) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
    }
    const shopRows = await query<{ id: string; shop_name: string }>(
      'SELECT id, shop_name FROM shops WHERE owner_id = $1::uuid LIMIT 1',
      [shopOwnerId]
    );
    const shop = shopRows[0];
    const ownsOrder =
      shop &&
      (existing.shop_id === shop.id ||
        String(existing.store_name || '').toLowerCase() === shop.shop_name.toLowerCase());
    if (!ownsOrder) {
      throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền duyệt hoàn hàng cho đơn của gian hàng khác.');
    }
    const normalized = assertShopCanReviewReturn(existing, decision);
    const nextReturnStatus = normalized === 'APPROVE' ? 'SHOP_APPROVED' : 'SHOP_REJECTED';
    const upd = await query<any>(
      `UPDATE orders
       SET return_status = $2::varchar,
           return_resolved_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [orderId, nextReturnStatus]
    );
    return upd[0];
  },

  async adminCompleteOrderRefund(orderId: string, staleThresholdMs = 5 * 60 * 1000) {
    await ensureCommerceTablesAndSeed();

    // Phase 1: Lock order, validate payout & eligibility, reserve 'refund_pending' BEFORE PayPal HTTP call
    let paypalRefundPlan: {
      captureId: string;
      amountUsd: number;
      existingRefundId: string | null;
      isMultiShopCapture: boolean;
    } | null = null;

    const preClient = await pool.connect();
    try {
      await preClient.query('BEGIN');
      const res = await preClient.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const existing = res.rows[0];
      if (!existing) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
      }
      assertAdminCanCompleteRefund(existing);

      const isPayPalOrder =
        String(existing.payment_method || 'paypal').trim().toLowerCase() === 'paypal' &&
        Boolean(String(existing.paypal_capture_id || '').trim());

      if (isPayPalOrder) {
        // Guard concurrent in-flight refund unless stale (> 5 min) or we already have a refund_id to poll
        if (existing.payment_status === 'refund_pending' && !existing.paypal_refund_id) {
          const updatedMs = existing.updated_at ? new Date(existing.updated_at).getTime() : Date.now();
          if (Date.now() - updatedMs < staleThresholdMs) {
            throw new AppError(
              409,
              ErrorCode.VALIDATION_FAILED,
              'Đơn hàng đang trong quá trình hoàn tiền PayPal (< 5 phút). Vui lòng đợi trước khi thử lại.'
            );
          }
        }

        const rate = Number(existing.exchange_rate_vnd || env.PAYPAL_VND_RATE);
        // Strictly refund ONLY this sub-order's paid_amount_usd, NEVER the full multi-shop capture
        const refundAmountUsd =
          existing.paid_amount_usd != null && Number(existing.paid_amount_usd) > 0
            ? Number(existing.paid_amount_usd)
            : convertVndToUsd(Number(existing.total_amount || 0), rate);

        const sibRes = await preClient.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM orders WHERE paypal_capture_id = $1`,
          [String(existing.paypal_capture_id)]
        );
        const isMultiShopCapture = Number(sibRes.rows[0]?.cnt || 1) > 1;

        await preClient.query(
          `UPDATE orders SET payment_status = 'refund_pending', updated_at = NOW() WHERE id = $1`,
          [orderId]
        );

        paypalRefundPlan = {
          captureId: String(existing.paypal_capture_id),
          amountUsd: refundAmountUsd,
          existingRefundId: existing.paypal_refund_id ? String(existing.paypal_refund_id) : null,
          isMultiShopCapture,
        };
      }
      await preClient.query('COMMIT');
    } catch (err) {
      await preClient.query('ROLLBACK');
      throw err;
    } finally {
      preClient.release();
    }

    // Phase 2: Execute or poll PayPal refund OUTSIDE DB lock
    let resolvedRefundId: string | null = paypalRefundPlan?.existingRefundId || null;
    if (paypalRefundPlan) {
      try {
        if (paypalRefundPlan.existingRefundId) {
          // Order already has a refund_id -> poll status instead of creating a new refund
          const details = await paypalService.getRefundDetails(paypalRefundPlan.existingRefundId);
          const st = String(details.status || '').toUpperCase();
          if (st === 'PENDING') {
            const pendRows = await query<any>('SELECT * FROM orders WHERE id = $1 LIMIT 1', [orderId]);
            return { ...pendRows[0], refundPending: true };
          }
          if (st !== 'COMPLETED') {
            const isTerminalFailed = st === 'FAILED' || st === 'CANCELLED';
            await query(
              `UPDATE orders
               SET payment_status = 'refund_failed',
                   paypal_refund_id = CASE WHEN $2 THEN NULL ELSE paypal_refund_id END,
                   updated_at = NOW()
               WHERE id = $1`,
              [orderId, isTerminalFailed]
            );
            if (isTerminalFailed) {
              console.error(
                `[AdminRefund Terminal ${st}] order=${orderId} oldRefundId=${paypalRefundPlan.existingRefundId} cleared for retry`
              );
            }
            throw new AppError(
              502,
              ErrorCode.INTERNAL_SERVER_ERROR,
              `Hoàn tiền PayPal (${paypalRefundPlan.existingRefundId}) đang ở trạng thái ${st}. Vui lòng thử hoàn tiền lại.`
            );
          }
        } else {
          // Issue partial/sub-order refund with per-order idempotency key
          const refundRes = await paypalService.refundCapture({
            captureId: paypalRefundPlan.captureId,
            orderId,
            amountUsd: paypalRefundPlan.amountUsd,
            noteToPayer: `Hoàn tiền đơn hàng ${orderId}`,
            idempotencyKey: `fv3d-subrefund-${orderId}`,
          });
          resolvedRefundId = refundRes?.refundId || null;
          const st = String(refundRes?.status || '').toUpperCase();
          if (st === 'PENDING') {
            // Save refund_id & keep refund_pending — NEVER mark refunded or restore stock/voucher yet
            const pendRows = await query<any>(
              `UPDATE orders
               SET payment_status = 'refund_pending',
                   paypal_refund_id = COALESCE($2, paypal_refund_id),
                   updated_at = NOW()
               WHERE id = $1
               RETURNING *`,
              [orderId, resolvedRefundId]
            );
            return { ...pendRows[0], refundPending: true };
          }
        }
      } catch (refundErr: any) {
        if (refundErr instanceof AppError && refundErr.statusCode !== 502) {
          throw refundErr;
        }
        const issue = String(refundErr?.issue || '').toUpperCase();
        const isCaptureExhausted =
          issue === 'CAPTURE_FULLY_REFUNDED' || issue === 'REFUND_AMOUNT_EXCEEDED';

        if (isCaptureExhausted && paypalRefundPlan.isMultiShopCapture) {
          // Multi-shop capture exhausted: NEVER assume this sub-order was refunded; require manual reconciliation
          await query(
            `UPDATE orders SET payment_status = 'refund_failed', updated_at = NOW() WHERE id = $1`,
            [orderId]
          ).catch(() => undefined);
          void authInternalClient
            .writeAuditLog({
              actionType: `PAYPAL_SUBREFUND_RECONCILE_REQUIRED:${orderId}`.slice(0, 120),
              ipAddressHash: 'admin-refund',
            })
            .catch(() => undefined);
          throw new AppError(
            409,
            ErrorCode.VALIDATION_FAILED,
            `Capture PayPal dùng chung nhiều Shop đã hoàn hết hoặc không đủ số dư cho đơn #${orderId} ($${paypalRefundPlan.amountUsd.toFixed(2)}). Vui lòng đối chiếu trực tiếp trên PayPal Dashboard.`
          );
        }

        if (issue === 'CAPTURE_FULLY_REFUNDED' && !paypalRefundPlan.isMultiShopCapture) {
          // Single-shop capture already fully refunded at PayPal -> safe to finalize DB as refunded
        } else {
          // Any other PayPal error: mark retryable 'refund_failed', NEVER mark 'refunded' or restore stock/voucher
          await query(
            `UPDATE orders SET payment_status = 'refund_failed', updated_at = NOW() WHERE id = $1`,
            [orderId]
          ).catch(() => undefined);
          console.error(`[AdminRefund PayPal FAILED] order=${orderId}:`, refundErr?.message || refundErr);
          throw new AppError(
            502,
            ErrorCode.INTERNAL_SERVER_ERROR,
            `Hoàn tiền PayPal cho đơn #${orderId} thất bại: ${refundErr?.message || 'Lỗi kết nối PayPal'}`
          );
        }
      }
    }

    // Phase 3: Finalize DB status & restore stock + voucher EXACTLY ONCE (only when existing.status !== 'cancelled')
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const existing = res.rows[0];
      if (!existing) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
      }

      if (existing.status !== 'cancelled' && Array.isArray(existing.items)) {
        for (const item of existing.items) {
          const productId = item?.product_id || item?.product?.id;
          const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
          if (!productId) continue;
          const prodRes = await client.query<{ id: string; variants: any[] }>(
            'SELECT id, variants FROM products WHERE id = $1 FOR UPDATE',
            [productId]
          );
          const dbProd = prodRes.rows[0];
          if (!dbProd || !Array.isArray(dbProd.variants)) continue;
          const variants = [...dbProd.variants];
          const { index: vIdx } = matchVariantIndex(variants, item);
          if (vIdx >= 0) {
            variants[vIdx] = { ...variants[vIdx], stock: Number(variants[vIdx].stock ?? 0) + qty };
            await client.query('UPDATE products SET variants = $2::jsonb, updated_at = NOW() WHERE id = $1', [
              dbProd.id,
              JSON.stringify(variants),
            ]);
          }
        }
        if (existing.coupon_code) {
          await client.query(
            `UPDATE vouchers
             SET used_count = GREATEST(0, COALESCE(used_count, 0) - 1), updated_at = NOW()
             WHERE UPPER(code) = UPPER($1)`,
            [String(existing.coupon_code)]
          );
        }
      }

      const upd = await client.query<any>(
        `UPDATE orders
         SET status = 'cancelled',
             payment_status = 'refunded',
             paypal_refund_id = COALESCE($2::varchar, paypal_refund_id),
             payout_status = 'EXCLUDED',
             return_status = CASE WHEN COALESCE(return_status, 'NONE') = 'SHOP_APPROVED' THEN 'REFUNDED' ELSE COALESCE(return_status, 'NONE') END,
             return_resolved_at = COALESCE(return_resolved_at, NOW()),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [orderId, resolvedRefundId]
      );
      await client.query('COMMIT');
      const updated = upd.rows[0];
      if (updated?.customer_id) {
        await membershipRepository.reconcileCancelledOrderPoints(updated);
        await membershipRepository.syncMembershipSpend(updated.customer_id);
      }
      return updated;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  async getOrderCustomerRefundBank(
    orderId: string,
    actor: { sub: string; role: string }
  ) {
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
      order.payment_status === 'refund_pending' ||
      order.payment_status === 'refund_failed';

    let refundBank: {
      bankCode: string;
      bankName: string;
      accountNumber: string;
      accountHolderName: string;
      linkedAt: string;
    } | null = null;
    if (
      (actor.role === 'ADMIN' || isRefundEligibleOrder) &&
      order.customer_id &&
      /^[0-9a-f-]{36}$/i.test(String(order.customer_id))
    ) {
      refundBank = await authInternalClient.getUserRefundBank(order.customer_id).catch(() => null);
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
};

