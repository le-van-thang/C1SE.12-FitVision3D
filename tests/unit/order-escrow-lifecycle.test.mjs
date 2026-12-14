import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertAdminCanCompleteRefund,
  assertBuyerCanConfirmDelivery,
  assertBuyerCanRequestReturn,
  assertEscrowOrderTransition,
  assertShopCanReviewReturn,
} from '../../services/commerce-service/src/modules/commerce/orderLifecycle.helpers.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Strict 3-Party Escrow Order Lifecycle, Dual-Proof Completion & Return/Refund Flow', () => {
  it('TC-ESCROW-01: SHOP_OWNER requires trackingCode to ship and CANNOT self-complete or cancel after shipping', () => {
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'SHOP_OWNER',
        currentStatus: 'pending',
        nextStatus: 'confirmed',
        paymentStatus: 'paid',
      })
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
      (err) => err?.statusCode === 400 && /Mã vận đơn/i.test(err.message)
    );
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'SHOP_OWNER',
        currentStatus: 'confirmed',
        nextStatus: 'shipping',
        paymentStatus: 'paid',
        trackingCode: 'GHN-88990011',
      })
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'SHOP_OWNER',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'GHN-88990011',
          buyerConfirmedAt: new Date().toISOString(),
        }),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'SHOP_OWNER',
          currentStatus: 'shipping',
          nextStatus: 'cancelled',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403
    );
  });

  it('TC-ESCROW-02: USER can only cancel while pending (before Shop confirms) and uses confirm-delivery / request-return on shipping', () => {
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'USER',
        currentStatus: 'pending',
        nextStatus: 'cancelled',
        paymentStatus: 'paid',
      })
    );
    // Once Shop confirmed, User cannot arbitrarily cancel via status PATCH
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'USER',
          currentStatus: 'confirmed',
          nextStatus: 'cancelled',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403
    );
    // Buyer confirms delivery via dedicated endpoint helper
    assert.doesNotThrow(() =>
      assertBuyerCanConfirmDelivery({
        status: 'shipping',
        tracking_code: 'GHN-12345',
        return_status: 'NONE',
      })
    );
    assert.throws(
      () =>
        assertBuyerCanConfirmDelivery({
          status: 'shipping',
          tracking_code: 'GHN-12345',
          return_status: 'REQUESTED',
        }),
      (err) => err?.statusCode === 400
    );
  });

  it('TC-ESCROW-03: ADMIN CANNOT complete an order without BOTH Shop trackingCode AND Buyer confirmation, and CANNOT arbitrarily cancel normal orders', () => {
    // Blocked: shipping -> completed WITHOUT buyerConfirmedAt
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'GHN-123',
          buyerConfirmedAt: null,
        }),
      (err) => err?.statusCode === 400 && /Đã nhận được hàng/i.test(err.message)
    );

    // Blocked: shipping -> completed WITHOUT trackingCode
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: null,
          buyerConfirmedAt: new Date().toISOString(),
        }),
      (err) => err?.statusCode === 400
    );

    // Blocked: shipping -> completed while return request is active
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'GHN-123',
          buyerConfirmedAt: new Date().toISOString(),
          returnStatus: 'REQUESTED',
        }),
      (err) => err?.statusCode === 400
    );

    // Allowed ONLY when BOTH trackingCode AND buyerConfirmedAt exist!
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'ADMIN',
        currentStatus: 'shipping',
        nextStatus: 'completed',
        paymentStatus: 'paid',
        existingTrackingCode: 'GHN-123',
        buyerConfirmedAt: new Date().toISOString(),
        returnStatus: 'NONE',
      })
    );

    // Blocked: Admin cannot arbitrarily cancel pending/confirmed/shipping orders without SHOP_APPROVED return
    for (const st of ['pending', 'confirmed', 'shipping']) {
      assert.throws(
        () =>
          assertEscrowOrderTransition({
            role: 'ADMIN',
            currentStatus: st,
            nextStatus: 'cancelled',
            paymentStatus: 'paid',
            returnStatus: 'NONE',
          }),
        (err) => err?.statusCode === 403
      );
    }

    // Blocked: Admin cannot perform Shop's confirm/ship steps
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'pending',
          nextStatus: 'confirmed',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403
    );

    // Terminal states are strictly immutable for all roles
    for (const role of ['ADMIN', 'SHOP_OWNER', 'USER']) {
      for (const terminal of ['completed', 'cancelled']) {
        assert.throws(
          () =>
            assertEscrowOrderTransition({
              role,
              currentStatus: terminal,
              nextStatus: terminal === 'completed' ? 'cancelled' : 'confirmed',
              paymentStatus: 'paid',
            }),
          (err) => err?.statusCode === 400
        );
      }
    }
  });

  it('TC-ESCROW-04: Return & Refund flow requires User request -> Shop approval -> Admin refund', () => {
    // User requests return with valid reason
    assert.doesNotThrow(() =>
      assertBuyerCanRequestReturn(
        { status: 'shipping', payment_status: 'paid', payout_status: 'PENDING_DELIVERY', return_status: 'NONE' },
        'Áo bị lỗi đường may ở vai'
      )
    );
    assert.throws(
      () =>
        assertBuyerCanRequestReturn(
          { status: 'shipping', payment_status: 'paid', payout_status: 'PENDING_DELIVERY', return_status: 'NONE' },
          'lỗi'
        ),
      (err) => err?.statusCode === 400
    );

    // Shop reviews return
    assert.equal(assertShopCanReviewReturn({ return_status: 'REQUESTED' }, 'APPROVE'), 'APPROVE');
    assert.equal(assertShopCanReviewReturn({ return_status: 'REQUESTED' }, 'REJECT'), 'REJECT');
    assert.throws(
      () => assertShopCanReviewReturn({ return_status: 'NONE' }, 'APPROVE'),
      (err) => err?.statusCode === 400
    );

    // Admin can ONLY refund when Shop approved return OR order was cancelled while paid
    assert.throws(
      () =>
        assertAdminCanCompleteRefund({
          status: 'shipping',
          payment_status: 'paid',
          payout_status: 'PENDING_DELIVERY',
          return_status: 'REQUESTED',
        }),
      (err) => err?.statusCode === 403
    );
    assert.doesNotThrow(() =>
      assertAdminCanCompleteRefund({
        status: 'shipping',
        payment_status: 'paid',
        payout_status: 'PENDING_DELIVERY',
        return_status: 'SHOP_APPROVED',
      })
    );
    assert.doesNotThrow(() =>
      assertAdminCanCompleteRefund({
        status: 'cancelled',
        payment_status: 'paid',
        payout_status: 'PENDING_DELIVERY',
        return_status: 'NONE',
      })
    );
  });

  it('TC-ESCROW-05: DB migration, bootstrap, and docker-compose stay synchronized for shipping proof & return columns', () => {
    const mig = read('database/migrations/20261212_order_escrow_delivery_proof.sql');
    const bootstrap = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');
    const compose = read('infra/docker-compose.yml');

    assert.match(mig, /ADD COLUMN IF NOT EXISTS tracking_code/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS buyer_confirmed_at/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS return_status/);
    assert.match(bootstrap, /ADD COLUMN IF NOT EXISTS return_status VARCHAR\(25\)/);
    assert.match(compose, /12_order_escrow_delivery_proof\.sql:ro/);
  });

  it('TC-ESCROW-06: frontend disables Admin completion until dual-proof is met, removes arbitrary Admin cancel, and wires return/refund UI', () => {
    const profileSrc = read('apps/web/src/features/ecommerce/CustomerProfileModal.tsx');
    const shopSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const adminOpsSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');
    const shopVoucherSrc = read('apps/web/src/components/shop/ShopVouchersTab.tsx');

    // Customer: cancel only on pending, confirm-delivery + request-return on shipping
    assert.match(profileSrc, /order\.status === 'pending' &&/);
    assert.match(profileSrc, /confirmDelivery\(order\.id\)/);
    assert.match(profileSrc, /requestReturn\(order\.id/);

    // Shop: review return approve/reject, no self-complete
    assert.match(shopSrc, /handleReviewOrderReturn\(order\.id,\s*'APPROVE'\)/);
    assert.doesNotMatch(shopSrc, /<option value="completed">/);

    // Admin: disabled completion button unless dual-proof met; NO arbitrary cancel button; refund button only when eligible
    assert.match(adminOpsSrc, /disabled=\{!canAdminConfirmCompletion\}/);
    assert.doesNotMatch(adminOpsSrc, /Hủy đơn \(Tranh chấp\)|Hủy & Hoàn tiền/);
    assert.match(adminOpsSrc, /confirmSubRefundBtn/);

    // Expired/depleted vouchers hide toggle buttons in both Admin & Shop
    assert.match(adminOpsSrc, /meta\.isExpired \|\| meta\.isDepleted[\s\S]*?Đã kết thúc/);
    assert.match(shopVoucherSrc, /meta\.isExpired \|\| meta\.isDepleted[\s\S]*?Đã kết thúc/);
  });

  it('TC-ESCROW-07: removes legacy COD wording and hides STK hoàn tiền on unpaid or already-refunded orders across Admin, Shop & Customer', () => {
    const viJson = read('apps/web/src/i18n/vi.json');
    const enJson = read('apps/web/src/i18n/en.json');
    const adminOpsSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');
    const shopSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const profileSrc = read('apps/web/src/features/ecommerce/CustomerProfileModal.tsx');

    // No COD wording for unpaid orders
    assert.doesNotMatch(viJson, /"paymentCodUnpaid":\s*"COD/);
    assert.doesNotMatch(enJson, /"paymentCodUnpaid":\s*"COD/);
    assert.match(viJson, /"paymentRefunded":\s*"Đã hoàn tiền"/);
    assert.match(enJson, /"paymentRefunded":\s*"Refunded"/);

    // Admin hides STK hoàn tiền when already refunded or unpaid cancelled, and shows refunded badge
    assert.match(adminOpsSrc, /const isRefunded = order\.payment_status === 'refunded' \|\| order\.return_status === 'REFUNDED';/);
    assert.match(adminOpsSrc, /const showRefundBank =\s*!isRefunded &&/);
    assert.match(adminOpsSrc, /✓ Đã hoàn tiền cho khách/);

    // Shop hides STK hoàn tiền when already refunded or unpaid cancelled, and shows professional FitVision 3D refunded badge
    assert.match(shopSrc, /!\(order\.payment_status === 'refunded' \|\| order\.return_status === 'REFUNDED'\) &&/);
    assert.match(shopSrc, /\(order\.status === 'cancelled' && order\.payment_status === 'paid'\)/);
    assert.match(shopSrc, /Hệ thống FitVision 3D đã hoàn tiền về tài khoản khách hàng/);
    assert.match(shopSrc, /recognizedNetRevenue/);
    assert.match(shopSrc, /escrowPendingStats/);
    assert.match(shopSrc, /grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4/);

    // Customer shows refunded payment badge
    assert.match(profileSrc, /order\.payment_status === 'refunded' \|\| order\.return_status === 'REFUNDED'/);
  });

  it('TC-ESCROW-08: buyer confirm/return uses ownership check (no role lockout), order items persist & hydrate image_url, and settings bank drops VietQR copy', () => {
    const routesSrc = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const orderRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    const shopRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const viJson = read('apps/web/src/i18n/vi.json');
    const enJson = read('apps/web/src/i18n/en.json');

    // Ownership-checked buyer actions work for any authenticated buyer (not locked out by requireRole('USER'))
    assert.match(routesSrc, /commerceRouter\.post\('\/orders\/:id\/confirm-delivery',\s*requireAuth,\s*commerceController\.confirmOrderDelivery\)/);
    assert.match(routesSrc, /commerceRouter\.post\('\/orders\/:id\/request-return',\s*requireAuth,\s*commerceController\.requestOrderReturn\)/);
    assert.match(orderRepoSrc, /if \(existing\.customer_id !== userId\)/);

    // Order items persist image_url on insert and hydrate missing image_url from products on read
    assert.match(orderRepoSrc, /export async function hydrateOrderItemsImages/);
    assert.match(orderRepoSrc, /SELECT id, name, image_url, price, sale_price/);
    assert.match(orderRepoSrc, /image_url: dbProd\.image_url \|\| item\?\.product\?\.image_url \|\| ''/);
    assert.match(shopRepoSrc, /hydrateOrderItemsImages\(orders\)/);

    // Settings refund bank section no longer references VietQR
    assert.doesNotMatch(viJson, /"policyTitle":\s*"Quy định hoàn tiền VietQR/);
    assert.doesNotMatch(enJson, /"policyTitle":\s*"Automatic VietQR refund/);
    assert.match(viJson, /"policyTitle":\s*"Quy định đối soát hoàn tiền về tài khoản ngân hàng"/);
    assert.match(enJson, /"policyTitle":\s*"Bank refund reconciliation policy"/);

    // ShopPortal sidebar replaces looping back-to-home link with public storefront preview
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    assert.doesNotMatch(shopPortalSrc, /shopPortal\.navBackHome/);
    assert.match(shopPortalSrc, /shop\.status === 'APPROVED' && \(shop\.brand_slug \|\| shop\.shop_name\)/);
  });

  it('TC-SIZE-01: Shop size chart supports all 6 sizes (XS-XXL), merges legacy 4-size specs, syncs to all products, and displays live specs to customers', () => {
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const fitDrawerSrc = read('apps/web/src/features/ecommerce/FitAnalysisDrawer.tsx');
    const shopRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const catalogRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');

    // ShopPortal has canonical 6-size defaults and merge helper
    assert.match(shopPortalSrc, /CANONICAL_SIZE_ORDER: SizeCode\[\] = \['XS', 'S', 'M', 'L', 'XL', 'XXL'\]/);
    assert.match(shopPortalSrc, /function mergeWithDefaultSizeSpecs/);
    assert.match(shopPortalSrc, /size: 'XS'/);
    assert.match(shopPortalSrc, /size: 'XXL'/);

    // Backend propagates sizeSpecs to all existing products on save and applies on create/update product
    assert.match(shopRepoSrc, /resolveShopSizeSpec\(nextSizeSpecs,\s*prod\.category,\s*v\.size_label/);
    assert.match(catalogRepoSrc, /resolveShopSizeSpec\(\s*shop\.size_specs/);

    // Customer FitAnalysisDrawer renders live variant specs & shop publication badge
    assert.match(fitDrawerSrc, /Công bố bởi \$\{product\.brand_name\}/);
    assert.match(fitDrawerSrc, /sv\.spec\.chest_cm/);
    assert.match(fitDrawerSrc, /sv\.spec\.waist_cm/);
    assert.match(fitDrawerSrc, /sv\.spec\.length_cm/);

    // i18n copy across vi.json and en.json reflects all 6 sizes (no stale 4-size S/M/L/XL copy)
    const viJson = read('apps/web/src/i18n/vi.json');
    const enJson = read('apps/web/src/i18n/en.json');
    assert.doesNotMatch(viJson, /\(S \/ M \/ L \/ XL\)|\(S, M, L, XL\)/);
    assert.doesNotMatch(enJson, /\(S \/ M \/ L \/ XL\)|\(S, M, L, XL\)/);
    assert.match(viJson, /XS \/ S \/ M \/ L \/ XL \/ XXL/);
    assert.match(enJson, /XS \/ S \/ M \/ L \/ XL \/ XXL/);
  });

  it('TC-REVIEW-01: restricts product reviews to buyers who confirmed delivery (BE + FE) and makes size guide interactive without fake AI star', () => {
    const catalogRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const fitDrawerSrc = read('apps/web/src/features/ecommerce/FitAnalysisDrawer.tsx');

    // Backend requires completed OR buyer_confirmed_at IS NOT NULL and excludes returned orders
    assert.match(catalogRepoSrc, /\(status = 'completed' OR buyer_confirmed_at IS NOT NULL\)/);
    assert.match(catalogRepoSrc, /COALESCE\(return_status, 'NONE'\) NOT IN \('REQUESTED', 'SHOP_APPROVED', 'REFUNDED'\)/);

    // Frontend hides fake AI star when !hasBodyProfile, allows clicking rows to select size, and gates review form
    assert.match(fitDrawerSrc, /const isRec = hasBodyProfile && sv\.size_label === fitResult\.recommended_size;/);
    assert.match(fitDrawerSrc, /onClick=\{\(\) => onSelectSize\(sv\)\}/);
    assert.match(fitDrawerSrc, /const hasVerifiedDelivery = userOrders\.some/);
    assert.match(fitDrawerSrc, /if \(!hasVerifiedDelivery\)/);
  });
});
