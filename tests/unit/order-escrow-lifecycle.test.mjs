import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertEscrowOrderTransition } from '../../services/commerce-service/src/modules/commerce/orderLifecycle.helpers.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Escrow-Safe 3-Role Order Lifecycle & Expired Voucher UI Cleanup', () => {
  it('TC-ESCROW-01: SHOP_OWNER requires trackingCode to ship and CANNOT self-complete or cancel after shipping', () => {
    // Valid: pending -> confirmed
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'SHOP_OWNER',
        currentStatus: 'pending',
        nextStatus: 'confirmed',
        paymentStatus: 'paid',
      })
    );

    // Blocked: confirmed -> shipping WITHOUT trackingCode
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

    // Valid: confirmed -> shipping WITH trackingCode
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'SHOP_OWNER',
        currentStatus: 'confirmed',
        nextStatus: 'shipping',
        paymentStatus: 'paid',
        trackingCode: 'GHN-88990011',
      })
    );

    // Blocked: Shop CANNOT self-complete (prevents escrow fraud!)
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'SHOP_OWNER',
          currentStatus: 'shipping',
          nextStatus: 'completed',
          paymentStatus: 'paid',
          existingTrackingCode: 'GHN-88990011',
        }),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );

    // Blocked: Shop CANNOT cancel once already shipping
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

  it('TC-ESCROW-02: USER can cancel before shipping and confirm delivery (shipping -> completed), but cannot forge shop steps', () => {
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'USER',
        currentStatus: 'pending',
        nextStatus: 'cancelled',
        paymentStatus: 'paid',
      })
    );
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'USER',
        currentStatus: 'shipping',
        nextStatus: 'completed',
        paymentStatus: 'paid',
        existingTrackingCode: 'GHN-88990011',
      })
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'USER',
          currentStatus: 'pending',
          nextStatus: 'confirmed',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'USER',
          currentStatus: 'shipping',
          nextStatus: 'cancelled',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403
    );
  });

  it('TC-ESCROW-03: ADMIN only confirms completion on shipping or cancels disputes (blocked from Shop confirm/ship steps), and terminal states are immutable for ALL roles', () => {
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'ADMIN',
        currentStatus: 'shipping',
        nextStatus: 'completed',
        paymentStatus: 'paid',
      })
    );
    assert.doesNotThrow(() =>
      assertEscrowOrderTransition({
        role: 'ADMIN',
        currentStatus: 'confirmed',
        nextStatus: 'cancelled',
        paymentStatus: 'paid',
      })
    );
    // Admin must NOT perform Shop's operational confirm / ship steps
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'pending',
          nextStatus: 'confirmed',
          paymentStatus: 'paid',
        }),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );
    assert.throws(
      () =>
        assertEscrowOrderTransition({
          role: 'ADMIN',
          currentStatus: 'confirmed',
          nextStatus: 'shipping',
          paymentStatus: 'paid',
          trackingCode: 'GHN-123',
        }),
      (err) => err?.statusCode === 403 && err?.code === 'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
    );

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

  it('TC-ESCROW-04: unpaid orders cannot transition to confirmed, shipping, or completed', () => {
    for (const nextStatus of ['confirmed', 'shipping', 'completed']) {
      assert.throws(
        () =>
          assertEscrowOrderTransition({
            role: 'ADMIN',
            currentStatus: nextStatus === 'confirmed' ? 'pending' : nextStatus === 'shipping' ? 'confirmed' : 'shipping',
            nextStatus,
            paymentStatus: 'unpaid',
            trackingCode: 'GHN-123',
          }),
        (err) => err?.statusCode === 400
      );
    }
  });

  it('TC-ESCROW-05: DB migration, bootstrap, and docker-compose stay synchronized for shipping proof columns', () => {
    const mig = read('database/migrations/20261212_order_escrow_delivery_proof.sql');
    const bootstrap = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');
    const compose = read('infra/docker-compose.yml');

    assert.match(mig, /ADD COLUMN IF NOT EXISTS shipping_carrier/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS tracking_code/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS buyer_confirmed_at/);
    assert.match(bootstrap, /ADD COLUMN IF NOT EXISTS tracking_code VARCHAR\(100\)/);
    assert.match(compose, /12_order_escrow_delivery_proof\.sql:ro/);
  });

  it('TC-ESCROW-06: frontend synchronizes buyer delivery confirmation, shop tracking proof, admin terminal lock, conditional STK button, and expired voucher cleanup', () => {
    const profileSrc = read('apps/web/src/features/ecommerce/CustomerProfileModal.tsx');
    const shopSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const adminOpsSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');
    const shopVoucherSrc = read('apps/web/src/components/shop/ShopVouchersTab.tsx');

    // Buyer confirm delivery button
    assert.match(profileSrc, /confirmDelivery\(order\.id\)/);
    assert.match(profileSrc, /Đã nhận được hàng/);

    // Shop requires tracking code on shipping & has no self-complete option
    assert.match(shopSrc, /trackingCode: trackingInput\.trim\(\)/);
    assert.match(shopSrc, /Chờ khách nhận hàng/);
    assert.doesNotMatch(shopSrc, /<option value="completed">/);

    // Admin only confirms completion on shipping or cancels disputes, awaits result before toast, and conditionally renders STK hoàn tiền
    assert.match(adminOpsSrc, /✓ Xác nhận hoàn thành/);
    assert.match(adminOpsSrc, /Chờ Shop xử lý/);
    assert.match(adminOpsSrc, /const res = await onUpdateStatus\(order\.id,\s*'completed'\)/);
    assert.match(adminOpsSrc, /order\.status === 'cancelled' \|\|[\s\S]*?STK hoàn tiền/);

    // Expired/depleted vouchers hide toggle buttons in both Admin & Shop
    assert.match(adminOpsSrc, /meta\.isExpired \|\| meta\.isDepleted[\s\S]*?Đã kết thúc/);
    assert.match(shopVoucherSrc, /meta\.isExpired \|\| meta\.isDepleted[\s\S]*?Đã kết thúc/);
  });
});
