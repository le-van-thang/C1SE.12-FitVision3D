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
import { notifyOrderPaid } from '../notification.helper.js';

export const paypalRepository = {
  /**
   * 2-phase DB-locked, idempotent auto-refund for a capture that completed after
   * an order (or sibling sub-order) was already cancelled/expired.
   * - Uses FOR UPDATE lock + 'refund_pending' reservation so concurrent capture & webhook
   *   or replayed webhooks execute refundCapture AT MOST ONCE.
   * - Uses captureId-scoped idempotencyKey (`fv3d-autorefund-${captureId}`).
   * - If refundCapture fails, NEVER marks 'refunded'; records 'refund_failed' (retryable)
   *   and logs the failure + audit trail.
   */
  async autoRefundCancelledCapture(params: {
    paypalOrderId: string;
    captureId: string;
    amountUsd: number;
    noteToPayer: string;
    staleThresholdMs?: number;
  }): Promise<{
    attempted: boolean;
    refunded: boolean;
    pending?: boolean;
    alreadyRefunded?: boolean;
    alreadyRefundedAtPayPal?: boolean;
    inFlight?: boolean;
    failed?: boolean;
    error?: string;
  }> {
    const cleanCaptureId = String(params.captureId || '').trim();
    const staleMs =
      params.staleThresholdMs !== undefined && Number.isFinite(params.staleThresholdMs)
        ? Math.max(0, params.staleThresholdMs)
        : 5 * 60 * 1000; // 5 minutes
    if (!cleanCaptureId || !(Number(params.amountUsd) > 0)) {
      return { attempted: false, refunded: false };
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ordRes = await client.query<any>(
        `SELECT id, status, payment_status, updated_at FROM orders WHERE paypal_order_id = $1 ORDER BY id ASC FOR UPDATE`,
        [params.paypalOrderId]
      );
      const rows = ordRes.rows;
      if (rows.length === 0) {
        await client.query('COMMIT');
        return { attempted: false, refunded: false };
      }
      if (rows.every((o) => o.payment_status === 'refunded')) {
        await client.query('COMMIT');
        return { attempted: false, refunded: true, alreadyRefunded: true };
      }

      const nowMs = Date.now();
      const hasFreshInFlight = rows.some((o) => {
        if (o.payment_status !== 'refund_pending') return false;
        const updatedMs = o.updated_at ? new Date(o.updated_at).getTime() : nowMs;
        return nowMs - updatedMs < staleMs;
      });
      if (hasFreshInFlight) {
        await client.query('COMMIT');
        return { attempted: false, refunded: false, inFlight: true };
      }

      // Reserve (or reclaim stale >5min) refund_pending so concurrent capture/webhook cannot double-refund
      await client.query(
        `UPDATE orders
         SET payment_status = 'refund_pending',
             payout_status = 'EXCLUDED',
             paypal_capture_id = COALESCE(paypal_capture_id, $2),
             updated_at = NOW()
         WHERE paypal_order_id = $1 AND payment_status <> 'refunded'`,
        [params.paypalOrderId, cleanCaptureId]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    try {
      const refundRes = await paypalService.refundCapture({
        captureId: cleanCaptureId,
        orderId: params.paypalOrderId,
        amountUsd: params.amountUsd,
        noteToPayer: params.noteToPayer,
        idempotencyKey: `fv3d-autorefund-${cleanCaptureId}`,
      });
      const refundStatus = String(refundRes?.status || '').toUpperCase();
      if (refundStatus === 'PENDING') {
        // PayPal refund is still PENDING (e.g. eCheck/bank hold) — NEVER mark 'refunded' yet
        return { attempted: true, refunded: false, pending: true };
      }
      if (refundStatus && refundStatus !== 'COMPLETED') {
        throw new Error(`PayPal auto-refund returned non-completed status: ${refundStatus}`);
      }
      await query(
        `UPDATE orders
         SET payment_status = 'refunded',
             payout_status = 'EXCLUDED',
             paypal_capture_id = COALESCE(paypal_capture_id, $2),
             updated_at = NOW()
         WHERE paypal_order_id = $1 AND payment_status = 'refund_pending'`,
        [params.paypalOrderId, cleanCaptureId]
      );
      return { attempted: true, refunded: true };
    } catch (refundErr: any) {
      const paypalIssue = String(refundErr?.issue || refundErr?.paypalIssue || '').toUpperCase();
      if (paypalIssue === 'CAPTURE_FULLY_REFUNDED') {
        // PayPal confirms this capture was already fully refunded -> treat as success
        await query(
          `UPDATE orders
           SET payment_status = 'refunded',
               payout_status = 'EXCLUDED',
               paypal_capture_id = COALESCE(paypal_capture_id, $2),
               updated_at = NOW()
           WHERE paypal_order_id = $1 AND payment_status = 'refund_pending'`,
          [params.paypalOrderId, cleanCaptureId]
        );
        return { attempted: true, refunded: true, alreadyRefundedAtPayPal: true };
      }

      const errMsg = refundErr?.message || 'Auto-refund failed';
      console.error(
        `[PayPal AutoRefund FAILED] order=${params.paypalOrderId} capture=${cleanCaptureId}:`,
        errMsg
      );
      // NEVER mark 'refunded' on failure — mark retryable 'refund_failed' & write audit log
      await query(
        `UPDATE orders
         SET payment_status = 'refund_failed',
             payout_status = 'EXCLUDED',
             paypal_capture_id = COALESCE(paypal_capture_id, $2),
             updated_at = NOW()
         WHERE paypal_order_id = $1 AND payment_status = 'refund_pending'`,
        [params.paypalOrderId, cleanCaptureId]
      ).catch(() => undefined);
      void authInternalClient
        .writeAuditLog({
          actionType: `PAYPAL_AUTOREFUND_FAILED:${cleanCaptureId}`.slice(0, 120),
          ipAddressHash: 'paypal-autorefund',
        })
        .catch(() => undefined);
      return { attempted: true, refunded: false, failed: true, error: errMsg };
    }
  },

  async adminRetryAutoRefund(orderId: string, staleThresholdMs = 5 * 60 * 1000) {
    await ensureCommerceTablesAndSeed();
    const rows = await query<any>(`SELECT * FROM orders WHERE id = $1 LIMIT 1`, [orderId]);
    const existing = rows[0];
    if (!existing) {
      throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
    }
    if (existing.status !== 'cancelled') {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Chỉ hỗ trợ thử hoàn tiền tự động cho đơn hàng đã hủy trước khi hoàn tất thanh toán.');
    }
    if (String(existing.return_status || 'NONE').toUpperCase() === 'SHOP_APPROVED') {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Đơn hoàn hàng đã duyệt phải dùng chức năng hoàn tiền theo đơn (admin-refund), không dùng luồng auto-refund.'
      );
    }
    if (existing.payment_status === 'refunded') {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng này đã được hoàn tiền trước đó.');
    }
    if (!existing.paypal_capture_id || !existing.paypal_order_id) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        'Đơn hàng không có mã PayPal Capture / PayPal Order để thử hoàn tiền tự động.'
      );
    }
    if (existing.payment_status !== 'refund_failed' && existing.payment_status !== 'refund_pending') {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Trạng thái thanh toán "${existing.payment_status}" không thuộc diện thử lại hoàn tiền tự động.`
      );
    }
    if (existing.payment_status === 'refund_pending') {
      const updatedMs = existing.updated_at ? new Date(existing.updated_at).getTime() : Date.now();
      if (Date.now() - updatedMs < staleThresholdMs) {
        throw new AppError(
          409,
          ErrorCode.VALIDATION_FAILED,
          'Đơn hàng đang trong quá trình hoàn tiền (< 5 phút). Vui lòng đợi trước khi thử lại.'
        );
      }
    }

    const groupRows = await query<any>(
      `SELECT paid_amount_usd::float, total_amount, exchange_rate_vnd FROM orders WHERE paypal_order_id = $1`,
      [existing.paypal_order_id]
    );
    const refundUsd =
      Math.round(
        groupRows.reduce((sum, o) => {
          const rate = Number(o.exchange_rate_vnd || env.PAYPAL_VND_RATE);
          const usd =
            o.paid_amount_usd != null && Number(o.paid_amount_usd) > 0
              ? Number(o.paid_amount_usd)
              : convertVndToUsd(Number(o.total_amount || 0), rate);
          return sum + usd;
        }, 0) * 100
      ) / 100;

    const autoRes = await paypalRepository.autoRefundCancelledCapture({
      paypalOrderId: String(existing.paypal_order_id),
      captureId: String(existing.paypal_capture_id),
      amountUsd: refundUsd,
      noteToPayer: `Admin thử lại hoàn tiền tự động cho đơn ${existing.id}`,
      staleThresholdMs,
    });

    if (autoRes.failed) {
      throw new AppError(
        502,
        ErrorCode.INTERNAL_SERVER_ERROR,
        `Thử hoàn tiền lại qua PayPal chưa thành công: ${autoRes.error || 'PayPal tạm thời lỗi'}`
      );
    }

    const refreshed = await query<any>(`SELECT * FROM orders WHERE id = $1 LIMIT 1`, [orderId]);
    return {
      order: refreshed[0] || existing,
      autoRefund: autoRes,
    };
  },

  async finalizePayPalOrdersAsPaid(
    paypalOrderId: string,
    captureId: string,
    totalPaypalFeeUsd: number
  ) {
    const client = await pool.connect();
    const updatedList: any[] = [];
    const newlyPaidOrders: any[] = [];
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
        const orderUsd =
          ord.paid_amount_usd != null && Number(ord.paid_amount_usd) > 0
            ? Number(ord.paid_amount_usd)
            : convertVndToUsd(Number(ord.total_amount || 0), rate);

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
        const savedOrder = updRes.rows[0] || ord;
        updatedList.push(savedOrder);
        newlyPaidOrders.push(savedOrder);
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
    if (newlyPaidOrders.length > 0) {
      void notifyOrderPaid(newlyPaidOrders).catch(() => undefined);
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

    const rate = Number(orders[0].exchange_rate_vnd || env.PAYPAL_VND_RATE);
    const expectedUsd =
      Math.round(
        orders.reduce((sum, o) => {
          const storedUsd = o.paid_amount_usd != null && Number(o.paid_amount_usd) > 0 ? Number(o.paid_amount_usd) : null;
          return sum + (storedUsd ?? convertVndToUsd(Math.max(0, Number(o.total_amount || 0)), rate));
        }, 0) * 100
      ) / 100;

    const capture = await paypalService.captureOrder(paypalOrderId);
    if (capture.status !== 'COMPLETED') {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Giao dịch PayPal chưa hoàn tất (trạng thái: ${capture.status}).`
      );
    }
    if (Math.abs(capture.grossUsd - expectedUsd) > 0.01) {
      if (capture.captureId && capture.grossUsd > 0) {
        await paypalRepository.autoRefundCancelledCapture({
          paypalOrderId,
          captureId: capture.captureId,
          amountUsd: capture.grossUsd,
          noteToPayer: `Hoàn tiền tự động: lệch số tiền thanh toán (${capture.grossUsd} vs ${expectedUsd} USD)`,
        });
      }
      throw new AppError(
        409,
        ErrorCode.VALIDATION_FAILED,
        `Số tiền PayPal thu được (${capture.grossUsd} USD) không khớp giá trị đơn hàng (${expectedUsd} USD).`
      );
    }

    let updatedOrders: any[];
    try {
      updatedOrders = await paypalRepository.finalizePayPalOrdersAsPaid(
        paypalOrderId,
        capture.captureId,
        capture.paypalFeeUsd
      );
    } catch (finalizeErr: any) {
      // If any sub-order was cancelled/expired concurrently during PayPal capture, NEVER revive; idempotent auto-refund
      if (finalizeErr?.statusCode === 409 && capture.captureId && capture.grossUsd > 0) {
        await paypalRepository.autoRefundCancelledCapture({
          paypalOrderId,
          captureId: capture.captureId,
          amountUsd: capture.grossUsd,
          noteToPayer: `Hoàn tiền tự động: đơn hàng ${paypalOrderId} đã bị hủy/hết hạn trước khi xác nhận`,
        });
      }
      throw finalizeErr;
    }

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
      const capturedGrossUsd = Number(resource?.amount?.value ?? 0) || 0;
      if (paypalOrderId) {
        try {
          const orders = await paypalRepository.finalizePayPalOrdersAsPaid(String(paypalOrderId), captureId, feeUsd);
          return { handled: true, eventType, updatedOrdersCount: orders.length };
        } catch (err: any) {
          // Order (or a sibling sub-order) was already cancelled/expired: NEVER revive, auto-refund capture
          if (err?.statusCode === 409 && captureId) {
            const refundUsd =
              capturedGrossUsd > 0
                ? capturedGrossUsd
                : (
                    await query<{ total_usd: number }>(
                      `SELECT COALESCE(SUM(paid_amount_usd), 0)::float AS total_usd FROM orders WHERE paypal_order_id = $1`,
                      [String(paypalOrderId)]
                    )
                  )[0]?.total_usd || 0;
            const autoRes = await paypalRepository.autoRefundCancelledCapture({
              paypalOrderId: String(paypalOrderId),
              captureId,
              amountUsd: refundUsd,
              noteToPayer: `Hoàn tiền tự động: đơn hàng ${paypalOrderId} đã bị hủy/hết hạn`,
            });
            if (autoRes.failed) {
              throw new AppError(
                503,
                ErrorCode.INTERNAL_SERVER_ERROR,
                `Tự động hoàn tiền PayPal thất bại (${autoRes.error || 'temporary error'}), yêu cầu PayPal gửi lại webhook.`
              );
            }
            return {
              handled: true,
              eventType,
              autoRefundedCancelledOrder: autoRes.refunded,
              autoRefundStatus: autoRes.refunded
                ? autoRes.alreadyRefunded
                  ? 'ALREADY_REFUNDED'
                  : autoRes.alreadyRefundedAtPayPal
                    ? 'ALREADY_REFUNDED_AT_PAYPAL'
                    : 'REFUNDED'
                : autoRes.pending
                  ? 'PENDING_SETTLEMENT'
                  : 'IN_FLIGHT',
              captureId,
              refundUsd,
            };
          }
          throw err;
        }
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

