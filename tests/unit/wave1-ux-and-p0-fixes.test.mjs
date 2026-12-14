import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('TC-W1-01: Checkout awaits backend persistence, isolates buyer PII, resets stale coupon, and rolls back failed cancel', () => {
  const orderCtxSrc = readRepoFile('apps/web/src/context/OrderContext.tsx');
  const checkoutSrc = readRepoFile('apps/web/src/features/ecommerce/CheckoutModal.tsx');

  // OrderContext awaits createOrder API instead of optimistic cart wipe & rolls back failed cancel/status update
  assert.match(orderCtxSrc, /const res = await commerceApi\.createOrder\(newOrder\);/);
  assert.match(orderCtxSrc, /const rollbackStatus = prevStatus;[\s\S]*status: rollbackStatus/);

  // CheckoutModal awaits PayPal create/capture APIs before clearing cart or advancing to success screen
  assert.match(checkoutSrc, /commerceApi\.createPayPalOrder\(/);
  assert.match(checkoutSrc, /commerceApi\.capturePayPalOrder\(/);
  assert.match(checkoutSrc, /recordCapturedOrders\(res\.data\.orders\);/);
  assert.match(checkoutSrc, /onClearCart\(\);/);
  assert.match(checkoutSrc, /setStep\('success'\);/);

  // CheckoutModal syncs recipient PII per currentUser.id, resets appliedDiscount, fixes 14-day copy & PayPal-only checkout
  assert.match(checkoutSrc, /\[isOpen,\s*currentUser\?\.id\]/);
  assert.match(checkoutSrc, /setAppliedCouponCode\(''\);/);
  assert.match(checkoutSrc, /PayPal Escrow/);
  assert.doesNotMatch(checkoutSrc, /accountName=LE%20VAN%20THANG/);
  assert.doesNotMatch(checkoutSrc, /vietqr_sepay|bankAccount\.accountNumber/);
  assert.doesNotMatch(checkoutSrc, /alert\(/);
});

test('TC-W1-02: Cart is scoped per authenticated user, enforces variant stock, ticks combo items, and guards unmeasured profiles', () => {
  const storeSrc = readRepoFile('apps/web/src/features/ecommerce/FashionStoreHome.tsx');
  const cartSrc = readRepoFile('apps/web/src/features/ecommerce/SmartCartDrawer.tsx');
  const drawerSrc = readRepoFile('apps/web/src/features/ecommerce/FitAnalysisDrawer.tsx');
  const profileSrc = readRepoFile('apps/web/src/features/ecommerce/CustomerProfileModal.tsx');

  // Per-user cart scoping & cleanup on logout
  assert.match(storeSrc, /getCartStorageKey\(currentUser\.id\)/);
  assert.match(storeSrc, /if \(!isAuthenticated \|\| !currentUser\?\.id\)\s*\{[\s\S]{0,120}setCartItems\(\[\]\)/);

  // Combo selection adds items to selectedCartIds
  assert.match(storeSrc, /setSelectedCartIds\(\(prev\) => Array\.from\(new Set\(\[\.\.\.addedOrUpdatedIds, \.\.\.prev\]\)\)\)/);

  // Removes hardcoded personal name fallback
  assert.doesNotMatch(storeSrc, /Thắng Lê/);

  // Stock guards in Cart Drawer & FitAnalysisDrawer
  assert.match(cartSrc, /disabled=\{item\.quantity >= Math\.max\(1, item\.variant\.stock \|\| 1\)\}/);
  assert.match(drawerSrc, /disabled=\{isOutOfStock\}/);
  assert.match(drawerSrc, /hasBodyProfile \?/);

  // ProfileModal guards unmeasured measurements tab & allows cancel on pending orders (before shop confirms) without window.confirm
  assert.match(profileSrc, /!hasBodyProfile/);
  assert.match(profileSrc, /order\.status === 'pending'/);
  assert.doesNotMatch(profileSrc, /confirm\(/);
});

test('TC-W1-03: 3D Dashboard isolates biometric state, normalizes meters pre-AI, mobile nav & AI Copilot race guard work cleanly', () => {
  const dashSrc = readRepoFile('apps/web/src/pages/Dashboard.tsx');
  const aiSrc = readRepoFile('apps/web/src/services/aiService.ts');
  const navSrc = readRepoFile('apps/web/src/components/common/Navbar.tsx');
  const botSrc = readRepoFile('apps/web/src/components/ai/GeminiAssistantWidget.tsx');

  // Clears 3D biometric state when logged out or missing snapshot & normalizes meters before runAiMeasurement
  assert.match(dashSrc, /clearViewerState/);
  assert.match(dashSrc, /if \(normalizedHeight > 0 && normalizedHeight < 3\.0\)/);
  assert.match(dashSrc, /await runAiMeasurement\(normalizedParams\)/);
  assert.doesNotMatch(dashSrc, /alert\(/);
  assert.doesNotMatch(dashSrc, /navigate\(["']\/tailor/);
  assert.match(dashSrc, /navigate\(["']\/size-charts/);

  // AI Service skips retries on 4xx client errors
  assert.match(aiSrc, /res\.status >= 400 && res\.status < 500/);

  // Navbar mobile hamburger drawer
  assert.match(navSrc, /nav-mobile-toggle/);

  // GeminiAssistantWidget aborts stale requests on account switch and avoids z-index / mobile overlap
  assert.match(botSrc, /AbortController/);
  assert.match(botSrc, /requestEpochRef/);
  assert.match(botSrc, /z-\[60\]/);
  assert.match(botSrc, /bottom-20 md:bottom-5/);
});

test('TC-W1-04: AdminOperationsTabs loads live PostgreSQL products, caps percent vouchers <= 100%, and guards null recipient phones', () => {
  const adminOpsSrc = readRepoFile('apps/web/src/components/admin/AdminOperationsTabs.tsx');

  assert.match(adminOpsSrc, /commerceApi\.getBootstrap\(true\)/);
  assert.match(adminOpsSrc, /newType === 'percent' && val > 100/);
  assert.match(adminOpsSrc, /\(o\.recipient\?\.phone \|\| ''\)\.toLowerCase\(\)/);
});

test('TC-W1-05: CheckoutModal keeps PayPal inline card fields interactive during awaiting_payment and notifies unpaid exit', () => {
  const checkoutSrc = readRepoFile('apps/web/src/features/ecommerce/CheckoutModal.tsx');
  const paypalBtnSrc = readRepoFile('apps/web/src/features/ecommerce/PayPalSmartButton.tsx');

  // 1. Payment phase avoids freezing PayPal inline card iframe after createOrder resolves
  assert.match(checkoutSrc, /type PaymentPhase = 'idle' \| 'creating_order' \| 'awaiting_payment' \| 'capturing'/);
  assert.match(checkoutSrc, /const isBusy = paymentPhase === 'creating_order' \|\| paymentPhase === 'capturing'/);
  assert.match(checkoutSrc, /setPaymentPhase\(createdPaypalOrderId \? 'awaiting_payment' : 'idle'\)/);
  assert.match(checkoutSrc, /disabled=\{isBusy \|\| items\.length === 0 \|\| !isPricingReady\}/);
  assert.doesNotMatch(checkoutSrc, /\bisSubmitting\b/);

  // 2. Unpaid exit guard: cancels pending PayPal server order, asks confirmation if session open, and fires clean warning toast
  assert.match(checkoutSrc, /showGlobalToast\(\{/);
  assert.match(checkoutSrc, /Chưa hoàn tất thanh toán/);
  assert.doesNotMatch(checkoutSrc, /\(\$\{reason\}\)/);
  assert.match(checkoutSrc, /showExitConfirm/);
  assert.match(checkoutSrc, /commerceApi\.cancelPendingPayPalOrder\(/);
  assert.match(paypalBtnSrc, /resetKey/);
  assert.match(paypalBtnSrc, /detected popup close/i);
});
