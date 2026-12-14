import { AppError, ErrorCode } from '@fitvision3d/service-kit';

export type OrderStatusType = 'pending' | 'confirmed' | 'shipping' | 'completed' | 'cancelled';
export type OrderReturnStatusType = 'NONE' | 'REQUESTED' | 'SHOP_APPROVED' | 'SHOP_REJECTED' | 'REFUNDED';

export const ESCROW_ALLOWED_TRANSITIONS: Record<string, OrderStatusType[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipping', 'cancelled'],
  shipping: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export interface OrderTransitionCheckInput {
  role: string;
  currentStatus: string;
  nextStatus: string;
  paymentStatus: string;
  trackingCode?: string | null;
  existingTrackingCode?: string | null;
  buyerConfirmedAt?: string | Date | null;
  returnStatus?: string | null;
}

/**
 * Strict 3-party Escrow order lifecycle rules:
 * - USER:
 *   + Can cancel ONLY while Shop has NOT confirmed yet (pending -> cancelled).
 *   + Confirms receipt via dedicated POST /orders/:id/confirm-delivery (sets buyer_confirmed_at)
 *     or requests return via POST /orders/:id/request-return.
 * - SHOP_OWNER:
 *   + Handles fulfillment: pending -> confirmed, confirmed -> shipping (requires trackingCode >= 3),
 *     or pending/confirmed -> cancelled.
 *   + CANNOT self-complete an order (403) and CANNOT cancel once shipping (403).
 * - ADMIN (Escrow Holder):
 *   + CANNOT perform Shop operational steps (confirmed / shipping -> 403).
 *   + CANNOT arbitrarily cancel normal pending/confirmed/shipping orders (403).
 *   + Can confirm completion (shipping -> completed) ONLY when BOTH proofs exist:
 *     (1) Shop provided trackingCode AND (2) Buyer clicked "Đã nhận được hàng" (buyerConfirmedAt),
 *     and there is no active return request.
 *   + Can cancel/refund via admin-refund ONLY when Shop approved a return (SHOP_APPROVED)
 *     or the order was already cancelled while paid.
 * - Terminal states (completed / cancelled) are strictly immutable for ALL roles.
 */
export function assertEscrowOrderTransition(input: OrderTransitionCheckInput): void {
  const role = String(input.role || '').toUpperCase();
  const current = String(input.currentStatus || '').toLowerCase();
  const next = String(input.nextStatus || '').toLowerCase();
  const returnStatus = String(input.returnStatus || 'NONE').toUpperCase();

  if (current === next) {
    return;
  }

  const allowed = ESCROW_ALLOWED_TRANSITIONS[current] || [];
  if (!allowed.includes(next as OrderStatusType)) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      `Không thể chuyển trạng thái đơn từ "${current}" sang "${next}".`
    );
  }

  if (input.paymentStatus !== 'paid' && ['confirmed', 'shipping', 'completed'].includes(next)) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Đơn hàng chưa hoàn tất thanh toán PayPal nên chưa thể xác nhận hoặc giao hàng.'
    );
  }

  if (role === 'USER') {
    const canCancel = next === 'cancelled' && current === 'pending';
    if (!canCancel) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Khách hàng chỉ có thể tự hủy đơn khi Shop chưa xác nhận. Khi đơn đang giao, hãy bấm "Đã nhận được hàng" hoặc "Yêu cầu hoàn hàng".'
      );
    }
    return;
  }

  if (role === 'SHOP_OWNER') {
    if (next === 'completed') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Shop không thể tự đánh dấu hoàn thành đơn. Cần Khách hàng xác nhận đã nhận hàng và Sàn (Admin) duyệt hoàn thành.'
      );
    }
    if (next === 'cancelled' && current === 'shipping') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Đơn hàng đang giao không thể do Shop tự hủy. Hãy duyệt yêu cầu hoàn hàng nếu Khách hàng khiếu nại.'
      );
    }
    if (next === 'shipping') {
      const effectiveTracking = String(input.trackingCode || input.existingTrackingCode || '').trim();
      if (effectiveTracking.length < 3) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Vui lòng nhập Mã vận đơn (tối thiểu 3 ký tự) làm minh chứng đã bàn giao hàng cho đơn vị vận chuyển.'
        );
      }
    }
    return;
  }

  if (role === 'ADMIN') {
    if (next === 'completed' && current === 'shipping') {
      const hasTracking = String(input.existingTrackingCode || input.trackingCode || '').trim().length >= 3;
      const hasBuyerConfirm = Boolean(input.buyerConfirmedAt);
      if (returnStatus === 'REQUESTED' || returnStatus === 'SHOP_APPROVED') {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Đơn hàng đang có yêu cầu hoàn hàng/hoàn tiền, không thể xác nhận hoàn thành để giải ngân cho Shop.'
        );
      }
      if (!hasTracking || !hasBuyerConfirm) {
        throw new AppError(
          400,
          ErrorCode.VALIDATION_FAILED,
          'Chỉ có thể xác nhận hoàn thành khi Shop đã cung cấp Mã vận đơn và Khách hàng đã bấm "Đã nhận được hàng".'
        );
      }
      return;
    }

    if (next === 'cancelled' && returnStatus === 'SHOP_APPROVED') {
      return;
    }

    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Quản trị viên không tự ý xác nhận, giao hàng hoặc hủy đơn thay Shop/Khách. Chỉ được xác nhận hoàn thành khi đủ 2 bằng chứng (vận đơn + khách đã nhận) hoặc hoàn tiền khi Shop đã đồng ý hoàn hàng.'
    );
  }

  throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền cập nhật trạng thái đơn hàng.');
}

