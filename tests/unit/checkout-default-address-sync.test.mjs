import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Checkout Default Address Persistence & Auto-Hydration Sync', () => {
  it('TC-ADDR-01: CheckoutModal persists default address before PayPal payment, on capture, and via instant Save Address button', () => {
    const checkout = read('apps/web/src/features/ecommerce/CheckoutModal.tsx');

    assert.match(checkout, /const persistCheckoutAddressIfRequested = async/);
    assert.match(checkout, /const handleSaveAddressNow = async/);
    assert.match(checkout, /Lưu địa chỉ ngay/);
    // Persisted inside handleCreatePayPalServerOrder so exiting PayPal never loses the default address
    const createFn = checkout.slice(
      checkout.indexOf('const handleCreatePayPalServerOrder ='),
      checkout.indexOf('const handleApprovePayPalCapture =')
    );
    assert.match(createFn, /await persistCheckoutAddressIfRequested\(/);
    // Syncs phone, city, address to user profile as well
    assert.match(checkout, /updateUserProfile\(\{\s*phone: phone\.trim\(\),\s*city: city\.trim\(\),\s*address: address\.trim\(\)/);
  });

  it('TC-ADDR-02: CheckoutModal auto-hydrates late-arriving defaultAddress from settingsApi.getAll()', () => {
    const checkout = read('apps/web/src/features/ecommerce/CheckoutModal.tsx');
    assert.match(checkout, /\[isOpen, defaultAddress\?\.id, userAddresses\.length\]/);
    assert.match(checkout, /setSelectedAddressId\(defaultAddress\.id\)/);
  });

  it('TC-ADDR-03: userSettings addressSchema accepts valid short Vietnamese addresses (>=2 chars) without silent checkout rejection', () => {
    const ctrl = read('services/auth-service/src/modules/userSettings/userSettings.controller.ts');
    assert.match(ctrl, /detailedAddress: z\.string\(\)\.trim\(\)\.min\(2,/);
  });
});
