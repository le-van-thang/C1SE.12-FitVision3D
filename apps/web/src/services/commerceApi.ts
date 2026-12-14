import { apiRequest, getServiceBaseUrl } from './apiClient';
import type { FashionProduct, Order, OrderStatus } from '@/features/ecommerce/types';

const COMMERCE_API_BASE_URL = getServiceBaseUrl('/api/v1/commerce');

export interface ApiEnvelope<T = any> {
  success: boolean;
  data: T | null;
  error?: { code: string; message: string } | null;
}

async function commerceRequest<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiEnvelope<T>> {
  return apiRequest<T>(COMMERCE_API_BASE_URL, endpoint, {
    ...options,
    skipAuthRefresh: endpoint.includes('/refresh'),
  });
}

export interface DbPlatformSettings {
  id: string;
  marquee_enabled: boolean;
  marquee_items_vi: string[];
  marquee_items_en: string[];
  hero_badge_vi: string;
  hero_title_vi: string;
  hero_highlight_vi: string;
  standard_shipping_fee_vnd?: number;
  freeship_threshold_vnd?: number;
  return_window_days?: number;
  shop_max_products_quota?: number;
  tier_silver_min_spend?: number;
  tier_gold_min_spend?: number;
  tier_vip_min_spend?: number;
  paypal_vnd_rate?: number;
  paypal_platform_fee_rate?: number;
  paypal_hold_days?: number;
  maintenance_mode?: boolean;
  ai_measurement_enabled?: boolean;
  maintenance_message_vi?: string;
  maintenance_message_en?: string;
}

export interface DbVoucher {
  code: string;
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  title_vi: string;
  title_en: string;
  sub_vi: string;
  sub_en: string;
  is_active: boolean;
  show_on_storefront: boolean;
  starts_at?: string | null;
  expires_at?: string | null;
  min_order_amount?: number;
  max_discount_amount?: number | null;
  usage_limit?: number | null;
  used_count?: number;
  shop_id?: string | null;
  shop_name?: string | null;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
}

export interface VoucherValidationResult {
  valid: boolean;
  voucher: DbVoucher;
  discountAmount: number;
  eligibleSubtotalVnd?: number;
  shopId?: string | null;
  shopName?: string | null;
  remainingUses: number | null;
  checkedAt: string;
}

export interface DbProduct extends FashionProduct {
  is_hidden?: boolean;
  shop_id?: string | null;
  is_mall?: boolean;
  video_url?: string | null;
}

