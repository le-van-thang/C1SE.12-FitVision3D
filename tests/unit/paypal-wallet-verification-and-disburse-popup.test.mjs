import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('PayPal Wallet Verification & Admin Pre-Disbursement Popup', () => {
  it('TC-WALLET-01: inspectPayPalWalletEmail flags missing, malformed, and placeholder sandbox emails while accepting real PayPal accounts', async () => {
    const { inspectPayPalWalletEmail } = await import(
      '../../services/commerce-service/src/modules/commerce/payout.helpers.ts'
    );

    const missing = inspectPayPalWalletEmail('', 'sandbox');
    assert.equal(missing.status, 'MISSING');
    assert.equal(missing.severity, 'error');
    assert.equal(missing.canDisburseSafely, false);

    const invalid = inspectPayPalWalletEmail('not-an-email', 'sandbox');
    assert.equal(invalid.status, 'INVALID_FORMAT');
    assert.equal(invalid.severity, 'error');
    assert.equal(invalid.canDisburseSafely, false);

    const fakeSeed = inspectPayPalWalletEmail('sb-shop1-milan@personal.example.com', 'sandbox');
    assert.equal(fakeSeed.status, 'PLACEHOLDER_UNVERIFIED');
    assert.equal(fakeSeed.severity, 'warning');
    assert.equal(fakeSeed.canDisburseSafely, false);

    const realSandbox = inspectPayPalWalletEmail('sb-0pyud53599658@business.example.com', 'sandbox');
    assert.equal(realSandbox.status, 'VALID');
    assert.equal(realSandbox.severity, 'ok');
    assert.equal(realSandbox.canDisburseSafely, true);

    const sandboxInLive = inspectPayPalWalletEmail('sb-0pyud53599658@business.example.com', 'live');
    assert.equal(sandboxInLive.status, 'PLACEHOLDER_UNVERIFIED');
    assert.equal(sandboxInLive.severity, 'error');
    assert.equal(sandboxInLive.canDisburseSafely, false);

    const realLive = inspectPayPalWalletEmail('finance@sartoriamilan.com', 'live');
    assert.equal(realLive.status, 'VALID');
    assert.equal(realLive.severity, 'ok');
    assert.equal(realLive.canDisburseSafely, true);
  });

  it('TC-WALLET-02: backend exposes verifyPlatformConnection and admin/shop wallet verification endpoints', () => {
    const paypalSvc = read('services/commerce-service/src/modules/commerce/paypal.service.ts');
    const routes = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const ctrl = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');

    assert.match(paypalSvc, /async verifyPlatformConnection\(/);
    // verifyPlatformConnection must NOT wipe global cachedToken (protects concurrent checkouts)
    const verifyFnSlice = paypalSvc.slice(
      paypalSvc.indexOf('async verifyPlatformConnection('),
      paypalSvc.indexOf('getPublicConfig(')
    );
    assert.doesNotMatch(verifyFnSlice, /cachedToken\s*=\s*null/);
    assert.match(routes, /\/admin\/paypal\/verify-wallets/);
    assert.match(routes, /\/shop\/paypal-account\/verify'.*shopWriteRateLimiter/);
    assert.match(ctrl, /async verifyAdminPayPalWallets\(/);
    assert.match(ctrl, /async verifyShopPayPalWallet\(/);
    assert.match(ctrl, /inspectPayPalWalletEmail\(/);
  });

  it('TC-WALLET-03: AdminSettingsTab & ShopPortal provide live PayPal wallet verification controls', () => {
    const api = read('apps/web/src/services/commerceApi.ts');
    const adminSettings = read('apps/web/src/components/admin/AdminSettingsTab.tsx');
    const shopPortal = read('apps/web/src/pages/ShopPortal.tsx');

    assert.match(api, /verifyAdminPayPalWallets\(/);
    assert.match(api, /verifyShopPayPalWallet\(/);

    assert.match(adminSettings, /Kiểm tra tài khoản ví PayPal/);
    assert.match(adminSettings, /commerceApi\.verifyAdminPayPalWallets\(\)/);
    assert.match(adminSettings, /fv3d_admin_skip_payout_wallet_confirm/);
    assert.match(adminSettings, /Bật lại thông báo/);

    assert.match(shopPortal, /Kiểm tra ví PayPal/);
    assert.match(shopPortal, /commerceApi\.verifyShopPayPalWallet\(/);
  });

  it('TC-WALLET-04: AdminPortal shows pre-disbursement wallet check popup with Do-Not-Show-Again checkbox persisted in localStorage', () => {
    const adminPortal = read('apps/web/src/pages/AdminPortal.tsx');

    assert.match(adminPortal, /ADMIN_SKIP_PAYOUT_WALLET_CONFIRM_KEY = 'fv3d_admin_skip_payout_wallet_confirm'/);
    assert.match(adminPortal, /dontShowDisburseWalletNotice/);
    assert.match(adminPortal, /Nhắc kiểm tra ví PayPal Quản trị viên/);
    assert.match(adminPortal, /Không hiển thị lại thông báo nhắc kiểm tra ví này cho các lần giải ngân sau/);
    assert.match(adminPortal, /localStorage\.setItem\(ADMIN_SKIP_PAYOUT_WALLET_CONFIRM_KEY, 'true'\)/);
    assert.match(adminPortal, /riskyRecipients/);
    assert.match(adminPortal, /Mở Cài đặt ví/);
  });
});
