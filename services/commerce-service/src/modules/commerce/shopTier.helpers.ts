import { AppError, ErrorCode } from '@fitvision3d/service-kit';

export type ShopTier = 'REGULAR' | 'PREFERRED' | 'MALL';
export type MallApplicationStatus = 'NONE' | 'PENDING_MALL' | 'APPROVED' | 'REJECTED';

export const PREFERRED_TIER_THRESHOLDS = {
  minCompletedOrders: 5,
  minAvgRating: 4.7,
  minReviewsCount: 3,
  minResponseRatePct: 80,
  maxIssueRatePct: 10,
} as const;

export interface ShopTierMetricsInput {
  isMall: boolean;
  completedOrdersCount: number;
  totalTrackedOrdersCount: number;
  issueOrdersCount: number;
  avgRating: number;
  totalReviews: number;
  responseRatePct: number;
}

export interface ShopTierEvaluation {
  tier: ShopTier;
  issueRatePct: number;
  completedOrdersCount: number;
  preferredProgress: {
    completedOrders: { current: number; target: number; met: boolean };
    avgRating: { current: number; target: number; met: boolean };
    reviewsCount: { current: number; target: number; met: boolean };
    responseRatePct: { current: number; target: number; met: boolean };
    issueRatePct: { current: number; maxAllowed: number; met: boolean };
    metCount: number;
    totalCount: number;
  };
}

export function evaluateShopTierAndProgress(input: ShopTierMetricsInput): ShopTierEvaluation {
  const completedOrdersCount = Math.max(0, Math.floor(Number(input.completedOrdersCount) || 0));
  const totalTracked = Math.max(0, Math.floor(Number(input.totalTrackedOrdersCount) || 0));
  const issueOrders = Math.max(0, Math.floor(Number(input.issueOrdersCount) || 0));
  const avgRating = Number.isFinite(Number(input.avgRating)) ? Number(input.avgRating) : 0;
  const totalReviews = Math.max(0, Math.floor(Number(input.totalReviews) || 0));
  const responseRatePct = Math.max(0, Math.min(100, Math.round(Number(input.responseRatePct) || 0)));

  const issueRatePct =
    totalTracked > 0 ? Math.round((issueOrders / totalTracked) * 1000) / 10 : 0;

  const completedMet = completedOrdersCount >= PREFERRED_TIER_THRESHOLDS.minCompletedOrders;
  const ratingMet = avgRating >= PREFERRED_TIER_THRESHOLDS.minAvgRating;
  const reviewsMet = totalReviews >= PREFERRED_TIER_THRESHOLDS.minReviewsCount;
  const responseMet = responseRatePct >= PREFERRED_TIER_THRESHOLDS.minResponseRatePct;
  const issueMet = issueRatePct <= PREFERRED_TIER_THRESHOLDS.maxIssueRatePct;

  const checks = [completedMet, ratingMet, reviewsMet, responseMet, issueMet];
  const metCount = checks.filter(Boolean).length;

  const tier: ShopTier = input.isMall
    ? 'MALL'
    : metCount === checks.length
      ? 'PREFERRED'
      : 'REGULAR';

  return {
    tier,
    issueRatePct,
    completedOrdersCount,
    preferredProgress: {
      completedOrders: {
        current: completedOrdersCount,
        target: PREFERRED_TIER_THRESHOLDS.minCompletedOrders,
        met: completedMet,
      },
      avgRating: {
        current: avgRating,
        target: PREFERRED_TIER_THRESHOLDS.minAvgRating,
        met: ratingMet,
      },
      reviewsCount: {
        current: totalReviews,
        target: PREFERRED_TIER_THRESHOLDS.minReviewsCount,
        met: reviewsMet,
      },
      responseRatePct: {
        current: responseRatePct,
        target: PREFERRED_TIER_THRESHOLDS.minResponseRatePct,
        met: responseMet,
      },
      issueRatePct: {
        current: issueRatePct,
        maxAllowed: PREFERRED_TIER_THRESHOLDS.maxIssueRatePct,
        met: issueMet,
      },
      metCount,
      totalCount: checks.length,
    },
  };
}