export interface DbPublicComboItem {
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

export interface DbPublicCombo {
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
  items: DbPublicComboItem[];
}

export interface CheckoutExpectedPricing {
  totalAmountVnd: number;
  comboDiscountVnd: number;
  appliedComboIds: string[];
}

export interface CheckoutPreviewSubOrder {
  shopKey: string;
  shopId: string | null;
  storeName: string;
  subtotalVnd: number;
  discountSource: 'NONE' | 'COMBO' | 'VOUCHER';
  discountAmount: number;
  appliedComboId: string | null;
  appliedComboTitleVi: string | null;
  appliedComboTitleEn: string | null;
  comboBundleCount: number;
  comboDiscountAmount: number;
  appliedCouponCode: string | null;
  voucherDiscountAmount: number;
  shippingFeeVnd: number;
  totalAmountVnd: number;
  exchangeRateVnd: number;
  totalAmountUsd: number;
  lines: Array<{
    lineKey: string;
    productId: string;
    variantId: string | null;
    sizeLabel: string | null;
    unitPriceVnd: number;
    quantity: number;
    lineSubtotalVnd: number;
    bundleQuantity: number;
    comboId: string | null;
    comboDiscountVnd: number;
    lineNetVnd: number;
  }>;
}

export interface CheckoutPreviewPricing {
  subtotalVnd: number;
  comboDiscountVnd: number;
  voucherDiscountVnd: number;
  discountAmountVnd: number;
  shippingFeeVnd: number;
  freeshipThresholdVnd?: number;
  totalAmountVnd: number;
  exchangeRateVnd: number;
  totalAmountUsd: number;
  voucherUsed: boolean;
  appliedCouponCode: string | null;
  voucherTargetShopKey: string | null;
  voucherWarning?: string | null;
  subOrders: CheckoutPreviewSubOrder[];
  expectedPricing: CheckoutExpectedPricing;
}

export interface DbProductReview {
  id: number;
  product_id: string;
  user_id: string;
  user_name: string;
  rating: number;
  comment: string;
  is_verified_purchase: boolean;
  shop_reply?: string | null;
  created_at: string;
}

export interface DbShopReview extends DbProductReview {
  product_name?: string;
}

export interface ShopReputationSummary {
  ratingAvg: number;
  ratingCount: number;
  responseRate: number;
  activeProductsCount: number;
  completedOrdersCount?: number;
  issueRatePct?: number;
  productQuota?: number;
  preferredProgress?: {
    completedOrders: { current: number; target: number; met: boolean };
    avgRating: { current: number; target: number; met: boolean };
    reviewsCount: { current: number; target: number; met: boolean };
    responseRatePct: { current: number; target: number; met: boolean };
    issueRatePct: { current: number; maxAllowed: number; met: boolean };
    metCount: number;
    totalCount: number;
  };
  tier: 'MALL' | 'PREFERRED' | 'REGULAR';
}

export interface AdminMallApplicationItem {
  id: string;
  owner_id: string;
  shop_name: string;
  brand_slug?: string | null;
  contact_email?: string | null;
  phone_number?: string | null;
  status: string;
  is_mall: boolean;
  mall_application_status: 'NONE' | 'PENDING_MALL' | 'APPROVED' | 'REJECTED';
  mall_business_name?: string | null;
  mall_tax_code?: string | null;
  mall_license_url?: string | null;
  mall_commitment_accepted?: boolean;
  mall_applied_at?: string | null;
  mall_reviewed_at?: string | null;
  mall_rejection_reason?: string | null;
  paypal_payout_email?: string | null;
  reputation: ShopReputationSummary;
}

export interface PayPalPublicConfig {
  configured: boolean;
  mode: 'sandbox' | 'live';
  clientId: string;
  vndRate: number;
  platformFeeRate: number;
  holdDays: number;
}

export interface ShopOrderLedgerItem {
  orderId: string;
  shopId: string | null;
  storeName: string;
  grossVnd: number;
  exchangeRateVnd: number;
  grossUsd: number;
  paypalFeeUsd: number;
  paypalFeeVnd: number;
  platformFeeRate: number;
  platformFeeVnd: number;
  netPayoutVnd: number;
  netPayoutUsd: number;
  orderStatus: string;
  payoutStatus: string;
  paypalCaptureId?: string | null;
  completedAt?: string | null;
  eligibleForPayout: boolean;
  ineligibleReason: string | null;
  eligibleAt: string | null;
  itemsCount: number;
  itemsSummary: Array<{ name: string; size: string; qty: number; unitPriceVnd: number }>;
  createdAt: string;
}

export interface ShopPayoutBatchRecord {
  id: string;
  shop_id: string;
  shop_name: string;
  recipient_paypal_email: string;
  order_ids: string[];
  exchange_rate_vnd: number;
  platform_fee_rate: number;
  gross_vnd: number;
  paypal_fee_vnd: number;
  platform_fee_vnd: number;
  net_payout_vnd: number;
  net_payout_usd: number;
  paypal_payout_batch_id: string | null;
  paypal_payout_item_id: string | null;
  status: string;
  note?: string;
  created_at: string;
  paid_at?: string | null;
}

export interface ShopPayoutLedgerResponse {
  shop: {
    id: string;
    shopName: string;
    status: string;
    paypalPayoutEmail: string | null;
  };
  policy: {
    exchangeRateVnd: number;
    platformFeeRate: number;
    holdDays: number;
    mode: 'sandbox' | 'live';
  };
  summary: {
    readyVnd: number;
    readyUsd: number;
    processingVnd?: number;
    escrowHoldVnd: number;
    paidOutVnd: number;
    totalPlatformFeeVnd: number;
    totalPaypalFeeVnd: number;
  };
  orderLedgers: ShopOrderLedgerItem[];
  payoutBatches: ShopPayoutBatchRecord[];
}

export interface PayPalWalletCheckResult {
  email: string;
  status: 'VALID' | 'MISSING' | 'INVALID_FORMAT' | 'PLACEHOLDER_UNVERIFIED';
  severity: 'ok' | 'warning' | 'error';
  canDisburseSafely: boolean;
  reasonVi: string;
  reasonEn: string;
}

export interface AdminPayPalWalletsVerifyResponse {
  platform: {
    configured: boolean;
    connected: boolean;
    mode: 'sandbox' | 'live';
    clientIdMasked: string;
    apiBase: string;
    checkedAt: string;
    errorMessage: string | null;
  };
  summary: {
    totalShops: number;
    validCount: number;
    warningCount: number;
    missingOrInvalidCount: number;
  };
  shops: Array<{
    shopId: string;
    shopName: string;
    shopStatus: string;
    paypalPayoutEmail: string | null;
    readyNetVnd: number;
    check: PayPalWalletCheckResult;
  }>;
}

export interface ShopPayPalWalletVerifyResponse {
  email: string;
  mode: 'sandbox' | 'live';
  platformConfigured: boolean;
  check: PayPalWalletCheckResult;
}

export interface AdminPayoutOverviewResponse {
  policy: PayPalPublicConfig;
  summary: {
    totalEscrowHoldVnd: number;
    totalProcessingVnd?: number;
    totalReadyDisburseVnd: number;
    totalPlatformCommissionVnd: number;
    totalPayPalFeeVnd?: number;
    totalPaidOutVnd: number;
  };
  shops: Array<{
    shop: DbShopProfile;
    readyOrders: any[];
    holdingOrders: any[];
    paidOutOrders: any[];
    readyNetVnd: number;
    readyNetUsd: number;
    holdingNetVnd: number;
    paidOutNetVnd: number;
    platformCommissionVnd: number;
    paypalFeeVnd?: number;
  }>;
  payoutHistory: ShopPayoutBatchRecord[];
}

export interface DbShopProfile {
  id: string;
  owner_id: string;
  shop_name: string;
  brand_slug?: string | null;
  phone_number: string;
  shop_address: string;
  paypal_payout_email?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | string;
  rejection_reason?: string | null;
  is_verified: boolean;
  is_mall: boolean;
  operational_mode?: 'ACTIVE' | 'VACATION';
  vacation_note?: string | null;
  vacation_until?: string | null;
  prep_time_days?: string | null;
  contact_email?: string | null;
  pickup_address?: string | null;
  return_address?: string | null;
  return_same_as_pickup?: boolean;
  banner_url?: string | null;
  logo_url?: string | null;
  tagline?: string | null;
  description?: string | null;
  quick_reply_template?: string | null;
  notify_new_order_email?: boolean;
  notify_low_stock_email?: boolean;
  size_specs?: Record<string, any[]> | null;
  mall_application_status?: 'NONE' | 'PENDING_MALL' | 'APPROVED' | 'REJECTED';
  mall_business_name?: string | null;
  mall_tax_code?: string | null;
  mall_license_url?: string | null;
  mall_commitment_accepted?: boolean;
  mall_applied_at?: string | null;
  mall_reviewed_at?: string | null;
  mall_rejection_reason?: string | null;
  created_at?: string;
}

export interface DbShopBankAccount {
  id: string;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_holder_name: string;
  name_match_score: number;
  verification_status: string;
}

export interface OrderRefundBankResponse {
  orderId: string;
  customerId: string;
  customerName: string;
  orderStatus: string;
  paymentStatus: string;
  totalAmount: number;
  refundBank: {
    bankCode: string;
    bankName: string;
    accountNumber: string;
    accountHolderName: string;
    linkedAt: string;
  } | null;
}

export interface PublicStorefrontResponse {
  shop: DbShopProfile;
  reputation: ShopReputationSummary;
  products: DbProduct[];
  reviews: DbShopReview[];
}

export interface DbMembershipLog {
  id: number;
  action_type: string;
  points_delta: number;
  description: string;
  created_at: string;
}

export interface DbMembershipWallet {
  userId: string;
  totalSpend: number;
  tierId: 'member' | 'silver' | 'gold' | 'vip';
  spendPoints: number;
  bonusPoints: number;
  spentPoints: number;
  availablePoints: number;
  unlockedCodes: string[];
  lastCheckInDate: string | null;
  logs: DbMembershipLog[];
}

export const commerceApi = {
  getBootstrap(includeHidden = false) {
    return commerceRequest<{
      settings: DbPlatformSettings | null;
      vouchers: DbVoucher[];
      products: DbProduct[];
      paypal?: PayPalPublicConfig;
    }>(`/bootstrap${includeHidden ? '?includeHidden=1' : ''}`);
  },

  getPayPalConfig() {
    return commerceRequest<PayPalPublicConfig>('/paypal/config');
  },

  listCombos() {
    return commerceRequest<DbPublicCombo[]>('/combos');
  },

  previewCheckout(payload: {
    items: Array<{
      id?: string;
      product_id: string;
      variant_id?: string;
      sku?: string;
      color_name?: string;
      size_label?: string;
      quantity: number;
    }>;
    coupon_code?: string;
  }) {
    return commerceRequest<CheckoutPreviewPricing>('/checkout/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createPayPalOrder(payload: {
    customer_name: string;
    recipient: any;
    items: any[];
    coupon_code?: string;
    estimated_delivery?: string;
    measurement_snapshot?: any;
    expected_pricing?: CheckoutExpectedPricing;
  }) {
    return commerceRequest<{
      paypalOrderId?: string;
      approveUrl?: string | null;
      paymentGroupId?: string;
      totalVnd?: number;
      totalUsd?: number;
      exchangeRateVnd?: number;
      orders?: Order[];
      reason?: string;
      pricing?: CheckoutPreviewPricing;
    }>('/paypal/create-order', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  capturePayPalOrder(paypalOrderId: string) {
    return commerceRequest<{
      alreadyPaid: boolean;
      paypalOrderId: string;
      captureId: string;
      grossUsd?: number;
      paypalFeeUsd?: number;
      payerEmail?: string | null;
      orders: Order[];
    }>('/paypal/capture-order', {
      method: 'POST',
      body: JSON.stringify({ paypalOrderId }),
    });
  },

  cancelPendingPayPalOrder(paypalOrderId: string) {
    return commerceRequest<{ cancelledIds: string[] }>('/paypal/cancel-pending', {
      method: 'POST',
      body: JSON.stringify({ paypalOrderId }),
    });
  },

  getOrders() {
    return commerceRequest<Order[]>('/orders');
  },

  getOrderRefundBank(orderId: string) {
    return commerceRequest<OrderRefundBankResponse>(
      `/orders/${encodeURIComponent(orderId)}/refund-bank`
    );
  },

  createOrder(order: Order) {
    return commerceRequest<Order>('/orders', {
      method: 'POST',
      body: JSON.stringify(order),
    });
  },

  updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    proof?: { shippingCarrier?: string; trackingCode?: string }
  ) {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(proof?.shippingCarrier ? { shippingCarrier: proof.shippingCarrier } : {}),
        ...(proof?.trackingCode ? { trackingCode: proof.trackingCode } : {}),
      }),
    });
  },

  confirmOrderDelivery(orderId: string) {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/confirm-delivery`, {
      method: 'POST',
    });
  },

  requestOrderReturn(orderId: string, reason: string) {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/request-return`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  reviewOrderReturn(orderId: string, decision: 'APPROVE' | 'REJECT') {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/review-return`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
  },

  adminRefundOrder(orderId: string) {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/admin-refund`, {
      method: 'POST',
    });
  },

  adminRetryAutoRefund(orderId: string) {
    return commerceRequest<{
      order: Order;
      autoRefund: {
        attempted: boolean;
        refunded: boolean;
        pending?: boolean;
        alreadyRefunded?: boolean;
        alreadyRefundedAtPayPal?: boolean;
        inFlight?: boolean;
      };
    }>(`/orders/${encodeURIComponent(orderId)}/retry-auto-refund`, {
      method: 'POST',
    });
  },

  markOrderPaid(orderId: string) {
    return commerceRequest<Order>(`/orders/${encodeURIComponent(orderId)}/pay`, {
      method: 'PATCH',
    });
  },

  saveSettings(payload: {
    marqueeEnabled: boolean;
    marqueeItemsVi: string[];
    marqueeItemsEn?: string[];
    heroBadgeVi: string;
    heroTitleVi: string;
    heroHighlightVi: string;
  }) {
    return commerceRequest<DbPlatformSettings>('/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getSystemSettings() {
    return commerceRequest<DbPlatformSettings>('/admin/system-settings');
  },

  saveSystemSettings(payload: {
    standardShippingFeeVnd: number;
    freeshipThresholdVnd: number;
    returnWindowDays: number;
    shopMaxProductsQuota: number;
    tierSilverMinSpend: number;
    tierGoldMinSpend: number;
    tierVipMinSpend: number;
    paypalVndRate: number;
    paypalPlatformFeeRate: number;
    paypalHoldDays: number;
    maintenanceMode: boolean;
    maintenanceMessageVi: string;
    maintenanceMessageEn: string;
    aiMeasurementEnabled?: boolean;
  }) {
    return commerceRequest<DbPlatformSettings>('/admin/system-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  listVouchers() {
    return commerceRequest<DbVoucher[]>('/vouchers');
  },

  validateVoucher(payload: {
    code: string;
    subtotalVnd: number;
    discountBaseSubtotalVnd?: number;
    items?: Array<{
      shop_id?: string | null;
      brand_name?: string | null;
      quantity?: number;
      price?: number;
      unit_price?: number;
      line_total?: number;
    }>;
  }) {
    return commerceRequest<VoucherValidationResult>('/vouchers/validate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  createVoucher(payload: {
    code: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    titleVi: string;
    titleEn: string;
    subVi: string;
    subEn: string;
    active: boolean;
    showOnStorefront: boolean;
    startsAt?: string | null;
    expiresAt?: string | null;
    minOrderAmount?: number;
    maxDiscountAmount?: number | null;
    usageLimit?: number | null;
  }) {
    return commerceRequest<DbVoucher>('/admin/vouchers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateVoucher(
    code: string,
    patch: {
      active?: boolean;
      showOnStorefront?: boolean;
      startsAt?: string | null;
      expiresAt?: string | null;
      minOrderAmount?: number;
      maxDiscountAmount?: number | null;
      usageLimit?: number | null;
    }
  ) {
    return commerceRequest<DbVoucher>(`/admin/vouchers/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  approveVoucher(code: string) {
    return commerceRequest<DbVoucher>(`/admin/vouchers/${encodeURIComponent(code)}/approve`, {
      method: 'POST',
    });
  },

  rejectVoucher(code: string, reason: string) {
    return commerceRequest<DbVoucher>(`/admin/vouchers/${encodeURIComponent(code)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  listShopVouchers() {
    return commerceRequest<DbVoucher[]>('/shop/vouchers');
  },

  createShopVoucher(payload: {
    code: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    titleVi: string;
    titleEn: string;
    subVi: string;
    subEn: string;
    startsAt?: string | null;
    expiresAt?: string | null;
    minOrderAmount?: number;
    maxDiscountAmount?: number | null;
    usageLimit?: number | null;
  }) {
    return commerceRequest<DbVoucher>('/shop/vouchers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateShopVoucher(code: string, patch: { active?: boolean; showOnStorefront?: boolean }) {
    return commerceRequest<DbVoucher>(`/shop/vouchers/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteShopVoucher(code: string) {
    return commerceRequest<{ deleted: boolean }>(`/shop/vouchers/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    });
  },

  deleteVoucher(code: string) {
    return commerceRequest<{ deleted: boolean; code: string }>(
      `/admin/vouchers/${encodeURIComponent(code)}`,
      { method: 'DELETE' }
    );
  },

  moderateProduct(id: string, patch: { isHidden: boolean }) {
    return commerceRequest<DbProduct>(`/admin/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  getMembership() {
    return commerceRequest<DbMembershipWallet>('/membership');
  },

  checkInMembership() {
    return commerceRequest<{ alreadyCheckedIn: boolean; wallet: DbMembershipWallet }>(
      '/membership/check-in',
      { method: 'POST' }
    );
  },

  redeemMembershipVoucher(code: string) {
    return commerceRequest<{ alreadyUnlocked: boolean; wallet: DbMembershipWallet }>(
      '/membership/redeem',
      { method: 'POST', body: JSON.stringify({ code }) }
    );
  },

  getPublicStores() {
    return commerceRequest<Array<DbShopProfile & { reputation: ShopReputationSummary }>>('/stores');
  },

  getPublicStorefront(slug: string) {
    return commerceRequest<PublicStorefrontResponse>(`/stores/${encodeURIComponent(slug)}`);
  },

  getShopDashboard() {
    return commerceRequest<{
      shop: DbShopProfile | null;
      authProvider?: 'google' | 'password';
      bankAccount?: DbShopBankAccount | null;
      reputation?: ShopReputationSummary | null;
      products: DbProduct[];
      orders: Order[];
      reviews?: DbShopReview[];
    }>('/shop/dashboard');
  },

  getShopPayouts() {
    return commerceRequest<ShopPayoutLedgerResponse>('/shop/payouts');
  },

  updateShopPayPalAccount(paypalPayoutEmail: string, currentPassword?: string, otpCode?: string) {
    return commerceRequest<{ id: string; shop_name: string; paypal_payout_email: string }>(
      '/shop/paypal-account',
      {
        method: 'PUT',
        body: JSON.stringify({ paypalPayoutEmail, currentPassword, otpCode }),
      }
    );
  },

  verifyShopPayPalWallet(paypalPayoutEmail?: string) {
    return commerceRequest<ShopPayPalWalletVerifyResponse>('/shop/paypal-account/verify', {
      method: 'POST',
      body: JSON.stringify({ paypalPayoutEmail }),
    });
  },

  requestShopBankOtp() {
    return commerceRequest<{ sent: boolean; maskedEmail: string; expiresInSeconds: number; devOtp?: string }>(
      '/shop/bank-account/request-otp',
      { method: 'POST' }
    );
  },

  getAdminPayouts() {
    return commerceRequest<AdminPayoutOverviewResponse>('/admin/payouts');
  },

  getLiveExchangeRate() {
    return commerceRequest<{
      rateVnd: number;
      source: string;
      fetchedAt: string;
      isFallback: boolean;
    }>('/admin/exchange-rate/live');
  },

  verifyAdminPayPalWallets() {
    return commerceRequest<AdminPayPalWalletsVerifyResponse>('/admin/paypal/verify-wallets');
  },

  disburseAdminPayouts(shopIds?: string[]) {
    return commerceRequest<{
      batchId: string;
      batchStatus: string;
      payouts: ShopPayoutBatchRecord[];
    }>('/admin/payouts/disburse', {
      method: 'POST',
      body: JSON.stringify({ shopIds }),
    });
  },

  syncAdminPayoutBatch(
    payoutId: string,
    options?: { paypalPayoutBatchId?: string; markFailedIfNotFoundOnPayPal?: boolean }
  ) {
    return commerceRequest<ShopPayoutBatchRecord>(
      `/admin/payouts/${encodeURIComponent(payoutId)}/sync`,
      {
        method: 'POST',
        body: options ? JSON.stringify(options) : undefined,
      }
    );
  },

  updateShopProfile(payload: {
    shopName?: string;
    phoneNumber?: string;
    contactEmail?: string | null;
    shopAddress?: string;
    paypalPayoutEmail?: string;
    pickupAddress?: string;
    returnAddress?: string;
    returnSameAsPickup?: boolean;
    tagline?: string;
    description?: string;
    bannerUrl?: string | null;
    logoUrl?: string | null;
    operationalMode?: 'ACTIVE' | 'VACATION';
    vacationNote?: string;
    vacationUntil?: string | null;
    prepTimeDays?: string;
    quickReplyTemplate?: string | null;
    notifyNewOrderEmail?: boolean;
    notifyLowStockEmail?: boolean;
    sizeSpecs?: Record<string, any[]> | null;
  }) {
    return commerceRequest<DbShopProfile>('/shop/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  submitShopMallApplication(payload: {
    businessName: string;
    taxCode: string;
    licenseUrl: string;
    commitmentAccepted: boolean;
  }) {
    return commerceRequest<DbShopProfile>('/shop/mall-application', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAdminMallApplications() {
    return commerceRequest<AdminMallApplicationItem[]>('/admin/mall-applications');
  },

  reviewAdminMallApplication(shopId: string, action: 'APPROVE' | 'REJECT' | 'REVOKE', reason?: string) {
    return commerceRequest<DbShopProfile>(`/admin/shops/${encodeURIComponent(shopId)}/mall-review`, {
      method: 'POST',
      body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
    });
  },

  createShopProduct(payload: {
    name: string;
    category: 'shirt' | 'polo' | 'pants' | 'chinos' | 'dress' | 'blazer';
    genderTarget: 'male' | 'female' | 'unisex';
    price: number;
    salePrice?: number | null;
    fabricMaterial: string;
    stretchType: string;
    imageUrl: string;
    videoUrl?: string;
    description: string;
    colorName?: string;
    colorHex?: string;
    colorVariants?: { colorName: string; colorHex: string; imageUrl?: string }[];
    sizes?: ('XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL')[];
    stockMap?: Record<string, number>;
  }) {
    return commerceRequest<DbProduct>('/shop/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  suggestShopProductDescription(payload: {
    name: string;
    category: string;
    genderTarget: string;
    fabricMaterial: string;
    stretchType: string;
    colors: string[];
    sizes: string[];
    hasVideo?: boolean;
    visualTone?: { dominantColor?: string; brightness?: string };
  }) {
    return commerceRequest<{ description: string }>('/shop/suggest-description', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateShopProduct(
    id: string,
    patch: {
      isHidden?: boolean;
      salePrice?: number | null;
      name?: string;
      category?: 'shirt' | 'polo' | 'pants' | 'chinos' | 'dress' | 'blazer';
      genderTarget?: 'male' | 'female' | 'unisex';
      price?: number;
      fabricMaterial?: string;
      stretchType?: string;
      imageUrl?: string;
      videoUrl?: string | null;
      description?: string;
      colorVariants?: { colorName: string; colorHex: string; imageUrl?: string }[];
      sizes?: ('XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL')[];
      stockMap?: Record<string, number>;
    }
  ) {
    return commerceRequest<DbProduct>(`/shop/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteShopProduct(id: string) {
    return commerceRequest<{ deleted: boolean; id: string }>(
      `/shop/products/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },

  getProductReviews(productId: string) {
    return commerceRequest<DbProductReview[]>(`/products/${encodeURIComponent(productId)}/reviews`);
  },

  createProductReview(productId: string, payload: { rating: number; comment: string; userName?: string }) {
    return commerceRequest<{ review: DbProductReview; rating: number; reviews_count: number }>(
      `/products/${encodeURIComponent(productId)}/reviews`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  replyProductReview(reviewId: number, reply: string) {
    return commerceRequest<DbProductReview>(`/reviews/${reviewId}/reply`, {
      method: 'PATCH',
      body: JSON.stringify({ reply }),
    });
  },

  getCart() {
    return commerceRequest<{
      items: Array<{
        id: string;
        product_id: string;
        variant_sku: string;
        size_label: string;
        color_name: string;
        color_hex: string;
        quantity: number;
      }>;
    }>('/cart');
  },

  syncCart(
    items: Array<{
      productId: string;
      variantSku?: string;
      sizeLabel: string;
      colorName?: string;
      colorHex?: string;
      quantity: number;
    }>
  ) {
    return commerceRequest<{ items: any[] }>('/cart', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    });
  },
};
