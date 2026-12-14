import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

class MockAppError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const MockErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  FORBIDDEN_INSUFFICIENT_PERMISSIONS: 'FORBIDDEN_INSUFFICIENT_PERMISSIONS',
};

function loadTierHelpers() {
  const src = read('services/commerce-service/src/modules/commerce/shopTier.helpers.ts');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const fakeRequire = (id) => {
    if (id === '@fitvision3d/service-kit') {
      return { AppError: MockAppError, ErrorCode: MockErrorCode };
    }
    throw new Error(`Unexpected import: ${id}`);
  };
  const fn = new Function('require', 'exports', 'module', transpiled);
  fn(fakeRequire, mod.exports, mod);
  return mod.exports;
}

const {
  evaluateShopTierAndProgress,
  resolveProductQuotaForTier,
  validateMallApplicationInput,
  assertAdminCanReviewMall,
} = loadTierHelpers();

describe('Shop 3-Tier Classification (REGULAR -> PREFERRED -> MALL) & Mall Governance', () => {
  it('TC-TIER-01: evaluateShopTierAndProgress requires all 5 real metrics for PREFERRED, demotes on high return rate, and prioritizes MALL', () => {
    // Only 1 review & 2 completed orders -> stays REGULAR (blocks old 1-review loophole)
    const earlyShop = evaluateShopTierAndProgress({
      isMall: false,
      completedOrdersCount: 2,
      totalTrackedOrdersCount: 2,
      issueOrdersCount: 0,
      avgRating: 5.0,
      totalReviews: 1,
      responseRatePct: 100,
    });
    assert.equal(earlyShop.tier, 'REGULAR');
    assert.equal(earlyShop.preferredProgress.completedOrders.met, false);
    assert.equal(earlyShop.preferredProgress.reviewsCount.met, false);

    // Meets all 5 criteria -> auto-graduates to PREFERRED
    const qualified = evaluateShopTierAndProgress({
      isMall: false,
      completedOrdersCount: 5,
      totalTrackedOrdersCount: 10,
      issueOrdersCount: 1, // 10% <= 10%
      avgRating: 4.8,
      totalReviews: 4,
      responseRatePct: 90,
    });
    assert.equal(qualified.tier, 'PREFERRED');
    assert.equal(qualified.preferredProgress.metCount, 5);

    // Issue rate > 10% -> demoted back to REGULAR
    const highReturns = evaluateShopTierAndProgress({
      isMall: false,
      completedOrdersCount: 10,
      totalTrackedOrdersCount: 10,
      issueOrdersCount: 2, // 20% > 10%
      avgRating: 4.9,
      totalReviews: 8,
      responseRatePct: 100,
    });
    assert.equal(highReturns.tier, 'REGULAR');
    assert.equal(highReturns.issueRatePct, 20);
    assert.equal(highReturns.preferredProgress.issueRatePct.met, false);

    // Verified Mall shop -> MALL
    const mallShop = evaluateShopTierAndProgress({
      isMall: true,
      completedOrdersCount: 1,
      totalTrackedOrdersCount: 1,
      issueOrdersCount: 0,
      avgRating: 0,
      totalReviews: 0,
      responseRatePct: 0,
    });
    assert.equal(mallShop.tier, 'MALL');
  });

  it('TC-TIER-02: resolveProductQuotaForTier scales product limits cleanly by tier (50 / 100 / 200)', () => {
    assert.equal(resolveProductQuotaForTier(50, 'REGULAR'), 50);
    assert.equal(resolveProductQuotaForTier(50, 'PREFERRED'), 100);
    assert.equal(resolveProductQuotaForTier(50, 'MALL'), 200);
  });

  it('TC-TIER-03: validateMallApplicationInput enforces APPROVED shop, PayPal payout email, valid MST/license URL, and commitment', () => {
    const validShop = {
      status: 'APPROVED',
      is_mall: false,
      mall_application_status: 'NONE',
      paypal_payout_email: 'shop@paypal.com',
    };
    const validPayload = {
      businessName: 'Cong ty TNHH FitVision Atelier',
      taxCode: '0401234567',
      licenseUrl: 'https://example.com/gpkd.pdf',
      commitmentAccepted: true,
    };

    const cleaned = validateMallApplicationInput(validShop, validPayload);
    assert.equal(cleaned.taxCode, '0401234567');

    // Missing PayPal payout email -> 400
    assert.throws(
      () => validateMallApplicationInput({ ...validShop, paypal_payout_email: '' }, validPayload),
      (err) => err.statusCode === 400 && /PayPal/.test(err.message)
    );

    // Duplicate PENDING_MALL -> 400
    assert.throws(
      () => validateMallApplicationInput({ ...validShop, mall_application_status: 'PENDING_MALL' }, validPayload),
      (err) => err.statusCode === 400
    );

    // Invalid tax code -> 400
    assert.throws(
      () => validateMallApplicationInput(validShop, { ...validPayload, taxCode: '123' }),
      (err) => err.statusCode === 400
    );

    // Missing commitment -> 400
    assert.throws(
      () => validateMallApplicationInput(validShop, { ...validPayload, commitmentAccepted: false }),
      (err) => err.statusCode === 400
    );
  });

  it('TC-TIER-04: assertAdminCanReviewMall enforces PENDING_MALL for approve/reject, is_mall for revoke, and >= 5 char reason', () => {
    assert.doesNotThrow(() =>
      assertAdminCanReviewMall({ status: 'APPROVED', is_mall: false, mall_application_status: 'PENDING_MALL' }, 'APPROVE')
    );
    assert.throws(
      () => assertAdminCanReviewMall({ status: 'APPROVED', is_mall: false, mall_application_status: 'NONE' }, 'APPROVE'),
      (err) => err.statusCode === 400
    );
    assert.throws(
      () => assertAdminCanReviewMall({ status: 'APPROVED', is_mall: false, mall_application_status: 'PENDING_MALL' }, 'REJECT', 'no'),
      (err) => err.statusCode === 400
    );
    assert.doesNotThrow(() =>
      assertAdminCanReviewMall({ status: 'APPROVED', is_mall: true, mall_application_status: 'APPROVED' }, 'REVOKE', 'Vi phạm hàng giả')
    );
    assert.throws(
      () => assertAdminCanReviewMall({ status: 'APPROVED', is_mall: false, mall_application_status: 'NONE' }, 'REVOKE', 'Vi phạm hàng giả'),
      (err) => err.statusCode === 400
    );
  });

  it('TC-TIER-05: DB migration, commerce.bootstrap.ts, and docker-compose.yml stay synchronized for Mall governance columns', () => {
    const mig = read('database/migrations/20261212_shop_tier_and_mall_governance.sql');
    const bootstrap = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');
    const compose = read('infra/docker-compose.yml');

    assert.match(mig, /ADD COLUMN IF NOT EXISTS mall_application_status/);
    assert.match(mig, /ADD COLUMN IF NOT EXISTS mall_tax_code/);
    assert.match(bootstrap, /ADD COLUMN IF NOT EXISTS mall_application_status VARCHAR\(25\)/);
    assert.match(compose, /13_shop_tier_and_mall_governance\.sql:ro/);
  });

  it('TC-TIER-06: Backend routes/repositories and all 3 role UIs (Shop, Admin, User Storefront) are synchronized end-to-end', () => {
    const routesSrc = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const shopRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const catalogRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const adminPortalSrc = read('apps/web/src/pages/AdminPortal.tsx');
    const storeHomeSrc = read('apps/web/src/features/ecommerce/FashionStoreHome.tsx');

    // Backend endpoints & product Mall sync
    assert.match(routesSrc, /\/shop\/mall-application/);
    assert.match(routesSrc, /\/admin\/mall-applications/);
    assert.match(routesSrc, /\/admin\/shops\/:shopId\/mall-review/);
    assert.match(shopRepoSrc, /UPDATE products\s+SET is_mall = \$2/);
    assert.match(catalogRepoSrc, /resolveProductQuotaForTier\(baseQuota,\s*shopReputation\.tier\)/);
    assert.match(catalogRepoSrc, /shop_tier: resolvedTier/);

    // Shop UI: tier roadmap + Mall application form
    assert.match(shopPortalSrc, /submitShopMallApplication/);
    assert.match(shopPortalSrc, /Hạng Gian Hàng & Lộ Trình Thăng Hạng/);

    // Admin UI: Mall review queue + Approve/Reject/Revoke actions
    assert.match(adminPortalSrc, /getAdminMallApplications/);
    assert.match(adminPortalSrc, /Thẩm Định Hồ Sơ FitVision Mall/);
    assert.match(adminPortalSrc, /Thu hồi nhãn Mall/);

    // Customer Storefront UI: Preferred Shop badge + Preferred Shop filter
    assert.match(storeHomeSrc, /Chỉ xem Shop Yêu Thích/);
    assert.match(storeHomeSrc, /product\.shop_tier === 'PREFERRED'/);
  });

  it('TC-TIER-07: Product quota stays synchronized between platform_settings.shop_max_products_quota, ShopPortal UI, and VI/EN i18n (no hardcoded 50 cap)', () => {
    const shopRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/shop.repository.ts');
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const viI18n = JSON.parse(read('apps/web/src/i18n/vi.json'));
    const enI18n = JSON.parse(read('apps/web/src/i18n/en.json'));

    // Backend reads the real column name from platform_settings
    assert.match(shopRepoSrc, /COALESCE\(shop_max_products_quota,\s*50\)/);
    assert.doesNotMatch(shopRepoSrc, /max_products_per_shop/);

    // Frontend derives dynamic tier quota and never hardcodes 50 on sidebar, KPI, or submit guard
    assert.match(shopPortalSrc, /const effectiveProductQuota = reputation\?\.productQuota \?\? \(shop\?\.is_mall \? 200 : 50\);/);
    assert.doesNotMatch(shopPortalSrc, /if \(products\.length >= 50\)/);
    assert.doesNotMatch(shopPortalSrc, /\{products\.length\}\/50/);
    assert.match(shopPortalSrc, /if \(products\.length >= effectiveProductQuota\)/);
    assert.match(shopPortalSrc, /\{products\.length\}\/\{effectiveProductQuota\}/);
    assert.match(shopPortalSrc, /t\('shopPortal\.kpiProductsSub'\)\.replace\('\{quota\}',\s*String\(effectiveProductQuota\)\)/);

    // i18n parity for dynamic {quota} placeholder
    assert.match(viI18n.shopPortal.kpiProductsSub, /\{quota\}/);
    assert.match(enI18n.shopPortal.kpiProductsSub, /\{quota\}/);
    assert.match(viI18n.shopPortalW2.maxProductsTitle, /\{quota\}/);
    assert.match(enI18n.shopPortalW2.maxProductsTitle, /\{quota\}/);
  });
});