export function assertBuyerCanConfirmDelivery(order: {
  status: string;
  tracking_code?: string | null;
  buyer_confirmed_at?: string | Date | null;
  return_status?: string | null;
}): void {
  if (order.status !== 'shipping') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Chỉ có thể xác nhận nhận hàng khi đơn đang ở trạng thái Đang giao.');
  }
  if (!String(order.tracking_code || '').trim()) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng chưa có mã vận đơn giao hàng từ Shop.');
  }
  const rs = String(order.return_status || 'NONE').toUpperCase();
  if (rs === 'REQUESTED' || rs === 'SHOP_APPROVED') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng đang trong quy trình hoàn hàng, không thể xác nhận nhận hàng.');
  }
}

export function assertBuyerCanRequestReturn(
  order: {
    status: string;
    payment_status: string;
    payout_status?: string | null;
    return_status?: string | null;
    buyer_confirmed_at?: string | Date | null;
  },
  reason: string,
  returnWindowDays: number = 14
): void {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập lý do hoàn hàng chi tiết (tối thiểu 5 ký tự).');
  }
  if (order.status !== 'shipping') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Chỉ có thể yêu cầu hoàn hàng khi đơn đang giao / vừa nhận hàng.');
  }
  if (['PAID_OUT', 'PROCESSING'].includes(String(order.payout_status || ''))) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng đã giải ngân cho Shop, không thể tạo yêu cầu hoàn hàng tự động.');
  }
  const rs = String(order.return_status || 'NONE').toUpperCase();
  if (rs === 'REQUESTED' || rs === 'SHOP_APPROVED' || rs === 'REFUNDED') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng đã có yêu cầu hoàn hàng đang xử lý hoặc đã hoàn tất.');
  }
  const windowDays = Number(returnWindowDays);
  if (Number.isFinite(windowDays) && windowDays > 0 && order.buyer_confirmed_at) {
    const confirmedMs = new Date(order.buyer_confirmed_at).getTime();
    if (Number.isFinite(confirmedMs) && Date.now() - confirmedMs > windowDays * 86_400_000) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_FAILED,
        `Đơn hàng đã quá thời hạn yêu cầu hoàn trả (${windowDays} ngày kể từ thời điểm xác nhận nhận hàng).`
      );
    }
  }
}

export function assertShopCanReviewReturn(
  order: { return_status?: string | null },
  decision: string
): 'APPROVE' | 'REJECT' {
  const rs = String(order.return_status || 'NONE').toUpperCase();
  if (rs !== 'REQUESTED') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng hiện không có yêu cầu hoàn hàng nào đang chờ Shop duyệt.');
  }
  const d = String(decision || '').trim().toUpperCase();
  if (d !== 'APPROVE' && d !== 'REJECT') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Quyết định duyệt hoàn hàng phải là APPROVE hoặc REJECT.');
  }
  return d;
}

export function assertAdminCanCompleteRefund(order: {
  status: string;
  payment_status: string;
  payout_status?: string | null;
  return_status?: string | null;
  paypal_refund_id?: string | null;
}): void {
  if (['PAID_OUT', 'PROCESSING'].includes(String(order.payout_status || ''))) {
    throw new AppError(
      409,
      ErrorCode.VALIDATION_FAILED,
      'Đơn hàng đang hoặc đã giải ngân cho Shop. Không thể hoàn tiền tự động, vui lòng xử lý thủ công.'
    );
  }
  if (order.payment_status === 'refunded') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng này đã được hoàn tiền trước đó.');
  }
  const rs = String(order.return_status || 'NONE').toUpperCase();
  const eligibleCancelled =
    order.status === 'cancelled' && ['paid', 'refund_failed', 'refund_pending'].includes(String(order.payment_status || ''));
  const eligibleReturn = rs === 'SHOP_APPROVED';
  const eligiblePendingOrFailedSubRefund =
    order.payment_status === 'refund_pending' || order.payment_status === 'refund_failed';
  if (!eligibleCancelled && !eligibleReturn && !eligiblePendingOrFailedSubRefund) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
      'Chỉ có thể hoàn tiền khi đơn đã bị hủy (trước khi Shop xác nhận) hoặc yêu cầu hoàn hàng đã được Shop đồng ý.'
    );
  }
}
