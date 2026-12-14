/**
 * ============================================================================
 * FITVISION 3D — COMPREHENSIVE CROSS-ROLE (USER <-> SHOP <-> ADMIN) AUDIT SUITE
 * ============================================================================
 * Purpose:
 *   Adversarial unit test suite covering 24 real-world interaction scenarios
 *   across USER, SHOP_OWNER, and ADMIN roles.
 *   - Passing tests confirm existing security/business-logic guards work.
 *   - Failing tests expose REAL, VERIFIED DEFECTS currently present in the
 *     codebase (with exact file paths & failure details).
 *
 * Run:
 *   node --test tests/audit/cross-role-interaction-audit.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertAdminCanModifyUserStatus,
  assertAdminCanModifyUserRole,
} from '../../services/commerce-service/dist/modules/admin/admin.rbac.js';
import {
  assertEscrowOrderTransition,
  assertBuyerCanConfirmDelivery,
  assertBuyerCanRequestReturn,
  assertShopCanReviewReturn,
} from '../../services/commerce-service/dist/modules/commerce/orderLifecycle.helpers.js';
import {
  evaluateShopTierAndProgress,
  resolveProductQuotaForTier,
  validateMallApplicationInput,
  assertAdminCanReviewMall,
} from '../../services/commerce-service/dist/modules/commerce/shopTier.helpers.js';
import {
  assertVoucherApprovedAndActive,
  computeScopedVoucherSubtotal,
} from '../../services/commerce-service/dist/modules/commerce/voucher.helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Domain 1: Auth, RBAC & Account Lifecycle (Admin <-> Shop <-> User)', () => {
  it('SC-01 [GUARD]: Admin cannot lock themselves or lock/demote another Admin', () => {
    assert.throws(
      () => assertAdminCanModifyUserStatus({ id: 'adm-1', role: 'ADMIN', status: 'ACTIVE' }, 'LOCKED', 'adm-1'),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => assertAdminCanModifyUserStatus({ id: 'adm-2', role: 'ADMIN', status: 'ACTIVE' }, 'LOCKED', 'adm-1'),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () => assertAdminCanModifyUserRole({ id: 'adm-2', role: 'ADMIN', status: 'ACTIVE' }, 'USER', 'adm-1'),
      (err) => err.statusCode === 403
    );
  });

  it('SC-02 [GUARD]: Admin can lock/unlock USER and SHOP_OWNER accounts via RBAC helper', () => {
    assert.doesNotThrow(() =>
      assertAdminCanModifyUserStatus({ id: 'usr-1', role: 'USER', status: 'ACTIVE' }, 'LOCKED', 'adm-1')
    );
    assert.doesNotThrow(() =>
      assertAdminCanModifyUserStatus({ id: 'shp-1', role: 'SHOP_OWNER', status: 'ACTIVE' }, 'LOCKED', 'adm-1')
    );
  });

  it('SC-03 [GUARD]: Checkout blocks orders from SUSPENDED, PENDING, or VACATION shops', () => {
    const orderRepo = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    assert.match(orderRepo, /ownerShop\.status === 'SUSPENDED'/);
    assert.match(orderRepo, /ownerShop\.status !== 'APPROVED'/);
    assert.match(orderRepo, /ownerShop\.operational_mode === 'VACATION'/);
  });

  it('SC-04 [DEFECT-01 HIGH]: Checkout must block SHOP_OWNER from buying their own shop products (anti self-dealing / tier farming)', () => {
    const orderRepo = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    const checkoutSlice = orderRepo.slice(
      orderRepo.indexOf('async insertValidatedSubOrder'),
      orderRepo.indexOf('async createOrder(')
    );
    // Expected: insertValidatedSubOrder fetches owner_id from shops and rejects self-purchase
    assert.match(
      checkoutSlice,
      /owner_id/,
      'BUG: insertValidatedSubOrder() never selects shop owner_id or blocks customer_id === owner_id; a SHOP_OWNER can buy their own products to farm PREFERRED tier & 5-star reviews!'
    );
  });

  it('SC-05 [DEFECT-04 HIGH]: Locking/banning a SHOP_OWNER in Admin must suspend their commerce.shops storefront', () => {
    const adminService = read('services/commerce-service/src/modules/admin/admin.service.ts');
    // Expected: when Admin sets a SHOP_OWNER status to LOCKED or BANNED, commerce.shops is also suspended
    // so customers cannot pay PayPal for products of a locked shop owner who cannot log in to ship.
    assert.match(
      adminService,
      /updateUserStatus[\s\S]{0,1200}(SUSPENDED|suspendShop|shops)/,
      'BUG: admin.service.ts updateUserStatus only locks auth.users and never suspends commerce.shops; customers can still order from a LOCKED shop owner!'
    );
  });
});

describe('Domain 2: Order Escrow Lifecycle & Return/Refund Policy (User <-> Shop <-> Admin)', () => {
  it('SC-06 [GUARD]: Shop cannot force order to completed directly and must provide tracking code to ship', () => {
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'SHOP_OWNER',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'VNPOST123',
        }),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'SHOP_OWNER',
          currentStatus: 'confirmed',
          nextStatus: 'shipping',
          paymentStatus: 'paid',
          trackingCode: '',
        }),
      (err) => err.statusCode === 400
    );
  });

  it('SC-07 [GUARD]: Admin cannot arbitrarily complete an order without BOTH tracking code AND buyer confirmation', () => {
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'VNPOST123',
          buyerConfirmedAt: null,
        }),
      (err) => err.statusCode === 400
    );
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'ADMIN',
        currentStatus: 'shipping',
        nextStatus: 'completed',
        paymentStatus: 'paid',
        existingTrackingCode: 'VNPOST123',
        buyerConfirmedAt: new Date().toISOString(),
      })
    );
  });

  it('SC-08 [DEFECT-02 HIGH]: Buyer return request must enforce platform_settings.return_window_days (14-day return policy)', () => {
    const orderRepo = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    const lifecycleSrc = read('services/commerce-service/src/modules/commerce/orderLifecycle.helpers.ts');
    const combined = `${orderRepo}\n${lifecycleSrc}`;
    assert.match(
      combined,
      /return_window_days/,
      'BUG: buyerRequestOrderReturn & assertBuyerCanRequestReturn NEVER check platform_settings.return_window_days; buyers can request returns 60+ days after delivery!'
    );
  });

  it('SC-09 [GUARD]: Buyer cannot confirm delivery while a return request is active, and Shop can only review REQUESTED returns', () => {
    assert.throws(
      () =>
        assertBuyerCanConfirmDelivery({
          status: 'shipping',
          tracking_code: 'GHN999',
          return_status: 'REQUESTED',
        }),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => assertShopCanReviewReturn({ return_status: 'NONE' }, 'APPROVE'),
      (err) => err.statusCode === 400
    );
    assert.doesNotThrow(() => assertShopCanReviewReturn({ return_status: 'REQUESTED' }, 'APPROVE'));
  });

  it('SC-10 [GUARD]: Buyer cannot request return after funds are already PAID_OUT or with short reason', () => {
    assert.throws(
      () =>
        assertBuyerCanRequestReturn(
          { status: 'completed', payment_status: 'paid', payout_status: 'PAID_OUT', return_status: 'NONE' },
          'Áo bị rách đường chỉ'
        ),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () =>
        assertBuyerCanRequestReturn(
          { status: 'shipping', payment_status: 'paid', payout_status: 'PENDING_DELIVERY', return_status: 'NONE' },
          'lỗi'
        ),
      (err) => err.statusCode === 400
    );
  });
});

describe('Domain 3: Platform Settings & Governance Enforcement (Admin <-> All Roles)', () => {
  it('SC-11 [GUARD]: Admin dynamic shipping fee, freeship, and AI measurement toggle are wired in backend', () => {
    const catalogRepo = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const measCtrl = read('services/measurement-assistant-service/src/modules/measurements/measurements.controller.ts');
    assert.match(catalogRepo, /standard_shipping_fee_vnd/);
    assert.match(catalogRepo, /freeship_threshold_vnd/);
    assert.match(measCtrl, /ai_measurement_enabled/);
  });

  it('SC-12 [DEFECT-03 HIGH]: Backend API must enforce maintenance_mode so non-Admin API requests cannot bypass Frontend MaintenanceGate', () => {
    const commerceRoutes = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const guardSrc = read('services/commerce-service/src/middlewares/maintenanceGuard.ts');
    assert.match(commerceRoutes, /enforceMaintenanceMode/);
    assert.match(guardSrc, /maintenance_mode/);
  });
});

describe('Domain 4: Shop Vouchers, Combos & Verified Reviews (Shop <-> Admin <-> User)', () => {
  it('SC-13 [GUARD]: Pending or rejected Shop vouchers cannot be redeemed by customers', () => {
    assert.throws(
      () => assertVoucherApprovedAndActive({ is_active: true, approval_status: 'PENDING' }, 'SHOP20'),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => assertVoucherApprovedAndActive({ is_active: true, approval_status: 'REJECTED' }, 'SHOP20'),
      (err) => err.statusCode === 400
    );
    assert.doesNotThrow(() =>
      assertVoucherApprovedAndActive({ is_active: true, approval_status: 'APPROVED' }, 'SHOP20')
    );
  });

  it('SC-14 [GUARD]: Shop-scoped voucher only discounts items from its issuing shop in multi-shop carts', () => {
    const res = computeScopedVoucherSubtotal(
      { code: 'MILAN50', shop_id: 'shop-A', shop_name: 'Sartoria Milan' },
      [
        { shop_id: 'shop-A', brand_name: 'Sartoria Milan', unit_price: 500000, quantity: 1 },
        { shop_id: 'shop-B', brand_name: 'Nordic Thread', unit_price: 800000, quantity: 1 },
      ],
      1300000
    );
    assert.equal(res.eligibleSubtotalVnd, 500000);
    assert.equal(res.isShopScoped, true);
  });

  it('SC-15 [GUARD]: Voucher redemption uses SELECT ... FOR UPDATE to prevent concurrent usage_limit over-redemption', () => {
    const orderRepo = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    assert.match(orderRepo, /FROM vouchers[\s\S]{0,120}FOR UPDATE/);
  });

  it('SC-16 [GUARD]: Shop cannot edit discount value of an already-approved voucher (only toggle active/storefront)', () => {
    const catalogRepo = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    assert.match(
      catalogRepo,
      /async updateShopVoucher\([\s\S]{0,200}patch:\s*\{\s*is_active\?:\s*boolean;\s*show_on_storefront\?:\s*boolean\s*\}/
    );
  });

  it('SC-17 [GUARD]: Reviews require verified delivered purchase, block duplicate reviews, and block cross-shop reply IDOR', () => {
    const catalogRepo = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    assert.match(catalogRepo, /status = 'completed' OR buyer_confirmed_at IS NOT NULL/);
    assert.match(catalogRepo, /Bạn đã đánh giá sản phẩm này rồi/);
    assert.match(catalogRepo, /Bạn không có quyền phản hồi đánh giá thuộc sản phẩm của cửa hàng khác/);
  });
});

describe('Domain 5: Shop Tiers (REGULAR -> PREFERRED -> MALL), Quota & Mall Governance', () => {
  it('SC-18 [DEFECT-05 MEDIUM]: AdminPortal must render base64 data:image/... GPKD license in an in-page modal (not target=_blank blocked by Chrome/Edge)', () => {
    const adminPortal = read('apps/web/src/pages/AdminPortal.tsx');
    // validateMallApplicationInput allows data:image/...;base64,...
    // Chrome/Edge blocks top-level navigation to data: URLs in <a target="_blank">.
    assert.match(
      adminPortal,
      /m\.mall_license_url\.startsWith\('data:image\/'\)/,
      'BUG: AdminPortal.tsx must detect data:image/ URLs and preview them in an in-page modal instead of <a target="_blank">!'
    );
    assert.match(adminPortal, /setPreviewLicenseModal/);
  });

  it('SC-19 [GUARD]: Shop tier evaluation & dynamic quota scaling (50 / 100 / 200) work accurately across all 3 tiers', () => {
    const reg = evaluateShopTierAndProgress({
      isMall: false,
      completedOrdersCount: 3,
      totalTrackedOrdersCount: 3,
      issueOrdersCount: 0,
      avgRating: 5.0,
      totalReviews: 2,
      responseRatePct: 100,
    });
    assert.equal(reg.tier, 'REGULAR');
    assert.equal(resolveProductQuotaForTier(50, reg.tier), 50);

    const pref = evaluateShopTierAndProgress({
      isMall: false,
      completedOrdersCount: 12,
      totalTrackedOrdersCount: 12,
      issueOrdersCount: 0,
      avgRating: 4.8,
      totalReviews: 6,
      responseRatePct: 92,
    });
    assert.equal(pref.tier, 'PREFERRED');
    assert.equal(resolveProductQuotaForTier(50, pref.tier), 100);

    assert.equal(resolveProductQuotaForTier(50, 'MALL'), 200);
  });

  it('SC-20 [GUARD]: Mall application enforces APPROVED shop, PayPal linked, valid MST, and Admin review requires PENDING_MALL', () => {
    assert.throws(
      () =>
        validateMallApplicationInput(
          { status: 'APPROVED', is_mall: false, mall_application_status: 'NONE', paypal_payout_email: '' },
          {
            businessName: 'Công ty TNHH Test',
            taxCode: '0101234567',
            licenseUrl: 'https://example.com/gpkd.png',
            commitmentAccepted: true,
          }
        ),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => assertAdminCanReviewMall({ status: 'APPROVED', is_mall: false, mall_application_status: 'NONE' }, 'APPROVE'),
      (err) => err.statusCode === 400
    );
  });

  it('SC-21 [DEFECT-06 MEDIUM]: listPublicStores should batch reputation queries instead of N+1 SQL queries per shop', () => {
    const shopRepo = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const hasNPlusOne = /Promise\.all\(\s*shops\.map\([\s\S]{0,160}computeShopReputation\(/.test(shopRepo);
    assert.equal(
      hasNPlusOne,
      false,
      'BUG: shop.repository.ts listPublicStores() runs computeShopReputation() per shop (4 SQL queries * N shops = N+1 bottleneck on every homepage /bootstrap load)!'
    );
  });
});

describe('Domain 6: 3-Role AI Chatbot Isolation & Admin UX Consistency', () => {
  it('SC-22 [GUARD]: AI Chatbot routes enforce strict role isolation (Shop bot = SHOP_OWNER only, Admin bot = ADMIN only)', () => {
    const aiRoutes = read('services/measurement-assistant-service/src/modules/ai/ai.routes.ts');
    const shopBot = read('services/measurement-assistant-service/src/modules/ai/bots/shop.bot.ts');
    const adminBot = read('services/measurement-assistant-service/src/modules/ai/bots/admin.bot.ts');
    assert.match(aiRoutes, /checkBotAccess\(bot,\s*req\.user\)/);
    assert.match(shopBot, /SHOP_OWNER/);
    assert.match(adminBot, /ADMIN/);
  });

  it('SC-23 [GUARD]: Shop & Admin AI bots keep prompt safety guardrails and read-only advisory mode', () => {
    const shopBot = read('services/measurement-assistant-service/src/modules/ai/bots/shop.bot.ts');
    const adminBot = read('services/measurement-assistant-service/src/modules/ai/bots/admin.bot.ts');
    assert.match(shopBot, /sanitize|promptSafety|buildSafeDataBlock|wrapUntrustedData|AI_GLOBAL_GUARDRAILS/);
    assert.match(adminBot, /sanitize|promptSafety|buildSafeDataBlock|wrapUntrustedData|AI_GLOBAL_GUARDRAILS/);
  });

  it('SC-24 [DEFECT-07 LOW/MEDIUM]: AdminPortal Mall review actions should use accessible modal UI instead of browser window.prompt()', () => {
    const adminPortal = read('apps/web/src/pages/AdminPortal.tsx');
    const usesWindowPrompt = /window\.prompt\(/.test(adminPortal);
    assert.equal(
      usesWindowPrompt,
      false,
      'BUG: AdminPortal.tsx uses native window.prompt() for Mall reject/revoke reasons and voucher rejection (hardcoded Vietnamese, poor UX, blocked in embedded webviews)!'
    );
  });
});
