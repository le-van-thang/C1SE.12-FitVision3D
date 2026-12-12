import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeSubOrderShippingFee } from '../../services/commerce-service/src/modules/commerce/payout.helpers.ts';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Admin System Settings — Dynamic Policies, PayPal Escrow, 2FA Security & Maintenance Mode', () => {
  it('TC-ADMIN-SET-01: computeSubOrderShippingFee respects dynamic shipping fee and freeship threshold from platform_settings', () => {
    // Default behavior preserved (30k fee, 1M freeship)
    assert.equal(computeSubOrderShippingFee(500_000, 'member', null, false), 30_000);
    assert.equal(computeSubOrderShippingFee(1_000_000, 'member', null, false), 0);

    // Custom Admin policy: 25k standard fee, 500k freeship threshold
    const customPolicy = { standardShippingFeeVnd: 25_000, freeshipThresholdVnd: 500_000 };
    assert.equal(computeSubOrderShippingFee(450_000, 'member', null, false, customPolicy), 25_000);
    assert.equal(computeSubOrderShippingFee(500_000, 'member', null, false, customPolicy), 0);
    // Gold/VIP still free shipping regardless of subtotal
    assert.equal(computeSubOrderShippingFee(100_000, 'gold', null, false, customPolicy), 0);
    assert.equal(computeSubOrderShippingFee(100_000, 'vip', null, false, customPolicy), 0);
  });

  it('TC-ADMIN-SET-02: platform_settings migration & bootstrap stay aligned with develop (PayPal Escrow only, no VietQR/COD, Gold=5M)', () => {
    const mig = read('database/migrations/20261203_admin_system_settings.sql');
    const bootstrap = read('services/commerce-service/src/modules/commerce/commerce.bootstrap.ts');

    // PayPal Escrow columns exist; VietQR/COD legacy columns are absent
    assert.match(mig, /paypal_vnd_rate/);
    assert.match(mig, /paypal_platform_fee_rate/);
    assert.match(mig, /paypal_hold_days/);
    assert.doesNotMatch(mig, /enable_vietqr|enable_cod|bank_account_number/i);
    assert.match(mig, /tier_gold_min_spend BIGINT NOT NULL DEFAULT 5000000/);
    assert.match(bootstrap, /tier_gold_min_spend BIGINT NOT NULL DEFAULT 5000000/);

    // Strict schema isolation: auth_security_settings lives in auth schema
    assert.match(mig, /SET search_path TO auth, public;[\s\S]*CREATE TABLE IF NOT EXISTS auth_security_settings/);
  });

  it('TC-ADMIN-SET-03: commerce-service reads dynamic shipping, shop quota, VIP thresholds, and PayPal policy from platform_settings', () => {
    const orderRepo = read('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
    const payoutRepo = read('services/commerce-service/src/modules/commerce/repositories/payout.repository.ts');
    const memberRepo = read('services/commerce-service/src/modules/commerce/repositories/membership.repository.ts');
    const catalogRepo = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');

    assert.match(orderRepo, /standard_shipping_fee_vnd/);
    assert.match(orderRepo, /paypal_vnd_rate/);
    assert.match(payoutRepo, /getDynamicPayPalPolicy/);
    assert.match(memberRepo, /tier_silver_min_spend/);
    assert.match(catalogRepo, /shop_max_products_quota/);
  });

  it('TC-ADMIN-SET-04: auth-service enforces dynamic Admin 2FA (requiresAdmin2fa) and lockout limits with strict schema isolation', () => {
    const authService = read('services/auth-service/src/modules/auth/auth.service.ts');
    const authRoutes = read('services/auth-service/src/modules/auth/auth.routes.ts');
    const authRepo = read('services/auth-service/src/modules/auth/auth.repository.ts');

    assert.match(authRoutes, /\/admin\/security-settings', requireAuth, requireRole\('ADMIN'\)/);
    assert.match(authService, /securitySettings\.admin2faEnabled/);
    assert.match(authService, /requiresAdmin2fa: true as const/);
    assert.match(authService, /securitySettings\.maxFailedLoginAttempts/);
    assert.match(authService, /securitySettings\.lockoutDurationMinutes/);
    // Zero cross-schema SQL in auth-service
    assert.doesNotMatch(authRepo, /FROM\s+(?:commerce\.)?platform_settings/i);
  });

  it('TC-ADMIN-SET-05: AdminPortal separates SETTINGS tab from CMS and MaintenanceGate always preserves Admin access to /admin', () => {
    const adminPortal = read('apps/web/src/pages/AdminPortal.tsx');
    const settingsTab = read('apps/web/src/components/admin/AdminSettingsTab.tsx');
    const maintGate = read('apps/web/src/components/common/MaintenanceGate.tsx');
    const appSrc = read('apps/web/src/App.tsx');

    assert.match(adminPortal, /\| 'SETTINGS'/);
    assert.match(adminPortal, /<AdminSettingsTab/);
    assert.match(settingsTab, /authApi[\s\S]*\.getAdminSecuritySettings/);
    assert.match(settingsTab, /commerceApi\.saveSystemSettings/);
    assert.doesNotMatch(settingsTab, /enableVietQr|enableCod/i);
    assert.match(maintGate, /location\.pathname\.startsWith\('\/admin'\) \|\| userRole === 'admin'/);
    assert.match(appSrc, /<MaintenanceGate \/>/);
  });

  it('TC-ADMIN-SET-06: AI toggle uses verified ISO 8559-1 regression formula, syncs config pre-measure, and blocks AI at backend', () => {
    const aiService = read('apps/web/src/services/aiService.ts');
    const calc = read('apps/web/src/features/anthropometry/calculator.ts');
    const measCtrl = read('services/measurement-assistant-service/src/modules/measurements/measurements.controller.ts');
    const internalRoutes = read('services/commerce-service/src/modules/commerce/commerce.internal.routes.ts');

    assert.match(aiService, /syncPlatformConfigFromBackend/);
    assert.match(aiService, /!activeConfig\.aiMeasurementEnabled/);
    assert.match(aiService, /anthropometryCalculator\.estimateFromBiometrics\(/);
    assert.match(calc, /h \* 0\.54 \* bmiFactor/);
    assert.match(internalRoutes, /\/system-settings/);
    assert.match(measCtrl, /\/internal\/commerce\/system-settings/);
    assert.match(measCtrl, /ai_measurement_enabled === false/);
  });
});
