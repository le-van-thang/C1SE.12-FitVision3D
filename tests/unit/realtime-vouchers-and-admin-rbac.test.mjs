import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calculateCouponDiscount } from '../../services/commerce-service/src/modules/commerce/payout.helpers.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Real-Time Vouchers & Admin RBAC Hardening', () => {
  it('TC-VOUCHER-01: calculateCouponDiscount honors percent, fixed, subtotal clamp, and maxDiscountAmount cap', () => {
    // 20% of 1,000,000 = 200,000 -> capped at 100,000
    assert.equal(calculateCouponDiscount(1_000_000, 'percent', 20, 100_000), 100_000);
    // 10% of 500,000 = 50,000 -> below cap 100,000
    assert.equal(calculateCouponDiscount(500_000, 'percent', 10, 100_000), 50_000);
    // No cap (null / undefined / 0) -> full percentage discount
    assert.equal(calculateCouponDiscount(1_000_000, 'percent', 20, null), 200_000);
    assert.equal(calculateCouponDiscount(1_000_000, 'percent', 20, 0), 200_000);
    // Percent > 100 clamped safely <= subtotal
    assert.equal(calculateCouponDiscount(300_000, 'percent', 150, null), 300_000);
    // Fixed discount clamped by subtotal and optional cap
    assert.equal(calculateCouponDiscount(200_000, 'fixed', 500_000, null), 200_000);
    assert.equal(calculateCouponDiscount(500_000, 'fixed', 150_000, 100_000), 100_000);
  });

  it('TC-VOUCHER-02: validateVoucherForCheckout requires auth for membership/FitPoints codes and checks window/limits/minOrder', () => {
    const repoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const orderSrc = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');

    assert.match(repoSrc, /OFFER_COST_MAP\[cleanCode\]\s*\|\|\s*cleanCode === 'FITSILVER5'/);
    assert.match(repoSrc, /if \(requiresMemberAuth && !params\.userId\)/);
    assert.match(repoSrc, /voucher\.starts_at/);
    assert.match(repoSrc, /voucher\.expires_at/);
    assert.match(repoSrc, /voucher\.usage_limit !== null && Number\(voucher\.used_count \|\| 0\) >= Number\(voucher\.usage_limit\)/);

    // Order creation locks voucher row FOR UPDATE, increments used_count, and restores on cancel
    assert.match(orderSrc, /FROM vouchers[\s\S]*FOR UPDATE/);
    assert.match(orderSrc, /SET used_count = COALESCE\(used_count, 0\) \+ 1/);
    assert.match(orderSrc, /SET used_count = GREATEST\(0, COALESCE\(used_count, 0\) - 1\)/);
  });

  it('TC-VOUCHER-03: createVoucher and updateVoucher reject NaN/negative values and invalid date ranges', () => {
    const ctrlSrc = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');
    const repoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');

    assert.match(ctrlSrc, /!Number\.isFinite\(parsedMin\) \|\| parsedMin < 0/);
    assert.match(ctrlSrc, /!Number\.isFinite\(parsedMax\) \|\| parsedMax <= 0/);
    assert.match(ctrlSrc, /!Number\.isFinite\(parsedLimit\) \|\| parsedLimit < 1/);
    assert.match(ctrlSrc, /new Date\(expiresAt\)\.getTime\(\) <= new Date\(startsAt\)\.getTime\(\)/);
    assert.match(repoSrc, /if \(startDate && endDate && endDate <= startDate\)/);
  });

  it('TC-RBAC-01: Admin moderateProduct forbids editing price/salePrice and only updates is_hidden', () => {
    const ctrlSrc = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');
    const repoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const uiSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');

    assert.match(ctrlSrc, /b\.price !== undefined \|\| b\.salePrice !== undefined \|\| b\.sale_price !== undefined/);
    assert.match(ctrlSrc, /403,\s*ErrorCode\.FORBIDDEN_INSUFFICIENT_PERMISSIONS/);
    assert.doesNotMatch(repoSrc, /async moderateProduct[\s\S]{0,350}sale_price/);
    assert.doesNotMatch(uiSrc, /commitPriceEdit/);
  });

  it('TC-SEC-MS-01: admin & measurement routes use live authGuard and auth-service hides test-auth.html in production', () => {
    const adminRoutes = read('services/commerce-service/src/modules/admin/admin.routes.ts');
    const measRoutes = read('services/measurement-assistant-service/src/modules/measurements/measurements.routes.ts');
    const authApp = read('services/auth-service/src/app.ts');

    assert.match(adminRoutes, /from '\.\.\/\.\.\/middlewares\/authGuard\.js'/);
    assert.match(measRoutes, /from '\.\.\/\.\.\/middlewares\/authGuard\.js'/);
    assert.match(authApp, /if \(!env\.isProduction\)\s*\{\s*app\.use\(express\.static/);
  });
});