export function resolveProductQuotaForTier(baseQuota: number, tier: ShopTier): number {
  const cleanBase = Math.max(1, Math.floor(Number(baseQuota) || 50));
  if (tier === 'MALL') return Math.max(cleanBase * 4, 200);
  if (tier === 'PREFERRED') return Math.max(cleanBase * 2, 100);
  return cleanBase;
}

export interface MallApplicationPayload {
  businessName: string;
  taxCode: string;
  licenseUrl: string;
  commitmentAccepted: boolean;
}

export function validateMallApplicationInput(
  shop: {
    status?: string | null;
    is_mall?: boolean | null;
    mall_application_status?: string | null;
    paypal_payout_email?: string | null;
  },
  raw: Partial<MallApplicationPayload>
): MallApplicationPayload {
  if (shop.status !== 'APPROVED') {
    throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Gian hàng phải đang hoạt động (APPROVED) mới có thể đăng ký FitVision Mall.');
  }
  if (shop.is_mall) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Gian hàng của bạn hiện đã đạt chuẩn FitVision Mall.');
  }
  if (shop.mall_application_status === 'PENDING_MALL') {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hồ sơ đăng ký FitVision Mall của gian hàng đang chờ Quản trị viên thẩm định.');
  }
  if (!String(shop.paypal_payout_email || '').trim()) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Gian hàng cần liên kết Email ví PayPal nhận giải ngân trước khi nộp hồ sơ FitVision Mall.'
    );
  }

  const businessName = String(raw.businessName || '').trim();
  const taxCode = String(raw.taxCode || '').trim().toUpperCase();
  const licenseUrl = String(raw.licenseUrl || '').trim();
  const commitmentAccepted = Boolean(raw.commitmentAccepted);

  if (businessName.length < 3 || businessName.length > 180) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Tên doanh nghiệp / hộ kinh doanh phải từ 3 đến 180 ký tự.');
  }
  if (!/^[A-Z0-9-]{8,20}$/.test(taxCode)) {
    throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã số thuế không hợp lệ (gồm 8–20 ký tự chữ/số/dấu gạch ngang).');
  }
  const validUrl =
    (/^https?:\/\/[^\s"'<>]+$/i.test(licenseUrl) && licenseUrl.length <= 2048) ||
    (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(licenseUrl) && licenseUrl.length <= 3_500_000);
  if (!validUrl) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Vui lòng cung cấp đường dẫn (https://...) hoặc ảnh chứng từ Giấy phép kinh doanh / Chứng nhận thương hiệu hợp lệ.'
    );
  }
  if (!commitmentAccepted) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_FAILED,
      'Gian hàng cần xác nhận cam kết 100% hàng chính hãng & chính sách đổi trả chuẩn FitVision Mall.'
    );
  }

  return { businessName, taxCode, licenseUrl, commitmentAccepted };
}

export function assertAdminCanReviewMall(
  shop: { status?: string | null; is_mall?: boolean | null; mall_application_status?: string | null },
  action: 'APPROVE' | 'REJECT' | 'REVOKE',
  reason?: string
): void {
  const cleanReason = String(reason || '').trim();

  if (action === 'APPROVE') {
    if (shop.status !== 'APPROVED') {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Chỉ có thể duyệt Mall cho gian hàng đang ở trạng thái APPROVED.');
    }
    if (shop.is_mall) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Gian hàng này đã là FitVision Mall.');
    }
    if (shop.mall_application_status !== 'PENDING_MALL') {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Gian hàng chưa có hồ sơ đăng ký Mall đang chờ duyệt (PENDING_MALL).');
    }
    return;
  }

  if (action === 'REJECT') {
    if (shop.mall_application_status !== 'PENDING_MALL') {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Chỉ có thể từ chối hồ sơ Mall đang ở trạng thái chờ duyệt.');
    }
    if (cleanReason.length < 5) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập lý do từ chối hồ sơ Mall (tối thiểu 5 ký tự).');
    }
    return;
  }

  if (action === 'REVOKE') {
    if (!shop.is_mall) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Gian hàng này hiện không mang nhãn FitVision Mall.');
    }
    if (cleanReason.length < 5) {
      throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng nhập lý do thu hồi nhãn FitVision Mall (tối thiểu 5 ký tự).');
    }
  }
}
