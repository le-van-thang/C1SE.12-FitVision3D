import { pool, query } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { paypalService } from '../paypal.service.js';
import { AppError } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';
import {
  convertVndToUsd,
  extractPayPalCaptureIdFromWebhookEvent,
  extractPayPalErrorReason,
  resolvePayPalPayoutItemOutcome,
} from '../payout.helpers.js';
import { authInternalClient } from '../../../services/internalClients.js';
import { membershipRepository } from './membership.repository.js';
import { orderRepository } from './order.repository.js';

export const paypalRepository = {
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
        await membershipRepository.awardOrderEarnPointsIfNeeded(updated);
        await membershipRepository.syncMembershipSpend(updated.customer_id);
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

    const updatedOrders = await paypalRepository.finalizePayPalOrdersAsPaid(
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
        await orderRepository.updateOrderStatus(o.id, 'cancelled', actor);
        cancelledIds.push(o.id);
      }
    }
    return { cancelledIds };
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
        const orders = await paypalRepository.finalizePayPalOrdersAsPaid(String(paypalOrderId), captureId, feeUsd);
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
                void authInternalClient
                  .writeAuditLog({
                    actionType: `PAYPAL_MANUAL_PARTIAL_REFUND_REVIEW:${captureId}`.slice(0, 120),
                    ipAddressHash: 'paypal-webhook',
                  })
                  .catch(() => undefined);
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
          void authInternalClient
            .writeAuditLog({
              actionType: `PAYPAL_CAPTURE_REVERSED_AFTER_PAYOUT:${alreadyDisbursedIds.join(',')}`.slice(0, 120),
              ipAddressHash: 'paypal-webhook',
            })
            .catch(() => undefined);
        }
        return {
          handled: true,
          eventType,
          captureId,
          invoiceOrderId: invoiceOrderId || null,
          updatedOrdersCount: affected.length,
        };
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
        return { handled: true, eventType, updatedPayoutsCount: updPayouts.length };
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
      await membershipRepository.awardOrderEarnPointsIfNeeded(updated);
      await membershipRepository.syncMembershipSpend(updated.customer_id);
    }
    return updated;
  },
};

