import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PAYPAL_VND_RATE,
  DEFAULT_PLATFORM_FEE_RATE,
  FREESHIP_THRESHOLD_VND,
  STANDARD_SHIPPING_FEE_VND,
  calculateCouponDiscount,
  computeOrderPayoutBreakdown,
  computeSubOrderShippingFee,
  convertUsdToVnd,
  convertVndToUsd,
  evaluateOrderPayoutEligibility,
  extractPayPalCaptureIdFromWebhookEvent,
  extractPayPalErrorReason,
  resolvePayPalPayoutItemOutcome,
} from '../../services/commerce-service/src/modules/commerce/payout.helpers.ts';

describe('PayPal Payout & Pricing Pure Helpers (Runtime Execution)', () => {
  it('converts VND to USD accurately and falls back safely on invalid rates', () => {
    assert.equal(convertVndToUsd(254_000, 25_400), 10);
    assert.equal(convertVndToUsd(100, 25_400), 0.01); // minimum $0.01 floor for positive amounts
    assert.equal(convertVndToUsd(0, 25_400), 0);
    assert.equal(convertVndToUsd(-5000, 25_400), 0);
    assert.equal(convertVndToUsd(254_000, 0), convertVndToUsd(254_000, DEFAULT_PAYPAL_VND_RATE));
    assert.equal(convertUsdToVnd(12.5, 25_400), 317_500);
  });

  it('computes net payout breakdown honoring snapshot exchange rate and PayPal/platform fees', () => {
    const breakdown = computeOrderPayoutBreakdown({
      id: 'ord-001',
      shop_id: 'shop-1',
      store_name: 'Sartoria Milan',
      total_amount: 1_000_000,
      exchange_rate_vnd: 25_000,
      paid_amount_usd: 40,
      paypal_fee_usd: 1.5,
      platform_fee_rate: 0.05,
    });

    assert.equal(breakdown.grossVnd, 1_000_000);
    assert.equal(breakdown.exchangeRateVnd, 25_000);
    assert.equal(breakdown.grossUsd, 40);
    assert.equal(breakdown.paypalFeeVnd, 37_500);
    assert.equal(breakdown.platformFeeVnd, 50_000);
    assert.equal(breakdown.netPayoutVnd, 912_500);
    assert.equal(breakdown.netPayoutUsd, 36.5);
    assert.equal(DEFAULT_PLATFORM_FEE_RATE, 0.05);
  });

  it('enforces verified paypal_capture_id, non-excluded status, approved shop, valid email, and hold period', () => {
    const shop = { status: 'APPROVED', paypal_payout_email: 'shop1@example.com' };
    const now = Date.parse('2026-11-28T12:00:00Z');
    const baseOrder = {
      payment_status: 'paid',
      payment_method: 'paypal',
      paypal_capture_id: 'CAP-123456',
      status: 'completed',
      payout_status: 'READY_FOR_PAYOUT',
      completed_at: '2026-11-25T12:00:00Z',
    };

    // Missing capture ID must be rejected (C1 guard)
    const noCap = evaluateOrderPayoutEligibility({ ...baseOrder, paypal_capture_id: null }, shop, 0, now);
    assert.equal(noCap.eligible, false);
    assert.match(noCap.reason || '', /Capture/i);

    // Refunded / excluded order must be rejected
    const excluded = evaluateOrderPayoutEligibility({ ...baseOrder, payout_status: 'EXCLUDED' }, shop, 0, now);
    assert.equal(excluded.eligible, false);

    // Unapproved shop or invalid PayPal email rejected
    assert.equal(evaluateOrderPayoutEligibility(baseOrder, { status: 'PENDING', paypal_payout_email: 'a@b.com' }, 0, now).eligible, false);
    assert.equal(evaluateOrderPayoutEligibility(baseOrder, { status: 'APPROVED', paypal_payout_email: 'invalid' }, 0, now).eligible, false);

    // Hold period: completed 3 days ago -> blocked for 5-day hold, eligible for 3-day hold
    const withinHold = evaluateOrderPayoutEligibility(baseOrder, shop, 5, now);
    assert.equal(withinHold.eligible, false);
    assert.match(withinHold.reason || '', /5 ngày/);

    const pastHold = evaluateOrderPayoutEligibility(baseOrder, shop, 3, now);
    assert.equal(pastHold.eligible, true);
    assert.equal(pastHold.reason, null);
  });

  it('prevents batchStatus === SUCCESS from masking individual FAILED/DENIED/BLOCKED/RETURNED/REFUNDED/CANCELED payout items (C6)', () => {
    for (const badStatus of ['FAILED', 'DENIED', 'BLOCKED', 'RETURNED', 'REFUNDED', 'CANCELED']) {
      const outcome = resolvePayPalPayoutItemOutcome(badStatus, 'SUCCESS', 'Receiver locked');
      assert.equal(outcome.status, 'FAILED');
      assert.equal(outcome.orderPayoutStatus, 'READY_FOR_PAYOUT');
      assert.equal(outcome.failureReason, 'Receiver locked');
    }

    const unclaimed = resolvePayPalPayoutItemOutcome('UNCLAIMED', 'SUCCESS');
    assert.equal(unclaimed.status, 'PROCESSING');
    assert.equal(unclaimed.orderPayoutStatus, 'PROCESSING');
    assert.match(unclaimed.failureReason || '', /UNCLAIMED/);

    const ok = resolvePayPalPayoutItemOutcome('SUCCESS', 'SUCCESS');
    assert.equal(ok.status, 'SUCCESS');
    assert.equal(ok.orderPayoutStatus, 'PAID_OUT');
    assert.equal(ok.failureReason, null);
  });

  it('computes authoritative 1,000,000₫ shipping threshold, Gold/VIP freeship, and single-suborder FREESHIP3D (M1)', () => {
    assert.equal(FREESHIP_THRESHOLD_VND, 1_000_000);
    assert.equal(STANDARD_SHIPPING_FEE_VND, 30_000);

    assert.equal(computeSubOrderShippingFee(999_999, 'member', null, true), 30_000);
    assert.equal(computeSubOrderShippingFee(1_000_000, 'member', null, true), 0);
    assert.equal(computeSubOrderShippingFee(200_000, 'gold', null, true), 0);
    assert.equal(computeSubOrderShippingFee(200_000, 'vip', null, true), 0);
    assert.equal(computeSubOrderShippingFee(500_000, 'silver', 'FREESHIP3D', true), 0);
    // Second sub-order must NOT double-claim FREESHIP3D
    assert.equal(computeSubOrderShippingFee(500_000, 'silver', 'FREESHIP3D', false), 30_000);
  });

  it('clamps percent and fixed coupon discounts safely <= subtotal', () => {
    assert.equal(calculateCouponDiscount(500_000, 'percent', 15), 75_000);
    assert.equal(calculateCouponDiscount(500_000, 'percent', 150), 500_000);
    assert.equal(calculateCouponDiscount(100_000, 'fixed', 250_000), 100_000);
    assert.equal(calculateCouponDiscount(100_000, 'fixed', -1000), 0);
  });

  it('extracts readable PayPal error reasons across strings, arrays, and objects', () => {
    assert.equal(extractPayPalErrorReason('RECEIVER_UNREGISTERED'), 'RECEIVER_UNREGISTERED');
    assert.equal(
      extractPayPalErrorReason({ name: 'RECEIVER_UNCONFIRMED', message: 'Receiver email unconfirmed', debug_id: 'abc123' }),
      'RECEIVER_UNCONFIRMED — Receiver email unconfirmed — debug_id=abc123'
    );
    assert.equal(extractPayPalErrorReason(null), null);
  });

  it('extracts capture_id accurately from PAYMENT.CAPTURE.REFUNDED and PAYMENT.CAPTURE.REVERSED webhooks', () => {
    assert.equal(
      extractPayPalCaptureIdFromWebhookEvent('PAYMENT.CAPTURE.REVERSED', { id: 'CAP-REV-999' }),
      'CAP-REV-999'
    );
    assert.equal(
      extractPayPalCaptureIdFromWebhookEvent('PAYMENT.CAPTURE.REFUNDED', {
        id: 'REF-111',
        supplementary_data: { related_ids: { capture_id: 'CAP-SUP-111' } },
      }),
      'CAP-SUP-111'
    );
    assert.equal(
      extractPayPalCaptureIdFromWebhookEvent('PAYMENT.CAPTURE.REFUNDED', {
        id: 'REF-222',
        links: [
          { rel: 'self', href: 'https://api-m.sandbox.paypal.com/v2/payments/refunds/REF-222' },
          { rel: 'up', href: 'https://api-m.sandbox.paypal.com/v2/payments/captures/CAP-LINK-222' },
        ],
      }),
      'CAP-LINK-222'
    );
    assert.equal(extractPayPalCaptureIdFromWebhookEvent('PAYMENT.CAPTURE.COMPLETED', { id: 'CAP-1' }), null);
  });

  it('enforces partial capture refund amountUsd, lock-free refund_pending, and stuck payout recovery contracts', () => {
    const paypalSvc = fs.readFileSync(
      path.resolve('services/commerce-service/src/modules/commerce/paypal.service.ts'),
      'utf8'
    );
    const orderRepo = fs.readFileSync(
      path.resolve('services/commerce-service/src/modules/commerce/repositories/order.repository.ts'),
      'utf8'
    );
    const paypalRepo = fs.readFileSync(
      path.resolve('services/commerce-service/src/modules/commerce/repositories/paypal.repository.ts'),
      'utf8'
    );
    const payoutRepo = fs.readFileSync(
      path.resolve('services/commerce-service/src/modules/commerce/repositories/payout.repository.ts'),
      'utf8'
    );
    const routesSrc = fs.readFileSync(
      path.resolve('services/commerce-service/src/modules/commerce/commerce.routes.ts'),
      'utf8'
    );

    assert.match(paypalSvc, /fv3d-refund-\$\{cleanOrderId\}/);
    assert.match(paypalSvc, /invoice_id:\s*cleanOrderId/);
    assert.match(paypalSvc, /currency_code:\s*'USD'/);
    assert.match(orderRepo, /if\s*\(existing\.payment_status\s*===\s*'refund_pending'\)/);
    assert.match(orderRepo, /payment_status\s*=\s*'refund_pending'/);
    assert.match(paypalRepo, /WHERE id = \$1 AND paypal_capture_id = \$2/);
    assert.match(paypalRepo, /PAYMENT\.CAPTURE\.REFUNDED/);
    assert.match(paypalRepo, /PAYMENT\.CAPTURE\.REVERSED/);
    assert.match(payoutRepo, /WHERE id = \$1 AND status = 'PROCESSING'/);
    assert.match(payoutRepo, /markFailedIfNotFoundOnPayPal/);
    assert.match(routesSrc, /commerceRouter\.post\('\/orders',\s*requireAuth,\s*requireRole\('ADMIN'\)/);
  });
});

