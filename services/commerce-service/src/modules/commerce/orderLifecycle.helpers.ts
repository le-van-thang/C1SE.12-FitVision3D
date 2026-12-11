import { AppError, ErrorCode } from '@fitvision3d/service-kit';

export type OrderStatusType = 'pending' | 'confirmed' | 'shipping' | 'completed' | 'cancelled';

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
}

/**
 * Enforces escrow-safe 3-role order status transitions:
 * - USER: cancel own order (pending/confirmed) OR confirm delivery (shipping -> completed).
 * - SHOP_OWNER: confirm (pending -> confirmed), ship with mandatory trackingCode (confirmed -> shipping),
 *   or cancel before shipping (pending/confirmed -> cancelled). CANNOT self-complete an order.
 * - ADMIN: can intervene along valid one-way transitions (e.g. dispute resolution / forgot-to-confirm).
 * - Terminal states (completed / cancelled) are strictly immutable for ALL roles.
 */
export function assertEscrowOrderTransition(input: OrderTransitionCheckInput): void {
  const role = String(input.role || '').toUpperCase();
  const current = String(input.currentStatus || '').toLowerCase();
  const next = String(input.nextStatus || '').toLowerCase();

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
    const canCancel = next === 'cancelled' && ['pending', 'confirmed'].includes(current);
    const canConfirmDelivery = next === 'completed' && current === 'shipping';
    if (!canCancel && !canConfirmDelivery) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Khách hàng chỉ có thể hủy đơn khi chờ xác nhận hoặc bấm "Đã nhận được hàng" khi đơn đang giao.'
      );
    }
    return;
  }

  if (role === 'SHOP_OWNER') {
    if (next === 'completed') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Shop không thể tự đánh dấu hoàn thành đơn. Khách hàng sẽ bấm "Đã nhận được hàng" để hoàn tất, hoặc Quản trị viên xác nhận khi xử lý tranh chấp.'
      );
    }
    if (next === 'cancelled' && current === 'shipping') {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Đơn hàng đang giao không thể do Shop tự hủy. Vui lòng liên hệ Quản trị viên để xử lý hoàn tiền.'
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
    const canConfirmCompletion = next === 'completed' && current === 'shipping';
    const canCancelDispute = next === 'cancelled' && ['pending', 'confirmed', 'shipping'].includes(current);
    if (!canConfirmCompletion && !canCancelDispute) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
        'Các bước xác nhận đơn và giao hàng do Chủ Shop trực tiếp thực hiện. Quản trị viên chỉ xác nhận hoàn thành (khi đơn đang giao) hoặc hủy xử lý tranh chấp.'
      );
    }
    return;
  }

  throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Bạn không có quyền cập nhật trạng thái đơn hàng.');
}
