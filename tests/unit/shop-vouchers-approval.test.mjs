import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertVoucherApprovedAndActive,
  computeScopedVoucherSubtotal,
  resolveVoucherTargetGroupIndex,
} from '../../services/commerce-service/src/modules/commerce/voucher.helpers.ts';
import {
  getVoucherRuntimeMeta,
  validateVoucherFormInput,
} from '../../apps/web/src/utils/voucherDisplay.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Shop-Scoped Vouchers & Admin Approval Workflow (System-Wide Sync)', () => {
  it('TC-SHOP-VCH-01: assertVoucherApprovedAndActive blocks PENDING, REJECTED, and inactive vouchers', () => {
    assert.throws(
      () => assertVoucherApprovedAndActive({ code: 'SHOP10', is_active: false, approval_status: 'PENDING' }, 'SHOP10'),
      (err) => err?.statusCode === 400 && /chờ Quản trị viên duyệt/i.test(err.message)
    );
    assert.throws(
      () => assertVoucherApprovedAndActive({ code: 'SHOP10', is_active: true, approval_status: 'PENDING' }, 'SHOP10'),
      (err) => err?.statusCode === 400 && /chờ Quản trị viên duyệt/i.test(err.message)
    );
    assert.throws(
      () => assertVoucherApprovedAndActive({ code: 'SHOP10', is_active: false, approval_status: 'REJECTED' }, 'SHOP10'),
      (err) => err?.statusCode === 400 && /từ chối/i.test(err.message)
    );
    assert.throws(
      () => assertVoucherApprovedAndActive({ code: 'SHOP10', is_active: false, approval_status: 'APPROVED' }, 'SHOP10'),
      (err) => err?.statusCode === 400
    );
    assert.doesNotThrow(() =>
      assertVoucherApprovedAndActive({ code: 'SHOP10', is_active: true, approval_status: 'APPROVED' }, 'SHOP10')
    );
  });

  it('TC-SHOP-VCH-02: computeScopedVoucherSubtotal restricts shop voucher strictly to that shop items and allows platform vouchers on full cart', () => {
    const cartItems = [
      { shop_id: 'shop-a', brand_name: 'Shop A', quantity: 1, unit_price: 400_000, line_total: 400_000 },
      { shop_id: 'shop-b', brand_name: 'My Shop', quantity: 2, unit_price: 300_000, line_total: 600_000 },
    ];

    // Platform-wide voucher applies to full cart (1,000,000)
    const platformRes = computeScopedVoucherSubtotal(
      { code: 'FITVISION50', shop_id: null, shop_name: null },
      cartItems,
      1_000_000
    );
    assert.deepEqual(platformRes, { eligibleSubtotalVnd: 1_000_000, isShopScoped: false });

    // Shop B voucher applies ONLY to Shop B's 600,000 subtotal
    const shopBRes = computeScopedVoucherSubtotal(
      { code: 'MYSHOP50K', shop_id: 'shop-b', shop_name: 'My Shop' },
      cartItems,
      1_000_000
    );
    assert.deepEqual(shopBRes, { eligibleSubtotalVnd: 600_000, isShopScoped: true });

    // Shop C voucher is rejected when cart contains no Shop C items
    assert.throws(
      () =>
        computeScopedVoucherSubtotal(
          { code: 'SHOPC20', shop_id: 'shop-c', shop_name: 'Atelier C' },
          cartItems,
          1_000_000
        ),
      (err) => err?.statusCode === 400 && /Atelier C/.test(err.message)
    );
  });

  it('TC-SHOP-VCH-03: resolveVoucherTargetGroupIndex targets the exact issuing shop sub-order in multi-shop checkout', () => {
    const groups = [
      { shopId: 'shop-a', storeName: 'Shop A' },
      { shopId: 'shop-b', storeName: 'My Shop' },
    ];

    assert.equal(resolveVoucherTargetGroupIndex(groups, { code: 'PLATFORM', shop_id: null, shop_name: null }), 0);
    assert.equal(resolveVoucherTargetGroupIndex(groups, { code: 'MYSHOP50', shop_id: 'shop-b', shop_name: 'My Shop' }), 1);
    assert.throws(
      () => resolveVoucherTargetGroupIndex(groups, { code: 'OTHER10', shop_id: 'shop-z', shop_name: 'Other Shop' }),
      (err) => err?.statusCode === 400 && /Other Shop/.test(err.message)
    );
  });

  it('TC-SHOP-VCH-04: DB migration, commerce.bootstrap.ts, and docker-compose.yml stay synchronized', () => {
    const mig = read('database/migrations/20261212_shop_vouchers_approval.sql');
    const bootstrap = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');
    const compose = read('infra/docker-compose.yml');

    assert.match(mig, /ADD COLUMN IF NOT EXISTS shop_id UUID/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS approval_status VARCHAR\(20\) NOT NULL DEFAULT 'APPROVED'/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS rejection_reason TEXT/);
    assert.match(bootstrap, /ADD COLUMN IF NOT EXISTS shop_id UUID NULL/);
    assert.match(bootstrap, /ADD COLUMN IF NOT EXISTS approval_status VARCHAR\(20\) NOT NULL DEFAULT 'APPROVED'/);
    assert.match(compose, /11_shop_vouchers_approval\.sql:ro/);
  });

  it('TC-SHOP-VCH-05: backend routes, repository, and checkout enforce shop ownership, PENDING state, and Admin approval', () => {
    const routesSrc = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const repoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const orderRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');

    assert.match(routesSrc, /\/admin\/vouchers\/:code\/approve',\s*requireAuth,\s*requireRole\('ADMIN'\)/);
    assert.match(routesSrc, /\/admin\/vouchers\/:code\/reject',\s*requireAuth,\s*requireRole\('ADMIN'\)/);
    assert.match(routesSrc, /\/shop\/vouchers',\s*requireAuth,\s*requireRole\('SHOP_OWNER',\s*'ADMIN'\),\s*requireApprovedShop/);
    assert.match(repoSrc, /approvalStatus:\s*'PENDING'/);
    assert.match(repoSrc, /AND shop_id = \$2::uuid/);
    assert.match(orderRepoSrc, /assertVoucherApprovedAndActive\(voucher,\s*cleanCoupon\)/);
    assert.match(orderRepoSrc, /assertVoucherApprovedAndActive\(lockedVoucherRow,\s*cleanCoupon\)/);
    assert.match(orderRepoSrc, /priceCheckoutCart\(/);
  });

  it('TC-SHOP-VCH-06: frontend synchronizes Shop Vouchers tab, Admin approval controls, Checkout items validation, and Storefront scope badges', () => {
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const shopTabSrc = read('apps/web/src/components/shop/ShopVouchersTab.tsx');
    const adminOpsSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');
    const checkoutSrc = read('apps/web/src/features/ecommerce/CheckoutModal.tsx');
    const homeSrc = read('apps/web/src/features/ecommerce/FashionStoreHome.tsx');

    assert.match(shopPortalSrc, /<ShopVouchersTab/);
    assert.match(shopTabSrc, /commerceApi\.createShopVoucher/);
    assert.match(adminOpsSrc, /commerceApi\.approveVoucher/);
    assert.match(adminOpsSrc, /commerceApi\.rejectVoucher/);
    assert.match(checkoutSrc, /commerceApi\.validateVoucher\(\{[\s\S]*items:\s*items\.map/);
    assert.match(homeSrc, /v\.approvalStatus !== 'PENDING'\s*&&\s*v\.approvalStatus !== 'REJECTED'/);
    assert.match(shopTabSrc, /<VoucherMetaSummary/);
    assert.match(adminOpsSrc, /<VoucherMetaSummary/);
  });

  it('TC-SHOP-VCH-07: shared getVoucherRuntimeMeta computes expiry, depletion, usability, and formatted date/time consistently', () => {
    const now = new Date('2026-12-12T01:00:00.000Z').getTime();

    const validMeta = getVoucherRuntimeMeta(
      {
        code: 'MYSHOP50K',
        discount_type: 'fixed',
        discount_value: 50000,
        is_active: true,
        approval_status: 'APPROVED',
        expires_at: '2026-12-20T15:30:00.000Z',
        usage_limit: 10,
        used_count: 2,
      },
      'vi',
      now
    );
    assert.equal(validMeta.isExpired, false);
    assert.equal(validMeta.isDepleted, false);
    assert.equal(validMeta.isUsableNow, true);
    assert.ok(validMeta.expiresLabel && validMeta.expiresLabel.includes('2026'));

    const expiredMeta = getVoucherRuntimeMeta(
      {
        code: 'OLD10',
        discount_type: 'percent',
        discount_value: 10,
        is_active: true,
        approval_status: 'APPROVED',
        expires_at: '2026-12-01T00:00:00.000Z',
      },
      'vi',
      now
    );
    assert.equal(expiredMeta.isExpired, true);
    assert.equal(expiredMeta.isUsableNow, false);

    const depletedMeta = getVoucherRuntimeMeta(
      {
        code: 'FULL10',
        discount_type: 'fixed',
        discount_value: 20000,
        is_active: true,
        approval_status: 'APPROVED',
        usage_limit: 5,
        used_count: 5,
      },
      'vi',
      now
    );
    assert.equal(depletedMeta.isDepleted, true);
    assert.equal(depletedMeta.isUsableNow, false);
  });

  it('TC-SHOP-VCH-08: shared validateVoucherFormInput rejects past expiry dates and invalid percents', () => {
    const now = new Date('2026-12-12T01:00:00.000Z').getTime();

    const pastRes = validateVoucherFormInput(
      { code: 'PAST50', discountType: 'fixed', discountValue: 50000, expiresAt: '2026-12-01T10:00' },
      'vi',
      now
    );
    assert.equal(pastRes.ok, false);

    const over100 = validateVoucherFormInput(
      { code: 'BAD150', discountType: 'percent', discountValue: 150 },
      'vi',
      now
    );
    assert.equal(over100.ok, false);

    const validRes = validateVoucherFormInput(
      { code: 'shop20', discountType: 'percent', discountValue: 20, minOrder: 200000, maxDiscount: 50000, usageLimit: 10, expiresAt: '2026-12-31T23:59:00.000Z' },
      'vi',
      now
    );
    assert.equal(validRes.ok, true);
    if (validRes.ok) {
      assert.equal(validRes.cleanCode, 'SHOP20');
      assert.equal(validRes.maxDiscountAmount, 50000);
      assert.equal(validRes.usageLimit, 10);
      assert.ok(validRes.expiresAtIso);
    }
  });
});
