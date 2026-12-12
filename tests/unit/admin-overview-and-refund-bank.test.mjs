import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { unwrapInternalEnvelope } from '../../packages/service-kit/dist/http.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Internal Envelope Unwrap, Order Refund Bank Modal & Admin Overview KPI Navigation', () => {
  it('TC-INT-01: unwrapInternalEnvelope preserves null data instead of returning the outer API envelope', () => {
    const nullEnvelope = {
      success: true,
      data: null,
      error: null,
      timestamp: '2026-12-11T16:00:00.000Z',
    };
    assert.equal(unwrapInternalEnvelope(nullEnvelope), null);
  });

  it('TC-INT-02: unwrapInternalEnvelope preserves falsy primitives (false, 0, empty string) and valid objects', () => {
    assert.equal(unwrapInternalEnvelope({ success: true, data: false }), false);
    assert.equal(unwrapInternalEnvelope({ success: true, data: 0 }), 0);
    assert.equal(unwrapInternalEnvelope({ success: true, data: '' }), '');

    const bank = {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '1023456789',
      accountHolderName: 'TEST CUSTOMER',
    };
    assert.deepEqual(unwrapInternalEnvelope({ success: true, data: bank }), bank);
    // Raw non-envelope payload falls through unchanged
    assert.deepEqual(unwrapInternalEnvelope({ ok: true }), { ok: true });
    assert.equal(unwrapInternalEnvelope(null), null);
  });

  it('TC-INT-03: callInternalService uses unwrapInternalEnvelope and OrderRefundBankModal validates accountNumber before showing linked card', () => {
    const httpSrc = read('packages/service-kit/src/http.ts');
    const modalSrc = read('apps/web/src/components/commerce/OrderRefundBankModal.tsx');

    assert.match(httpSrc, /return unwrapInternalEnvelope<T>\(json\);/);
    assert.doesNotMatch(httpSrc, /json\?\.data \?\? json/);
    assert.match(modalSrc, /typeof data\.refundBank\.accountNumber === 'string'/);
    assert.match(modalSrc, /data\.refundBank\.accountNumber\.trim\(\)\.length > 0/);
  });

  it('TC-ADMIN-KPI-01: Admin Overview Catalog & Promo KPI card routes products to CATALOG and vouchers to CMS', () => {
    const opsSrc = read('apps/web/src/components/admin/AdminOperationsTabs.tsx');

    assert.match(opsSrc, /onClick=\{\(\) => onNavigateTab\('CATALOG'\)\}[\s\S]*?kpiCatalogRatio/);
    assert.match(opsSrc, /onClick=\{\(\) => onNavigateTab\('CMS'\)\}[\s\S]*?kpiActiveVouchers/);
  });
});
