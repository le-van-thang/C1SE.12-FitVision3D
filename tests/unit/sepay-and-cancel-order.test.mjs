import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('TC-FLOW-01: PayPal Orders v2, Capture, Cancel Pending, and Webhook verification routes & services exist', () => {
  const routesSrc = readRepoFile('services/commerce-service/src/modules/commerce/commerce.routes.ts');
  const ctrlSrc = readRepoFile('services/commerce-service/src/modules/commerce/commerce.controller.ts');
  const paypalRepoSrc = readRepoFile('services/commerce-service/src/modules/commerce/repositories/paypal.repository.ts');
  const orderRepoSrc = readRepoFile('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');
  const sharedRepoSrc = readRepoFile('services/commerce-service/src/modules/commerce/repositories/commerce.shared.ts');
  const paypalSvcSrc = readRepoFile('services/commerce-service/src/modules/commerce/paypal.service.ts');

  assert.match(routesSrc, /get\(['"]\/paypal\/config['"]/);
  assert.match(routesSrc, /post\(['"]\/paypal\/create-order['"]/);
  assert.match(routesSrc, /post\(['"]\/paypal\/capture-order['"]/);
  assert.match(routesSrc, /post\(['"]\/paypal\/cancel-pending['"]/);
  assert.match(routesSrc, /post\(['"]\/paypal\/webhook['"]/);

  assert.match(ctrlSrc, /async createPayPalOrder\(/);
  assert.match(ctrlSrc, /async capturePayPalOrder\(/);
  assert.match(ctrlSrc, /async handlePayPalWebhook\(/);

  assert.match(orderRepoSrc, /async createPayPalCheckoutGroup\(/);
  assert.match(sharedRepoSrc, /item\?\.product_id \|\| item\?\.product\?\.id/);
  assert.match(sharedRepoSrc, /item\?\.size_label \|\| item\?\.variant\?\.size_label/);
  assert.match(orderRepoSrc, /FROM products WHERE id = ANY/);
  assert.match(paypalRepoSrc, /async finalizePayPalOrdersAsPaid\(/);
  assert.match(paypalRepoSrc, /async capturePayPalOrderForActor\(/);
  assert.match(paypalRepoSrc, /async cancelPendingPayPalGroup\(/);
  assert.match(paypalSvcSrc, /verifyWebhookSignature\(/);
  assert.match(paypalSvcSrc, /createBatchPayout\(/);
});

test('TC-FLOW-02: OrderContext uses PayPal capture recording & unpaid guard blocks premature shop fulfillment', () => {
  const orderCtxSrc = readRepoFile('apps/web/src/context/OrderContext.tsx');
  const checkoutSrc = readRepoFile('apps/web/src/features/ecommerce/CheckoutModal.tsx');
  const orderRepoSrc = readRepoFile('services/commerce-service/src/modules/commerce/repositories/order.repository.ts');

  assert.doesNotMatch(
    orderCtxSrc,
    /payment_method\s*===\s*['"]vietqr_sepay['"]\s*\?\s*['"]paid['"]/
  );
  assert.match(orderCtxSrc, /recordCapturedOrders/);
  assert.match(orderCtxSrc, /commerceApi\.updateOrderStatus\(orderId,\s*['"]cancelled['"]\)/);

  assert.match(checkoutSrc, /PayPalSmartButton/);
  assert.match(checkoutSrc, /commerceApi\.createPayPalOrder\(/);
  assert.match(checkoutSrc, /commerceApi\.capturePayPalOrder\(/);
  assert.match(checkoutSrc, /recordCapturedOrders\(/);
  assert.doesNotMatch(checkoutSrc, /vietqr_sepay|bankAccount/);

  // Backend blocks confirmed/shipping/completed when PayPal order is still unpaid
  const lifecycleSrc = readRepoFile('services/commerce-service/src/modules/commerce/orderLifecycle.helpers.ts');
  assert.match(orderRepoSrc + '\n' + lifecycleSrc, /Đơn hàng chưa hoàn tất thanh toán PayPal/);
});

test('TC-FLOW-03: Navbar exposes Shop Portal (/shop), Vite serves / to SPA, and legacy Bespoke TailorStudio feature is completely removed', () => {
  const navSrc = readRepoFile('apps/web/src/components/common/Navbar.tsx');
  const viteSrc = readRepoFile('apps/web/vite.config.ts');
  const shopSrc = readRepoFile('apps/web/src/pages/ShopPortal.tsx');
  const appSrc = readRepoFile('apps/web/src/App.tsx');
  const storeSrc = readRepoFile('apps/web/src/features/ecommerce/FashionStoreHome.tsx');

  assert.match(navSrc, /to="\/shop"/);
  assert.match(viteSrc, /\/landing/);
  assert.match(shopSrc, /handleUpdateOrderStatus/);
  assert.doesNotMatch(shopSrc, /\/tailor\?orderId=/);
  assert.doesNotMatch(appSrc, /TailorStudio|path="\/tailor"/);
  assert.doesNotMatch(storeSrc, /handleOrderBespoke3D/);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'apps', 'web', 'src', 'pages', 'TailorStudio.tsx')), false);
});
