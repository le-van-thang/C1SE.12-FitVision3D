import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeOrderPayoutBreakdown,
  DEFAULT_PAYPAL_VND_RATE,
  parseLiveUsdVndRate,
} from '../../services/commerce-service/src/modules/commerce/payout.helpers.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Payout Transparency, Shop Overview Net Revenue & Live USD/VND Exchange Rate Sync', () => {
  it('TC-FX-01: parseLiveUsdVndRate parses valid live USD/VND payloads and rounds cleanly', () => {
    const res1 = parseLiveUsdVndRate({ rates: { VND: 25482.7 } }, 25400);
    assert.deepEqual(res1, { rateVnd: 25483, isFallback: false });

    const res2 = parseLiveUsdVndRate({ conversion_rates: { VND: 26100.2 } }, 25400);
    assert.deepEqual(res2, { rateVnd: 26100, isFallback: false });
  });

  it('TC-FX-02: parseLiveUsdVndRate falls back safely when payload is invalid, missing, or out of sanity bounds', () => {
    assert.deepEqual(parseLiveUsdVndRate(null, 25500), { rateVnd: 25500, isFallback: true });
    assert.deepEqual(parseLiveUsdVndRate({ rates: { VND: 500 } }, 25500), { rateVnd: 25500, isFallback: true });
    assert.deepEqual(parseLiveUsdVndRate({ rates: { VND: 999999 } }, 25500), { rateVnd: 25500, isFallback: true });
    assert.deepEqual(parseLiveUsdVndRate({ rates: { VND: 'NaN' } }, 25500), { rateVnd: 25500, isFallback: true });
    // Even if fallback itself is corrupted, clamps to DEFAULT_PAYPAL_VND_RATE
    assert.deepEqual(parseLiveUsdVndRate(null, -100), { rateVnd: DEFAULT_PAYPAL_VND_RATE, isFallback: true });
  });

  it('TC-FX-03: computeOrderPayoutBreakdown reconciles Gross = Net + PlatformFee + PayPalFee exactly', () => {
    const bd = computeOrderPayoutBreakdown(
      {
        id: 'FV3D-PAYOUT01',
        shop_id: 'shop-1',
        store_name: 'My Shop',
        total_amount: 1_000_000,
        exchange_rate_vnd: 25_400,
        paid_amount_usd: 39.37,
        paypal_fee_usd: 1.85,
        platform_fee_rate: 0.05,
      },
      25_400,
      0.05
    );

    assert.equal(bd.grossVnd, 1_000_000);
    assert.equal(bd.platformFeeVnd, 50_000);
    assert.equal(bd.paypalFeeVnd, 46_990);
    assert.equal(bd.netPayoutVnd, 903_010);
    assert.equal(bd.netPayoutVnd + bd.platformFeeVnd + bd.paypalFeeVnd, bd.grossVnd);
  });

  it('TC-FX-04: backend exposes ADMIN-only live exchange rate route and returns totalPayPalFeeVnd / paypalFeeVnd in admin payouts', () => {
    const routesSrc = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const ctrlSrc = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');
    const repoSrc = read('services/commerce-service/src/modules/commerce/repositories/payout.repository.ts');

    assert.match(
      routesSrc,
      /commerceRouter\.get\('\/admin\/exchange-rate\/live',\s*requireAuth,\s*requireRole\('ADMIN'\),\s*commerceController\.getLiveExchangeRate\)/
    );
    assert.match(ctrlSrc, /async getLiveExchangeRate/);
    assert.match(ctrlSrc, /fetchLiveUsdVndRate\(fallbackRate\)/);
    assert.match(repoSrc, /totalPayPalFeeVnd/);
    assert.match(repoSrc, /bucket\.paypalFeeVnd \+= bd\.paypalFeeVnd/);
  });

  it('TC-FX-05: frontend exposes Net revenue on Shop Overview, live FX sync button in AdminSettingsTab, and payout formula on Admin & Shop', () => {
    const shopPortalSrc = read('apps/web/src/pages/ShopPortal.tsx');
    const adminPortalSrc = read('apps/web/src/pages/AdminPortal.tsx');
    const settingsSrc = read('apps/web/src/components/admin/AdminSettingsTab.tsx');
    const apiSrc = read('apps/web/src/services/commerceApi.ts');

    // Shop Overview shows Net payout link to PAYOUTS tab
    assert.match(shopPortalSrc, /Doanh thu thực nhận \(Net\)/);
    assert.match(shopPortalSrc, /Đang ký quỹ \(chờ giao\):/);
    assert.match(shopPortalSrc, /payoutData\?\.orderLedgers/);
    // Transparent formula on both Shop & Admin PAYOUTS banners
    assert.match(shopPortalSrc, /Thực nhận Shop \(Net\) = Giá trị đơn \(Gross\)/);
    assert.match(adminPortalSrc, /Thực nhận Shop \(Net\) = Giá trị đơn \(Gross\)/);
    assert.match(adminPortalSrc, /row\.paypalFeeVnd/);
    assert.match(adminPortalSrc, /totalPayPalFeeVnd/);
    // Live FX sync button in AdminSettingsTab
    assert.match(apiSrc, /\/admin\/exchange-rate\/live/);
    assert.match(settingsSrc, /handleSyncLiveExchangeRate/);
    assert.match(settingsSrc, /commerceApi\.getLiveExchangeRate/);
  });

  it('TC-FX-06: dynamic platform_settings (paypal_vnd_rate, fee, holdDays) propagate to getAdminPayoutOverview, getBootstrap, getPayPalConfig, and AdminPortal state', () => {
    const payoutRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/payout.repository.ts');
    const ctrlSrc = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');
    const paypalSvcSrc = read('services/commerce-service/src/modules/commerce/paypal.service.ts');
    const adminPortalSrc = read('apps/web/src/pages/AdminPortal.tsx');

    // No bare paypalService.getPublicConfig() calls without dynamic overrides
    assert.doesNotMatch(payoutRepoSrc, /paypalService\.getPublicConfig\(\s*\)/);
    assert.doesNotMatch(ctrlSrc, /paypalService\.getPublicConfig\(\s*\)/);

    assert.match(payoutRepoSrc, /paypalService\.getPublicConfig\(adminPpPolicy\)/);
    assert.match(ctrlSrc, /paypal:\s*paypalService\.getPublicConfig\(settings as any\)/);
    assert.match(ctrlSrc, /sendSuccess\(res,\s*paypalService\.getPublicConfig\(settings as any\)\)/);
    assert.match(paypalSvcSrc, /overrides\?\.vndRate \?\? overrides\?\.paypal_vnd_rate/);

    // AdminPortal syncs payoutOverview immediately upon saving system settings
    assert.match(adminPortalSrc, /vndRate:\s*next\.paypalVndRate/);
    assert.match(adminPortalSrc, /commerceApi\.getAdminPayouts\(\)\.then/);
  });

  it('TC-FX-07: INSERT INTO shop_payouts uses distinct explicitly typed parameters ($1::uuid and $13::varchar) to prevent PostgreSQL 42P08', () => {
    const payoutRepoSrc = read('services/commerce-service/src/modules/commerce/repositories/payout.repository.ts');

    assert.match(payoutRepoSrc, /\$1::uuid,\s*\$2::uuid,\s*\$3,\s*\$4,\s*\$5::jsonb/);
    assert.match(payoutRepoSrc, /\$13::varchar,\s*NULL,\s*NULL,\s*'PROCESSING'::varchar,\s*\$14,\s*\$15::jsonb,\s*\$16::uuid/);
    assert.match(payoutRepoSrc, /entry\.item\.senderItemId/);
  });
});
