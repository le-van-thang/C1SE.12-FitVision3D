import { query } from '../../config/database.js';
import { authInternalClient } from '../../services/internalClients.js';

export interface NormalizedEmailItem {
  name: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPriceVnd: number;
}

export function normalizeOrderItemsForEmail(rawItems: unknown): NormalizedEmailItem[] {
  let arr: any[] = [];
  if (Array.isArray(rawItems)) {
    arr = rawItems;
  } else if (typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }

  return arr.map((it) => {
    const qty = Math.max(1, Number(it?.quantity ?? 1) || 1);
    const unitPrice = Number(
      it?.unit_price ??
        it?.unitPrice ??
        it?.sale_price ??
        it?.price ??
        it?.variant?.price ??
        0
    );
    return {
      name: String(it?.product_name || it?.name || it?.product?.name || 'Sản phẩm FitVision 3D'),
      size: it?.size_label || it?.size || it?.variant?.size_label || undefined,
      color: it?.color_name || it?.color || it?.variant?.color_name || undefined,
      quantity: qty,
      unitPriceVnd: Number.isFinite(unitPrice) ? unitPrice : 0,
    };
  });
}

function parseRecipient(rawRecipient: unknown): {
  fullName: string;
  phone: string;
  address: string;
} {
  let obj: any = {};
  if (rawRecipient && typeof rawRecipient === 'object') {
    obj = rawRecipient;
  } else if (typeof rawRecipient === 'string') {
    try {
      obj = JSON.parse(rawRecipient) || {};
    } catch {
      obj = {};
    }
  }
  const addressParts = [
    obj.address,
    obj.ward,
    obj.district,
    obj.province || obj.city,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  // Deduplicate if address already contains province/ward
  const fullAddress =
    addressParts.length > 1 && addressParts[0].includes(addressParts[addressParts.length - 1])
      ? addressParts[0]
      : addressParts.join(', ');

  return {
    fullName: String(obj.full_name || obj.fullName || obj.name || '').trim(),
    phone: String(obj.phone || '').trim(),
    address: fullAddress,
  };
}

async function resolveShopOwner(
  shopId?: string | null,
  storeName?: string | null
): Promise<{ ownerId: string; shopName: string } | null> {
  try {
    if (shopId) {
      const rows = await query<{ owner_id: string; shop_name: string }>(
        `SELECT owner_id, shop_name FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      if (rows[0]?.owner_id) {
        return { ownerId: rows[0].owner_id, shopName: rows[0].shop_name };
      }
    }
    if (storeName && String(storeName).trim()) {
      const rows = await query<{ owner_id: string; shop_name: string }>(
        `SELECT owner_id, shop_name FROM shops WHERE LOWER(shop_name) = LOWER($1) LIMIT 1`,
        [String(storeName).trim()]
      );
      if (rows[0]?.owner_id) {
        return { ownerId: rows[0].owner_id, shopName: rows[0].shop_name };
      }
    }
  } catch (err) {
    console.warn('[NotificationHelper] Failed to resolve shop owner:', err);
  }
  return null;
}

export async function notifyOrderPaid(orders: any[]): Promise<void> {
  if (!Array.isArray(orders) || orders.length === 0) return;

  for (const ord of orders) {
    if (!ord?.id) continue;
    const items = normalizeOrderItemsForEmail(ord.items);
    const recipient = parseRecipient(ord.recipient);
    const shopName = String(ord.store_name || 'Gian hàng FitVision 3D');

    // 1. Email xác nhận thanh toán thành công cho Khách hàng
    if (ord.customer_id) {
      void authInternalClient
        .sendTransactionalEmail({
          userId: String(ord.customer_id),
          recipientName: recipient.fullName || String(ord.customer_name || ''),
          eventType: 'ORDER_PAID_CUSTOMER',
          data: {
            orderId: String(ord.id),
            shopName,
            items,
            subtotalVnd: Number(ord.subtotal || 0),
            shippingFeeVnd: Number(ord.shipping_fee || 0),
            discountVnd: Number(ord.discount_amount || 0),
            totalVnd: Number(ord.total_amount || 0),
            paidAmountUsd: Number(ord.paid_amount_usd || 0),
            recipientName: recipient.fullName || String(ord.customer_name || ''),
            recipientPhone: recipient.phone,
            shippingAddress: recipient.address,
            estimatedDelivery: String(ord.estimated_delivery || ''),
          },
        })
        .catch((err) => {
          console.warn(`[NotificationHelper] ORDER_PAID_CUSTOMER failed for ${ord.id}:`, err?.message || err);
        });
    }

    // 2. Email thông báo có đơn mới đã thanh toán cho Chủ Shop
    const owner = await resolveShopOwner(ord.shop_id, ord.store_name);
    if (owner?.ownerId) {
      void authInternalClient
        .sendTransactionalEmail({
          userId: owner.ownerId,
          eventType: 'ORDER_PAID_SHOP',
          data: {
            orderId: String(ord.id),
            shopName: owner.shopName || shopName,
            customerName: recipient.fullName || String(ord.customer_name || 'Khách hàng'),
            items,
            totalVnd: Number(ord.total_amount || 0),
            paidAmountUsd: Number(ord.paid_amount_usd || 0),
          },
        })
        .catch((err) => {
          console.warn(`[NotificationHelper] ORDER_PAID_SHOP failed for ${ord.id}:`, err?.message || err);
        });
    }
  }
}

export async function notifyOrderStatusChanged(order: any): Promise<void> {
  if (!order?.id || !order?.customer_id) return;
  const status = String(order.status || '').toLowerCase();
  if (!['confirmed', 'shipping', 'completed', 'cancelled'].includes(status)) return;

  const recipient = parseRecipient(order.recipient);
  void authInternalClient
    .sendTransactionalEmail({
      userId: String(order.customer_id),
      recipientName: recipient.fullName || String(order.customer_name || ''),
      eventType: 'ORDER_STATUS_UPDATED',
      data: {
        orderId: String(order.id),
        status,
        shopName: String(order.store_name || 'Gian hàng FitVision 3D'),
        shippingCarrier: String(order.shipping_carrier || ''),
        trackingCode: String(order.tracking_code || ''),
        paymentStatus: String(order.payment_status || ''),
        totalVnd: Number(order.total_amount || 0),
      },
    })
    .catch((err) => {
      console.warn(`[NotificationHelper] ORDER_STATUS_UPDATED failed for ${order.id}:`, err?.message || err);
    });
}

export async function notifyOrderRefunded(
  order: any,
  extra?: { refundAmountVnd?: number; refundAmountUsd?: number; note?: string }
): Promise<void> {
  if (!order?.id || !order?.customer_id) return;

  const recipient = parseRecipient(order.recipient);
  const refundVnd = extra?.refundAmountVnd ?? Number(order.refund_amount_vnd ?? order.total_amount ?? 0);
  const refundUsd = extra?.refundAmountUsd ?? Number(order.refund_amount_usd ?? order.paid_amount_usd ?? 0);

  void authInternalClient
    .sendTransactionalEmail({
      userId: String(order.customer_id),
      recipientName: recipient.fullName || String(order.customer_name || ''),
      eventType: 'ORDER_REFUNDED',
      data: {
        orderId: String(order.id),
        shopName: String(order.store_name || 'Gian hàng FitVision 3D'),
        refundAmountVnd: Number(refundVnd) || 0,
        refundAmountUsd: Number(refundUsd) || 0,
        paypalRefundId: String(order.paypal_refund_id || ''),
        note: extra?.note || String(order.return_reason || ''),
      },
    })
    .catch((err) => {
      console.warn(`[NotificationHelper] ORDER_REFUNDED failed for ${order.id}:`, err?.message || err);
    });
}

export async function notifyShopReviewed(
  shop: { owner_id?: string | null; shop_name?: string | null } | null,
  decision: 'APPROVED' | 'REJECTED',
  reason?: string
): Promise<void> {
  if (!shop?.owner_id) return;

  void authInternalClient
    .sendTransactionalEmail({
      userId: String(shop.owner_id),
      eventType: 'SHOP_REVIEWED',
      data: {
        shopName: String(shop.shop_name || 'Gian hàng của bạn'),
        decision,
        reason: reason || '',
      },
    })
    .catch((err) => {
      console.warn(`[NotificationHelper] SHOP_REVIEWED failed for ${shop.owner_id}:`, err?.message || err);
    });
}

export async function notifyShopPayoutDisbursed(result: {
  batchId?: string;
  payouts?: any[];
}): Promise<void> {
  const payouts = Array.isArray(result?.payouts) ? result.payouts : [];
  for (const p of payouts) {
    if (!p?.shop_id) continue;
    const st = String(p.status || '').toUpperCase();
    if (st === 'FAILED') continue;

    const owner = await resolveShopOwner(String(p.shop_id), p.shop_name);
    if (!owner?.ownerId) continue;

    let orderCount = 0;
    if (Array.isArray(p.order_ids)) {
      orderCount = p.order_ids.length;
    } else if (typeof p.order_ids === 'string') {
      try {
        const parsed = JSON.parse(p.order_ids);
        if (Array.isArray(parsed)) orderCount = parsed.length;
      } catch {
        orderCount = 0;
      }
    }

    void authInternalClient
      .sendTransactionalEmail({
        userId: owner.ownerId,
        eventType: 'SHOP_PAYOUT_DISBURSED',
        data: {
          shopName: String(p.shop_name || owner.shopName || 'Gian hàng của bạn'),
          batchId: String(p.paypal_payout_batch_id || result.batchId || ''),
          status: st || 'SUCCESS',
          orderCount,
          receiverEmail: String(p.recipient_paypal_email || ''),
          netAmountVnd: Number(p.net_payout_vnd || 0),
          netAmountUsd: Number(p.net_payout_usd || 0),
        },
      })
      .catch((err) => {
        console.warn(`[NotificationHelper] SHOP_PAYOUT_DISBURSED failed for ${p.shop_id}:`, err?.message || err);
      });
  }
}
