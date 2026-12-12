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
  expireStaleUnpaidPayPalOrders,
  matchVariantIndex,
} from './commerce.shared.js';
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
                payment_method, payment_status, status, store_name, shop_id,
                measurement_snapshot,
                payment_group_id, paypal_order_id, paypal_capture_id,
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
      const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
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
  }) {
    await ensureCommerceTablesAndSeed();
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giỏ hàng thanh toán đang trống.');
    }

    await expireStaleUnpaidPayPalOrders();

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
    const groupedMap = new Map<string, { shopId: string | null; storeName: string; items: any[] }>();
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
          shopId: resolvedShopId || null,
          storeName: resolvedBrand || 'FitVision Store',
          items: [item],
        });
      }
    }

    const groups = Array.from(groupedMap.values());
    let couponTargetGroupIdx = 0;
    if (input.couponCode && String(input.couponCode).trim()) {
      const cleanCode = String(input.couponCode).trim().toUpperCase();
      const vRows = await query<{
        code: string;
        is_active: boolean;
        shop_id: string | null;
        shop_name: string | null;
        approval_status: string;
      }>(
        `SELECT code, is_active, shop_id, shop_name, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM vouchers
         WHERE UPPER(code) = UPPER($1)
         LIMIT 1`,
        [cleanCode]
      );
      assertVoucherApprovedAndActive(vRows[0], cleanCode);
      couponTargetGroupIdx = resolveVoucherTargetGroupIndex(groups, vRows[0]);
    }
    const paymentGroupId = `FV3DPAY-${Date.now().toString().slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    const ppSettingsRows = await query<{ paypal_vnd_rate: number; paypal_platform_fee_rate: number }>(
      `SELECT COALESCE(paypal_vnd_rate, $1) AS paypal_vnd_rate,
              COALESCE(paypal_platform_fee_rate, $2)::float AS paypal_platform_fee_rate
       FROM platform_settings WHERE id = 'default' LIMIT 1`,
      [env.PAYPAL_VND_RATE, env.PAYPAL_PLATFORM_FEE_RATE]
    ).catch(() => [] as Array<{ paypal_vnd_rate: number; paypal_platform_fee_rate: number }>);
    const exchangeRateVnd = Number(ppSettingsRows[0]?.paypal_vnd_rate || env.PAYPAL_VND_RATE);
    const platformFeeRate =
      ppSettingsRows[0]?.paypal_platform_fee_rate !== undefined
        ? Number(ppSettingsRows[0].paypal_platform_fee_rate)
        : env.PAYPAL_PLATFORM_FEE_RATE;
    const estDelivery =
      input.estimatedDelivery ||
      new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('vi-VN');

    const preloadedWallet = await membershipRepository.getMembershipWallet(input.customerId);
    const shopCache = new Map<string, any>();

    const client = await pool.connect();
    const createdSubOrders: any[] = [];
    try {
      await client.query('BEGIN');
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const subOrderId = `FV3D-${Date.now().toString().slice(-5)}${i}${Math.floor(10 + Math.random() * 89)}`;
        const created = await orderRepository.insertValidatedSubOrder(client, {
          id: subOrderId,
          customer_id: input.customerId,
          customer_name: input.customerName,
          recipient: input.recipient,
          items: g.items,
          coupon_code: i === couponTargetGroupIdx ? input.couponCode : undefined,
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
    if (pendingRefundMeta) {
      try {
        await paypalService.refundCapture({
          captureId: pendingRefundMeta.captureId,
          orderId,
          amountUsd: pendingRefundMeta.amountUsd,
          noteToPayer: `Hoàn tiền hủy đơn hàng ${orderId}`,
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
        [orderId, nextStatus, isPayPalRefundedOnCancel, cleanCarrier, cleanTracking, isBuyerConfirming]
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

  async buyerRequestOrderReturn(orderId: string, userId: string, reason: string) {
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
    assertBuyerCanRequestReturn(existing, reason);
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

  async adminCompleteOrderRefund(orderId: string) {
    await ensureCommerceTablesAndSeed();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const existing = res.rows[0];
      if (!existing) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
      }
      assertAdminCanCompleteRefund(existing);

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
      }

      const upd = await client.query<any>(
        `UPDATE orders
         SET status = 'cancelled',
             payment_status = 'refunded',
             payout_status = 'EXCLUDED',
             return_status = CASE WHEN COALESCE(return_status, 'NONE') = 'SHOP_APPROVED' THEN 'REFUNDED' ELSE COALESCE(return_status, 'NONE') END,
             return_resolved_at = COALESCE(return_resolved_at, NOW()),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [orderId]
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
      order.payment_status === 'refund_pending';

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

