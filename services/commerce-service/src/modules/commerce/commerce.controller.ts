import type { Request, Response, NextFunction } from 'express';
import { commerceRepository } from './commerce.repository.js';
import { paypalService } from './paypal.service.js';
import {
  DEFAULT_PAYPAL_VND_RATE,
  fetchLiveUsdVndRate,
  inspectPayPalWalletEmail,
} from './payout.helpers.js';
import {
  notifyOrderPaid,
  notifyOrderRefunded,
  notifyOrderStatusChanged,
  notifyShopPayoutDisbursed,
} from './notification.helper.js';
import { AppError, sendSuccess } from '@fitvision3d/service-kit';
import { ErrorCode } from '@fitvision3d/service-kit';

export const commerceController = {
  async getBootstrap(req: Request, res: Response, next: NextFunction) {
    try {
      const includeHidden = req.query.includeHidden === '1';
      const [settings, vouchers, products] = await Promise.all([
        commerceRepository.getSettings(),
        commerceRepository.listVouchers({ onlyApproved: !includeHidden }),
        commerceRepository.listProducts(includeHidden),
      ]);
      sendSuccess(res, {
        settings,
        vouchers,
        products,
        paypal: paypalService.getPublicConfig(settings as any),
      });
    } catch (err) {
      next(err);
    }
  },

  async getPayPalConfig(_req: Request, res: Response) {
    const settings = await commerceRepository.getSettings().catch(() => null);
    sendSuccess(res, paypalService.getPublicConfig(settings as any));
  },

  async listPublicCombos(_req: Request, res: Response, next: NextFunction) {
    try {
      const combos = await commerceRepository.listPublicCombos();
      sendSuccess(res, combos);
    } catch (err) {
      next(err);
    }
  },

  async previewCheckout(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xem báo giá thanh toán.');
      }
      if (req.user.role === 'SHOP_OWNER') {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Tài khoản Chủ Shop không dùng để đặt hàng cá nhân. Vui lòng dùng tài khoản Khách hàng (USER).'
        );
      }
      const b = req.body || {};
      const pricing = await commerceRepository.previewCheckoutPricing({
        customerId: req.user.sub,
        items: b.items,
        couponCode: b.coupon_code || b.voucherCode ? String(b.coupon_code || b.voucherCode).trim().toUpperCase() : undefined,
      });
      const appliedComboIds = pricing.subOrders
        .map((s) => s.appliedComboId)
        .filter((id): id is string => Boolean(id))
        .sort();
      sendSuccess(res, {
        ...pricing,
        expectedPricing: {
          totalAmountVnd: pricing.totalAmountVnd,
          comboDiscountVnd: pricing.comboDiscountVnd,
          appliedComboIds,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async createPayPalOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để thanh toán PayPal.');
      }
      if (req.user.role === 'SHOP_OWNER') {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Tài khoản Chủ Shop không dùng để đặt hàng cá nhân. Vui lòng dùng tài khoản Khách hàng (USER).'
        );
      }
      const b = req.body || {};
      if (!b.recipient?.full_name || !b.recipient?.phone || !b.recipient?.address) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng cung cấp đầy đủ thông tin người nhận hàng.');
      }
      const result = await commerceRepository.createPayPalCheckoutGroup({
        customerId: req.user.sub,
        customerName: b.customer_name || b.recipient?.full_name || 'Khách FitVision 3D',
        recipient: b.recipient,
        items: Array.isArray(b.items) ? b.items : [],
        couponCode: b.coupon_code || b.voucherCode ? String(b.coupon_code || b.voucherCode).trim().toUpperCase() : undefined,
        estimatedDelivery: b.estimated_delivery ? String(b.estimated_delivery) : undefined,
        measurementSnapshot: b.measurement_snapshot ?? null,
        expectedPricing: b.expected_pricing || b.expectedPricing || undefined,
      });
      sendSuccess(res, result, 201);
    } catch (err: any) {
      if (err?.statusCode === 409 && err?.pricing) {
        res.status(409).json({
          success: false,
          data: {
            reason: err.reason || 'COMBO_OR_PRICE_CHANGED',
            pricing: err.pricing,
          },
          error: {
            code: err.code || ErrorCode.VALIDATION_FAILED,
            message: err.message,
            details: err.details,
          },
          timestamp: new Date().toISOString(),
        });
        return;
      }
      next(err);
    }
  },

  async capturePayPalOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xác nhận thanh toán.');
      }
      const paypalOrderId = String(req.body?.paypalOrderId || '').trim();
      if (!paypalOrderId) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu paypalOrderId để đối soát.');
      }
      const result = await commerceRepository.capturePayPalOrderForActor(paypalOrderId, {
        sub: req.user.sub,
        role: req.user.role,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async cancelPendingPayPalOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập.');
      }
      const paypalOrderId = String(req.body?.paypalOrderId || '').trim();
      if (!paypalOrderId) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu paypalOrderId.');
      }
      const result = await commerceRepository.cancelPendingPayPalGroup(paypalOrderId, {
        sub: req.user.sub,
        role: req.user.role,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async getOrders(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xem đơn hàng.');
      }
      const orders = await commerceRepository.listOrdersForActor({
        sub: req.user.sub,
        role: req.user.role,
      });
      sendSuccess(res, orders);
    } catch (err) {
      next(err);
    }
  },

  async getOrderRefundBank(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xem thông tin hoàn tiền.');
      }
      const result = await commerceRepository.getOrderCustomerRefundBank(String(req.params.id), {
        sub: req.user.sub,
        role: req.user.role,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async createOrder(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để đặt hàng.');
      }
      if (req.user.role === 'SHOP_OWNER') {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Tài khoản Chủ Shop không dùng để đặt hàng cá nhân. Vui lòng sử dụng tài khoản Khách hàng (USER) để tách bạch thuế & chống tự mua.'
        );
      }
      const body = req.body || {};
      const orderId = body.id || `FV3D-${Math.floor(10000 + Math.random() * 90000)}`;
      const customerId = req.user.sub;

      if (!body.recipient?.full_name || !body.recipient?.phone || !body.recipient?.address) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Vui lòng cung cấp đầy đủ thông tin người nhận hàng.');
      }

      const created = await commerceRepository.createOrder({
        id: orderId,
        customer_id: customerId,
        customer_name: body.customer_name || body.recipient?.full_name || 'Khách FitVision 3D',
        recipient: body.recipient || {},
        items: Array.isArray(body.items) ? body.items : [],
        coupon_code:
          body.coupon_code || body.voucherCode
            ? String(body.coupon_code || body.voucherCode).trim().toUpperCase()
            : undefined,
        subtotal: Number(body.subtotal) || 0,
        shipping_fee: Number(body.shipping_fee) || 0,
        discount_amount: Number(body.discount_amount) || 0,
        total_amount: Number(body.total_amount) || 0,
        payment_method: 'paypal',
        payment_status: 'unpaid',
        status: 'pending',
        store_name: body.store_name || '',
        estimated_delivery: body.estimated_delivery || '',
        measurement_snapshot: body.measurement_snapshot ?? null,
      });
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },

  async updateOrderStatus(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Chưa xác thực danh tính.');
      }
      if (req.user.role === 'SHOP_OWNER') {
        const shop = await commerceRepository.ensureShopForUser(req.user.sub);
        if (!shop || shop.status !== 'APPROVED') {
          throw new AppError(
            403,
            ErrorCode.AUTH_SHOP_PENDING_APPROVAL,
            'Gian hàng cần được Quản trị viên phê duyệt trước khi xử lý đơn hàng.'
          );
        }
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { status, shippingCarrier, trackingCode } = req.body || {};
      const valid = ['pending', 'confirmed', 'shipping', 'completed', 'cancelled'];
      if (!valid.includes(status)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Trạng thái đơn hàng không hợp lệ.');
      }
      const updated = await commerceRepository.updateOrderStatus(
        id,
        status,
        {
          sub: req.user.sub,
          role: req.user.role,
        },
        {
          shippingCarrier: shippingCarrier !== undefined ? String(shippingCarrier) : undefined,
          trackingCode: trackingCode !== undefined ? String(trackingCode) : undefined,
        }
      );
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
      }
      void notifyOrderStatusChanged(updated).catch(() => undefined);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async confirmOrderDelivery(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await commerceRepository.buyerConfirmOrderDelivery(id, req.user.sub);
      void notifyOrderStatusChanged(updated).catch(() => undefined);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async requestOrderReturn(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const reason = String(req.body?.reason || '');
      const returnItemIds = Array.isArray(req.body?.returnItemIds)
        ? req.body.returnItemIds.map((x: any) => String(x))
        : undefined;
      const updated = await commerceRepository.buyerRequestOrderReturn(id, req.user.sub, reason, returnItemIds);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async reviewOrderReturn(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const decision = String(req.body?.decision || '');
      const updated = await commerceRepository.shopReviewOrderReturn(id, req.user.sub, decision);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async adminRefundOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await commerceRepository.adminCompleteOrderRefund(id);
      void notifyOrderRefunded(updated).catch(() => undefined);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async adminRetryAutoRefund(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user || req.user.role !== 'ADMIN') {
        throw new AppError(403, ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS, 'Chỉ Quản trị viên mới có quyền thử hoàn tiền lại.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await commerceRepository.adminRetryAutoRefund(id);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async markOrderPaid(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Chưa xác thực danh tính.');
      }
      if (req.user.role === 'USER') {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Khách hàng không thể tự đánh dấu đã thanh toán. Trạng thái sẽ tự cập nhật qua SePay Webhook hoặc xác nhận từ Shop/Admin.'
        );
      }
      if (req.user.role === 'SHOP_OWNER') {
        const shop = await commerceRepository.ensureShopForUser(req.user.sub);
        if (!shop || shop.status !== 'APPROVED') {
          throw new AppError(
            403,
            ErrorCode.AUTH_SHOP_PENDING_APPROVAL,
            'Gian hàng cần được Quản trị viên phê duyệt trước khi xử lý đơn hàng.'
          );
        }
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await commerceRepository.markOrderPaid(id, {
        sub: req.user.sub,
        role: req.user.role,
      });
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đơn hàng.');
      }
      void notifyOrderPaid([updated]).catch(() => undefined);
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async handlePayPalWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const verified = await paypalService.verifyWebhookSignature(req.headers, req.body);
      if (!verified) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Chữ ký PayPal Webhook không hợp lệ.');
      }
      const result = await commerceRepository.handlePayPalWebhookEvent(req.body);
      sendSuccess(res, { acknowledged: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  async getShopPayouts(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const data = await commerceRepository.getShopPayoutLedger(userId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async updateShopPayPalAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const updated = await commerceRepository.updateShopPayPalAccount(
        userId,
        String(req.body?.paypalPayoutEmail || ''),
        req.body?.currentPassword !== undefined ? String(req.body.currentPassword) : undefined,
        req.body?.otpCode !== undefined ? String(req.body.otpCode) : undefined
      );
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async getAdminPayouts(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await commerceRepository.getAdminPayoutOverview();
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async disburseAdminPayouts(req: Request, res: Response, next: NextFunction) {
    try {
      const adminUserId = req.user?.sub || 'system';
      const shopIds = Array.isArray(req.body?.shopIds) ? req.body.shopIds.map(String) : undefined;
      const result = await commerceRepository.disburseShopPayouts(shopIds, adminUserId);
      void notifyShopPayoutDisbursed(result).catch(() => undefined);
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  },

  async syncAdminPayoutBatch(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const b = req.body || {};
      const updated = await commerceRepository.syncAdminPayoutStatus(id, {
        paypalPayoutBatchId:
          b.paypalPayoutBatchId !== undefined ? String(b.paypalPayoutBatchId) : undefined,
        markFailedIfNotFoundOnPayPal: Boolean(b.markFailedIfNotFoundOnPayPal),
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async saveSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const b = req.body || {};
      const saved = await commerceRepository.saveSettings({
        marqueeEnabled: Boolean(b.marqueeEnabled),
        marqueeItemsVi: Array.isArray(b.marqueeItemsVi) ? b.marqueeItemsVi : [],
        marqueeItemsEn: Array.isArray(b.marqueeItemsEn) ? b.marqueeItemsEn : undefined,
        heroBadgeVi: String(b.heroBadgeVi || ''),
        heroTitleVi: String(b.heroTitleVi || ''),
        heroHighlightVi: String(b.heroHighlightVi || ''),
      });
      sendSuccess(res, saved);
    } catch (err) {
      next(err);
    }
  },

  async getSystemSettings(_req: Request, res: Response, next: NextFunction) {
    try {
      const settings = await commerceRepository.getSettings();
      sendSuccess(res, settings);
    } catch (err) {
      next(err);
    }
  },

  async getLiveExchangeRate(_req: Request, res: Response, next: NextFunction) {
    try {
      const settings = await commerceRepository.getSettings().catch(() => null);
      const fallbackRate = Number((settings as any)?.paypal_vnd_rate ?? DEFAULT_PAYPAL_VND_RATE);
      const result = await fetchLiveUsdVndRate(fallbackRate);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async verifyAdminPayPalWallets(_req: Request, res: Response, next: NextFunction) {
    try {
      const [platform, payoutOverview] = await Promise.all([
        paypalService.verifyPlatformConnection(),
        commerceRepository.getAdminPayoutOverview(),
      ]);

      const shops = (payoutOverview.shops || []).map((entry: any) => {
        const shop = entry.shop || {};
        const check = inspectPayPalWalletEmail(shop.paypal_payout_email, platform.mode);
        return {
          shopId: String(shop.id || ''),
          shopName: String(shop.shop_name || 'Gian hàng'),
          shopStatus: String(shop.status || 'UNKNOWN'),
          paypalPayoutEmail: shop.paypal_payout_email ? String(shop.paypal_payout_email) : null,
          readyNetVnd: Number(entry.readyNetVnd || 0),
          check,
        };
      });

      const validCount = shops.filter((s: any) => s.check.severity === 'ok').length;
      const warningCount = shops.filter((s: any) => s.check.severity === 'warning').length;
      const missingOrInvalidCount = shops.filter((s: any) => s.check.severity === 'error').length;

      sendSuccess(res, {
        platform,
        summary: {
          totalShops: shops.length,
          validCount,
          warningCount,
          missingOrInvalidCount,
        },
        shops,
      });
    } catch (err) {
      next(err);
    }
  },

  async verifyShopPayPalWallet(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const settings = await commerceRepository.getSettings().catch(() => null);
      const mode = paypalService.getPublicConfig(settings as any).mode === 'live' ? 'live' : 'sandbox';
      let emailToCheck = String(req.body?.paypalPayoutEmail ?? '').trim();
      if (!emailToCheck) {
        const dashboard = await commerceRepository.getShopDashboard(userId);
        emailToCheck = String(dashboard?.shop?.paypal_payout_email || '').trim();
      }
      const check = inspectPayPalWalletEmail(emailToCheck, mode);
      sendSuccess(res, {
        email: emailToCheck,
        mode,
        platformConfigured: paypalService.isConfigured(),
        check,
      });
    } catch (err) {
      next(err);
    }
  },

  async saveSystemSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const b = req.body || {};
      const saved = await commerceRepository.saveSystemSettings({
        standardShippingFeeVnd: Number(b.standardShippingFeeVnd ?? 30000),
        freeshipThresholdVnd: Number(b.freeshipThresholdVnd ?? 1000000),
        returnWindowDays: Number(b.returnWindowDays ?? 14),
        shopMaxProductsQuota: Number(b.shopMaxProductsQuota ?? 50),
        tierSilverMinSpend: Number(b.tierSilverMinSpend ?? 2000000),
        tierGoldMinSpend: Number(b.tierGoldMinSpend ?? 5000000),
        tierVipMinSpend: Number(b.tierVipMinSpend ?? 15000000),
        paypalVndRate: Number(b.paypalVndRate ?? 25400),
        paypalPlatformFeeRate: Number(b.paypalPlatformFeeRate ?? 0.05),
        paypalHoldDays: Number(b.paypalHoldDays ?? 0),
        maintenanceMode: Boolean(b.maintenanceMode),
        maintenanceMessageVi: String(b.maintenanceMessageVi ?? ''),
        maintenanceMessageEn: String(b.maintenanceMessageEn ?? ''),
        aiMeasurementEnabled: b.aiMeasurementEnabled !== undefined ? Boolean(b.aiMeasurementEnabled) : true,
      });
      sendSuccess(res, saved);
    } catch (err) {
      next(err);
    }
  },

  async listPublicVouchers(_req: Request, res: Response, next: NextFunction) {
    try {
      const vouchers = await commerceRepository.listVouchers({ onlyApproved: true });
      sendSuccess(res, vouchers);
    } catch (err) {
      next(err);
    }
  },

  async validateVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const b = req.body || {};
      const result = await commerceRepository.validateVoucherForCheckout({
        code: String(b.code || ''),
        subtotalVnd: Number(b.subtotalVnd ?? b.subtotal ?? 0),
        discountBaseSubtotalVnd:
          b.discountBaseSubtotalVnd !== undefined ? Number(b.discountBaseSubtotalVnd) : undefined,
        userId: req.user?.sub || null,
        items: Array.isArray(b.items) ? b.items : undefined,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async createVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const b = req.body || {};
      const discountValue = Number(b.discountValue);
      if (!b.code || !Number.isFinite(discountValue) || discountValue <= 0) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã voucher và giá trị giảm không hợp lệ.');
      }

      let minOrderAmount = 0;
      if (b.minOrderAmount !== undefined && b.minOrderAmount !== null && b.minOrderAmount !== '') {
        const parsedMin = Number(b.minOrderAmount);
        if (!Number.isFinite(parsedMin) || parsedMin < 0) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng tối thiểu phải là số không âm hợp lệ.');
        }
        minOrderAmount = Math.round(parsedMin);
      }

      let maxDiscountAmount: number | null = null;
      if (b.maxDiscountAmount !== undefined && b.maxDiscountAmount !== null && b.maxDiscountAmount !== '') {
        const parsedMax = Number(b.maxDiscountAmount);
        if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mức giảm tối đa phải lớn hơn 0.');
        }
        maxDiscountAmount = Math.round(parsedMax);
      }

      let usageLimit: number | null = null;
      if (b.usageLimit !== undefined && b.usageLimit !== null && b.usageLimit !== '') {
        const parsedLimit = Number(b.usageLimit);
        if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giới hạn lượt dùng phải là số nguyên dương (>= 1).');
        }
        usageLimit = Math.round(parsedLimit);
      }

      const startsAt = b.startsAt ? String(b.startsAt) : null;
      const expiresAt = b.expiresAt ? String(b.expiresAt) : null;
      if (startsAt && Number.isNaN(new Date(startsAt).getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thời gian bắt đầu không hợp lệ.');
      }
      if (expiresAt && Number.isNaN(new Date(expiresAt).getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng không hợp lệ.');
      }
      if (startsAt && expiresAt && new Date(expiresAt).getTime() <= new Date(startsAt).getTime()) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng phải sau thời gian bắt đầu.');
      }

      const created = await commerceRepository.createVoucher({
        code: String(b.code),
        discountType: b.discountType === 'percent' ? 'percent' : 'fixed',
        discountValue,
        titleVi: String(b.titleVi || b.code),
        titleEn: String(b.titleEn || b.titleVi || b.code),
        subVi: String(b.subVi || ''),
        subEn: String(b.subEn || ''),
        active: b.active !== false,
        showOnStorefront: b.showOnStorefront !== false,
        startsAt,
        expiresAt,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit,
      });
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },

  async updateVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      const b = req.body || {};

      let minOrderAmount: number | undefined;
      if (b.minOrderAmount !== undefined) {
        const parsedMin = Number(b.minOrderAmount);
        if (!Number.isFinite(parsedMin) || parsedMin < 0) {
          throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Đơn hàng tối thiểu phải là số không âm hợp lệ.');
        }
        minOrderAmount = Math.round(parsedMin);
      }

      let maxDiscountAmount: number | null | undefined;
      if (b.maxDiscountAmount !== undefined) {
        if (b.maxDiscountAmount === null || b.maxDiscountAmount === '') {
          maxDiscountAmount = null;
        } else {
          const parsedMax = Number(b.maxDiscountAmount);
          if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
            throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mức giảm tối đa phải lớn hơn 0.');
          }
          maxDiscountAmount = Math.round(parsedMax);
        }
      }

      let usageLimit: number | null | undefined;
      if (b.usageLimit !== undefined) {
        if (b.usageLimit === null || b.usageLimit === '') {
          usageLimit = null;
        } else {
          const parsedLimit = Number(b.usageLimit);
          if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
            throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Giới hạn lượt dùng phải là số nguyên dương (>= 1).');
          }
          usageLimit = Math.round(parsedLimit);
        }
      }

      const startsAt = b.startsAt !== undefined ? (b.startsAt ? String(b.startsAt) : null) : undefined;
      const expiresAt = b.expiresAt !== undefined ? (b.expiresAt ? String(b.expiresAt) : null) : undefined;
      if (startsAt && Number.isNaN(new Date(startsAt).getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thời gian bắt đầu không hợp lệ.');
      }
      if (expiresAt && Number.isNaN(new Date(expiresAt).getTime())) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng không hợp lệ.');
      }
      if (startsAt && expiresAt && new Date(expiresAt).getTime() <= new Date(startsAt).getTime()) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hạn sử dụng phải sau thời gian bắt đầu.');
      }

      const updated = await commerceRepository.updateVoucher(code, {
        is_active: typeof b.active === 'boolean' ? b.active : undefined,
        show_on_storefront: typeof b.showOnStorefront === 'boolean' ? b.showOnStorefront : undefined,
        starts_at: startsAt,
        expires_at: expiresAt,
        min_order_amount: minOrderAmount,
        max_discount_amount: maxDiscountAmount,
        usage_limit: usageLimit,
      });
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy voucher.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async approveVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      const updated = await commerceRepository.approveVoucher(code, req.user?.sub);
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy voucher.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async rejectVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      const reason = String(req.body?.reason || '').trim();
      const updated = await commerceRepository.rejectVoucher(code, reason, req.user?.sub);
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy voucher.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async listShopVouchers(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const vouchers = await commerceRepository.listShopVouchers(userId);
      sendSuccess(res, vouchers);
    } catch (err) {
      next(err);
    }
  },

  async createShopVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const b = req.body || {};
      const discountValue = Number(b.discountValue);
      if (!b.code || !Number.isFinite(discountValue) || discountValue <= 0) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Mã voucher và giá trị giảm không hợp lệ.');
      }
      const created = await commerceRepository.createShopVoucher(userId, {
        code: String(b.code),
        discountType: b.discountType === 'percent' ? 'percent' : 'fixed',
        discountValue,
        titleVi: String(b.titleVi || b.code),
        titleEn: String(b.titleEn || b.titleVi || b.code),
        subVi: String(b.subVi || ''),
        subEn: String(b.subEn || ''),
        startsAt: b.startsAt ? String(b.startsAt) : null,
        expiresAt: b.expiresAt ? String(b.expiresAt) : null,
        minOrderAmount: b.minOrderAmount ? Math.max(0, Math.round(Number(b.minOrderAmount))) : 0,
        maxDiscountAmount: b.maxDiscountAmount ? Math.max(0, Math.round(Number(b.maxDiscountAmount))) : null,
        usageLimit: b.usageLimit ? Math.max(1, Math.round(Number(b.usageLimit))) : null,
      });
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },

  async updateShopVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      const b = req.body || {};
      const updated = await commerceRepository.updateShopVoucher(userId, code, {
        is_active: b.active !== undefined ? Boolean(b.active) : undefined,
        show_on_storefront: b.showOnStorefront !== undefined ? Boolean(b.showOnStorefront) : undefined,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async deleteShopVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      await commerceRepository.deleteShopVoucher(userId, code);
      sendSuccess(res, { deleted: true });
    } catch (err) {
      next(err);
    }
  },

  async deleteVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const code = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
      await commerceRepository.deleteVoucher(code);
      sendSuccess(res, { deleted: true, code: code.toUpperCase() });
    } catch (err) {
      next(err);
    }
  },

  async moderateProduct(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const b = req.body || {};
      if (b.price !== undefined || b.salePrice !== undefined || b.sale_price !== undefined) {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Quản trị viên chỉ có quyền kiểm duyệt ẩn/hiện sản phẩm, không được phép chỉnh sửa giá bán của Shop.'
        );
      }
      if (typeof b.isHidden !== 'boolean') {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu trạng thái ẩn/hiện sản phẩm (isHidden).');
      }
      const updated = await commerceRepository.moderateProduct(id, {
        is_hidden: b.isHidden,
      });
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy sản phẩm.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async getMembership(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xem ví hội viên.');
      }
      const wallet = await commerceRepository.getMembershipWallet(userId);
      sendSuccess(res, wallet);
    } catch (err) {
      next(err);
    }
  },

  async checkInMembership(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để điểm danh hội viên.');
      }
      const result = await commerceRepository.dailyCheckIn(userId);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async redeemMembershipVoucher(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để đổi mã hội viên.');
      }
      const { code } = req.body || {};
      if (!code) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Thiếu mã voucher cần đổi.');
      }
      const result = await commerceRepository.redeemMembershipVoucher(userId, String(code));
      sendSuccess(res, result);
    } catch (err: any) {
      if (err?.message?.includes('FitPoints') || err?.message?.includes('Mã ưu đãi')) {
        return next(new AppError(400, ErrorCode.VALIDATION_FAILED, err.message));
      }
      next(err);
    }
  },

  async getShopDashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const data = await commerceRepository.getShopDashboard(userId);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },

  async updateShopProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const updated = await commerceRepository.updateShopProfile(userId, req.body || {});
      sendSuccess(res, updated);
    } catch (err: any) {
      if (err instanceof AppError) {
        return next(err);
      }
      if (err?.message) {
        return next(new AppError(400, ErrorCode.VALIDATION_FAILED, err.message));
      }
      next(err);
    }
  },

  async requestShopBankOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const result = await commerceRepository.requestShopBankChangeOtp(userId);
      sendSuccess(res, result);
    } catch (err: any) {
      if (err instanceof AppError) {
        return next(err);
      }
      if (err?.message) {
        return next(new AppError(400, ErrorCode.VALIDATION_FAILED, err.message));
      }
      next(err);
    }
  },

  async suggestProductDescription(req: Request, res: Response, next: NextFunction) {
    try {
      const suggestion = commerceRepository.suggestProductDescription(req.body || {});
      sendSuccess(res, { description: suggestion });
    } catch (err) {
      next(err);
    }
  },

  async createShopProduct(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop.');
      }
      const created = await commerceRepository.createShopProduct(userId, req.body || {});
      sendSuccess(res, created, 201);
    } catch (err: any) {
      if (err?.message) {
        return next(new AppError(400, ErrorCode.VALIDATION_FAILED, err.message));
      }
      next(err);
    }
  },

  async updateShopProduct(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      const isAdmin = req.user?.role === 'ADMIN';
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await commerceRepository.updateShopProduct(userId, isAdmin, id, req.body || {});
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy sản phẩm thuộc shop của bạn.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async deleteShopProduct(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      const isAdmin = req.user?.role === 'ADMIN';
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập.');
      }
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const deleted = await commerceRepository.deleteShopProduct(userId, isAdmin, id);
      if (!deleted) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy sản phẩm thuộc shop của bạn.');
      }
      sendSuccess(res, { deleted: true, id });
    } catch (err) {
      next(err);
    }
  },

  async listPublicStores(_req: Request, res: Response, next: NextFunction) {
    try {
      const stores = await commerceRepository.listPublicStores();
      sendSuccess(res, stores);
    } catch (err) {
      next(err);
    }
  },

  async getPublicStorefront(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
      const storefront = await commerceRepository.getPublicStorefrontBySlug(slug);
      if (!storefront) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy gian hàng.');
      }
      sendSuccess(res, storefront);
    } catch (err) {
      next(err);
    }
  },

  async listProductReviews(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const reviews = await commerceRepository.listProductReviews(id);
      sendSuccess(res, reviews);
    } catch (err) {
      next(err);
    }
  },

  async createProductReview(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.sub;
      if (!userId) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để gửi đánh giá.');
      }
      if (req.user?.role === 'SHOP_OWNER') {
        throw new AppError(
          403,
          ErrorCode.FORBIDDEN_INSUFFICIENT_PERMISSIONS,
          'Tài khoản Chủ Shop không được tự gửi đánh giá sản phẩm.'
        );
      }
      const productId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { rating, comment, userName } = req.body || {};
      const cleanComment = String(comment || '').trim();
      const numRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));
      if (cleanComment.length < 3) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Nội dung bình luận phải có ít nhất 3 ký tự.');
      }
      const result = await commerceRepository.createProductReview({
        productId,
        userId,
        userName: String(userName || req.user?.email || 'Khách hàng FitVision').trim(),
        rating: numRating,
        comment: cleanComment,
      });
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  },

  async replyProductReview(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Shop để phản hồi đánh giá.');
      }
      const reviewId = parseInt(Array.isArray(req.params.reviewId) ? req.params.reviewId[0] : req.params.reviewId, 10);
      const reply = String(req.body?.reply || '').trim();
      if (!Number.isFinite(reviewId) || reply.length < 2) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Nội dung phản hồi không hợp lệ.');
      }
      const updated = await commerceRepository.replyProductReview(reviewId, reply, {
        sub: req.user.sub,
        role: req.user.role,
      });
      if (!updated) {
        throw new AppError(404, ErrorCode.RESOURCE_NOT_FOUND, 'Không tìm thấy đánh giá.');
      }
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async submitShopMallApplication(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Chủ Shop.');
      }
      const updated = await commerceRepository.submitMallApplication(req.user.sub, req.body || {});
      sendSuccess(res, updated, 201);
    } catch (err) {
      next(err);
    }
  },

  async listAdminMallApplications(_req: Request, res: Response, next: NextFunction) {
    try {
      const items = await commerceRepository.listAdminMallApplications();
      sendSuccess(res, items);
    } catch (err) {
      next(err);
    }
  },

  async reviewAdminMallApplication(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập tài khoản Quản trị viên.');
      }
      const shopId = Array.isArray(req.params.shopId) ? req.params.shopId[0] : req.params.shopId;
      const actionRaw = String(req.body?.action || '').trim().toUpperCase();
      if (!['APPROVE', 'REJECT', 'REVOKE'].includes(actionRaw)) {
        throw new AppError(400, ErrorCode.VALIDATION_FAILED, 'Hành động xét duyệt Mall phải là APPROVE, REJECT hoặc REVOKE.');
      }
      const reason = req.body?.reason ? String(req.body.reason) : undefined;
      const updated = await commerceRepository.adminReviewMallApplication(
        shopId,
        req.user.sub,
        actionRaw as 'APPROVE' | 'REJECT' | 'REVOKE',
        reason
      );
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async getCart(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.sub) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để xem giỏ hàng.');
      }
      const items = await commerceRepository.getUserCart(req.user.sub);
      sendSuccess(res, { items });
    } catch (err) {
      next(err);
    }
  },

  async syncCart(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user?.sub) {
        throw new AppError(401, ErrorCode.AUTH_UNAUTHORIZED, 'Vui lòng đăng nhập để đồng bộ giỏ hàng.');
      }
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      const items = await commerceRepository.syncUserCart(req.user.sub, rawItems);
      sendSuccess(res, { items });
    } catch (err) {
      next(err);
    }
  },
};
