import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRateLimiter } from '../../packages/service-kit/dist/rateLimiter.js';
import { anthropometryCalculator } from '../../apps/web/src/features/anthropometry/calculator.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createMockRes() {
  const headers = new Map();
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    setHeader(name, value) {
      headers.set(name.toLowerCase(), String(value));
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
}

describe('Anti-Spam Rate Limiter & Concurrency Protection', () => {
  it('TC-BF-01: createRateLimiter allows up to maxAttempts, returns 429 on overflow, and honors x-test-suite & skip', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;

    try {
      const limiter = createRateLimiter({
        windowMs: 60,
        maxAttempts: 2,
        bucket: 'unit-test-rl',
        directJsonResponse: true,
        skip: (req) => req.path === '/health',
      });

      const makeReq = (overrides = {}) => ({
        ip: '203.0.113.10',
        path: '/api/v1/auth/login',
        baseUrl: '',
        headers: {},
        ...overrides,
      });

      // 1st attempt -> passes, remaining = 1
      const res1 = createMockRes();
      let next1Err = 'not-called';
      await limiter(makeReq(), res1, (err) => {
        next1Err = err ?? null;
      });
      assert.equal(next1Err, null);
      assert.equal(res1.headers.get('x-ratelimit-remaining'), '1');

      // 2nd attempt -> passes, remaining = 0
      const res2 = createMockRes();
      let next2Err = 'not-called';
      await limiter(makeReq(), res2, (err) => {
        next2Err = err ?? null;
      });
      assert.equal(next2Err, null);
      assert.equal(res2.headers.get('x-ratelimit-remaining'), '0');

      // 3rd attempt -> blocked with 429 + Retry-After
      const res3 = createMockRes();
      let next3Called = false;
      await limiter(makeReq(), res3, () => {
        next3Called = true;
      });
      assert.equal(next3Called, false);
      assert.equal(res3.statusCode, 429);
      assert.equal(res3.body?.success, false);
      assert.ok(Number(res3.headers.get('retry-after')) >= 1);

      // Whitelisted / skipped path still passes cleanly
      const resSkip = createMockRes();
      let nextSkipErr = 'not-called';
      await limiter(makeReq({ path: '/health' }), resSkip, (err) => {
        nextSkipErr = err ?? null;
      });
      assert.equal(nextSkipErr, null);

      // x-test-suite bypass header works in non-production environments
      const resBypass = createMockRes();
      let nextBypassErr = 'not-called';
      await limiter(makeReq({ headers: { 'x-test-suite': 'true' } }), resBypass, (err) => {
        nextBypassErr = err ?? null;
      });
      assert.equal(nextBypassErr, null);

      // x-test-suite bypass MUST NOT work in production
      process.env.NODE_ENV = 'production';
      const resProdBypass = createMockRes();
      let prodBypassNextCalled = false;
      await limiter(makeReq({ headers: { 'x-test-suite': 'true' } }), resProdBypass, () => {
        prodBypassNextCalled = true;
      });
      assert.equal(prodBypassNextCalled, false);
      assert.equal(resProdBypass.statusCode, 429);
      process.env.NODE_ENV = 'development';

      // Wait for sliding window to expire -> quota resets
      await new Promise((r) => setTimeout(r, 75));
      const resReset = createMockRes();
      let nextResetErr = 'not-called';
      await limiter(makeReq(), resReset, (err) => {
        nextResetErr = err ?? null;
      });
      assert.equal(nextResetErr, null);
      assert.equal(resReset.headers.get('x-ratelimit-remaining'), '1');
    } finally {
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('TC-BF-02: Gateway, Auth, Commerce, and Measurement routes wire anti-spam rate limiters & AI concurrency guard', () => {
    const gatewayApp = readRel('services/api-gateway/src/app.ts');
    assert.ok(gatewayApp.includes('globalGatewayRateLimiter'));
    assert.ok(gatewayApp.includes("req.path === '/health'"));
    assert.ok(gatewayApp.includes("req.path.startsWith('/api/v1/measurements/jobs/')"));

    const authRoutes = readRel('services/auth-service/src/modules/auth/auth.routes.ts');
    assert.ok(authRoutes.includes("authRouter.post('/login', loginRateLimiter"));
    assert.ok(authRoutes.includes("authRouter.post('/google', loginRateLimiter"));
    assert.ok(authRoutes.includes("authRouter.post('/verify-email', loginRateLimiter"));
    assert.ok(authRoutes.includes("authRouter.delete('/my-3d-data', requireAuth, sensitiveActionRateLimiter"));
    assert.ok(authRoutes.includes("authRouter.post('/request-lock', requireAuth, sensitiveActionRateLimiter"));

    const settingsRoutes = readRel('services/auth-service/src/modules/userSettings/userSettings.routes.ts');
    assert.ok(settingsRoutes.includes('userSettingsRateLimiter'));

    const commerceRoutes = readRel('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    assert.ok(commerceRoutes.includes("commerceRouter.post('/paypal/create-order', requireAuth, checkoutRateLimiter"));
    assert.ok(commerceRoutes.includes("commerceRouter.post('/paypal/capture-order', requireAuth, checkoutRateLimiter"));
    assert.ok(commerceRoutes.includes("commerceRouter.post('/products/:id/reviews', requireAuth, reviewRateLimiter"));
    assert.ok(commerceRoutes.includes('shopWriteRateLimiter'));
    assert.ok(commerceRoutes.includes('membershipRateLimiter'));

    const measureRoutes = readRel('services/measurement-assistant-service/src/modules/measurements/measurements.routes.ts');
    assert.ok(measureRoutes.includes("measurementsRouter.post('/analyze', optionalAuth, measureScanRateLimiter"));

    const jobService = readRel('services/measurement-assistant-service/src/modules/measurements/measurements.jobService.ts');
    assert.ok(jobService.includes('MAX_CONCURRENT_AI_JOBS'));
    assert.ok(jobService.includes('503'));
    assert.ok(jobService.includes('activeAiJobs = Math.max(0, activeAiJobs - 1)'));
  });
});

describe('AI 3D Fallback — Calculator Estimator & 60s Timeout Guard', () => {
  it('TC-BF-03: estimateFromBiometrics computes realistic ISO 8559 measurements for male/female and clamps bad inputs', () => {
    const male = anthropometryCalculator.estimateFromBiometrics({
      height_cm: 172,
      weight_kg: 68,
      gender: 'male',
    });
    assert.equal(male.unit, 'cm');
    assert.equal(male.height, 172);
    assert.equal(male.confidenceScore, 0.85);
    assert.ok(male.chestGirth > 80 && male.chestGirth < 120);
    assert.ok(male.waistGirth > 65 && male.waistGirth < 110);
    assert.ok(male.hipGirth > 80 && male.hipGirth < 120);
    assert.ok(male.shoulderBreadth > 35 && male.shoulderBreadth < 55);

    const female = anthropometryCalculator.estimateFromBiometrics({
      height_cm: 160,
      weight_kg: 52,
      gender: 'female',
    });
    assert.equal(female.height, 160);
    assert.ok(female.waistGirth < female.hipGirth);

    const clamped = anthropometryCalculator.estimateFromBiometrics({
      height_cm: -10,
      weight_kg: 9999,
      gender: 'neutral',
    });
    assert.equal(clamped.height, 100);
    assert.ok(Number.isFinite(clamped.chestGirth) && clamped.chestGirth > 0);
  });

  it('TC-BF-04: aiService falls back after 60s timeout or 5xx/network outage, never swallowing 400/429 errors', () => {
    const aiServiceSrc = readRel('apps/web/src/services/aiService.ts');
    assert.ok(aiServiceSrc.includes('const AI_POLL_TIMEOUT_MS = 60_000;'));
    assert.ok(aiServiceSrc.includes('isAiInfraOverloadOrTimeout'));
    assert.ok(aiServiceSrc.includes('buildFormulaFallbackMeasurement'));
    assert.ok(aiServiceSrc.includes('is_live_backend: false'));
    assert.ok(aiServiceSrc.includes('anthropometryCalculator.estimateFromBiometrics('));
    assert.ok(aiServiceSrc.includes('submitRes.status === 429'));
    assert.ok(aiServiceSrc.includes('submitRes.status >= 400 && submitRes.status < 500'));

    const dashboardSrc = readRel('apps/web/src/pages/Dashboard.tsx');
    assert.ok(dashboardSrc.includes('!res.is_live_backend && res.fallback_reason'));
  });
});

describe('Profile UX Consolidation & Shopee-Style Checkout Address Sync', () => {
  it('TC-BF-05: CustomerProfileModal separates Profile/Address shortcuts from Security/Bank/Privacy without bare /settings overlap', () => {
    const modalSrc = readRel('apps/web/src/features/ecommerce/CustomerProfileModal.tsx');
    assert.ok(modalSrc.includes('navigate(`/settings?tab=${tabKey}`)'));
    assert.ok(!modalSrc.includes("navigate('/settings')"));
    assert.ok(modalSrc.includes("openSettingsTab('profile')"));
    assert.ok(modalSrc.includes("openSettingsTab('addresses')"));
    assert.ok(modalSrc.includes("openSettingsTab('security')"));
    assert.ok(modalSrc.includes("openSettingsTab('bank')"));
    assert.ok(modalSrc.includes("openSettingsTab('privacy')"));
    assert.ok(modalSrc.includes('defaultAddress'));
    assert.ok(!modalSrc.includes('<form onSubmit={handleSaveProfile}'));
  });

  it('TC-BF-06: CheckoutModal prioritizes defaultAddress, supports Change + New Address, prevents duplicates, and syncs profile phone', () => {
    const checkoutSrc = readRel('apps/web/src/features/ecommerce/CheckoutModal.tsx');
    assert.ok(checkoutSrc.includes('isCustomAddressMode'));
    assert.ok(checkoutSrc.includes('makeNewAddressDefault'));
    assert.ok(checkoutSrc.includes('setDefaultAddress(addr.id)'));
    assert.ok(checkoutSrc.includes('matchedExisting'));
    assert.ok(checkoutSrc.includes('!savedDetails?.phone && phone.trim()'));
    assert.ok(checkoutSrc.includes('savePayPalAfterCheckout'));
    assert.ok(checkoutSrc.includes('savePayPalAccount({ paypalEmail: capturedPayerEmail'));
  });

  it('TC-BF-07: Customer PayPal account saving persists in Auth Service, Settings UI, and AuthContext', () => {
    const repoSrc = readRel('services/auth-service/src/modules/userSettings/userSettings.repository.ts');
    assert.ok(repoSrc.includes('CREATE TABLE IF NOT EXISTS user_paypal_accounts'));
    assert.ok(repoSrc.includes('upsertPayPalAccount'));

    const settingsRoutes = readRel('services/auth-service/src/modules/userSettings/userSettings.routes.ts');
    assert.ok(settingsRoutes.includes("userSettingsRouter.put('/paypal-account'"));
    assert.ok(settingsRoutes.includes("userSettingsRouter.delete('/paypal-account'"));

    const bankTab = readRel('apps/web/src/components/settings/RefundBankTab.tsx');
    assert.ok(bankTab.includes('savePayPalAccount'));
    assert.ok(bankTab.includes('deletePayPalAccount'));
    assert.ok(bankTab.includes('paypalAccount.paypalEmail'));
  });

  it('TC-BF-08: Production demo seeding defaults to false and rate limiters guard x-test-suite by NODE_ENV', () => {
    const composeSrc = readRel('infra/docker-compose.yml');
    assert.ok(composeSrc.includes('ENABLE_DEMO_SEED: ${ENABLE_DEMO_SEED:-false}'));

    const envExampleSrc = readRel('infra/.env.example');
    assert.ok(envExampleSrc.includes('ENABLE_DEMO_SEED=false'));

    const aiServiceSrc = readRel('apps/web/src/services/aiService.ts');
    assert.ok(aiServiceSrc.includes('res.status !== 404'));

    for (const relPath of [
      'packages/service-kit/src/rateLimiter.ts',
      'services/auth-service/src/middlewares/rateLimiter.ts',
      'services/commerce-service/src/middlewares/rateLimiter.ts',
      'services/measurement-assistant-service/src/middlewares/aiRateLimiter.ts',
    ]) {
      const src = readRel(relPath);
      assert.ok(src.includes('isRateLimitTestBypass'), `${relPath} must use isRateLimitTestBypass`);
    }
  });

  it('TC-BF-09: PhotoUploadCapture, Dashboard, and aiService omit height_cm/weight_kg when left blank instead of injecting 172/70', () => {
    const captureSrc = readRel('apps/web/src/features/capture/PhotoUploadCapture.tsx');
    const dashSrc = readRel('apps/web/src/pages/Dashboard.tsx');
    const aiServiceSrc = readRel('apps/web/src/services/aiService.ts');

    assert.ok(!captureSrc.includes('|| initialHeight || 172'));
    assert.ok(!captureSrc.includes('|| initialWeight || 70'));
    assert.ok(!dashSrc.includes('Number(params.height_cm) || 172'));
    assert.ok(!dashSrc.includes('Number(params.weight_kg) || 70'));
    assert.ok(dashSrc.includes('normalizedHeight ?? meas.chieu_cao_cm'));
    assert.ok(aiServiceSrc.includes('if (params.height_cm !== undefined && Number.isFinite(params.height_cm) && params.height_cm > 0)'));
    assert.ok(aiServiceSrc.includes('if (params.weight_kg !== undefined && Number.isFinite(params.weight_kg) && params.weight_kg > 0)'));
  });
});

