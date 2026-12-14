import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  isStylingAdviceQuery,
  parseBodyMetricsFromQuery,
  recommendSizesFromMetrics,
} from '../../services/measurement-assistant-service/src/modules/ai/bots/sizingAdvisor.ts';
import {
  FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER,
  FITVISION_PLATFORM_KNOWLEDGE_OPS,
} from '../../services/measurement-assistant-service/src/modules/ai/bots/projectKnowledge.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('Default Gemini model chain excludes deprecated 404 and 55s-timeout models', () => {
  const envSrc = fs.readFileSync(
    path.join(ROOT, 'services/measurement-assistant-service/src/config/env.ts'),
    'utf8'
  );
  const composeSrc = fs.readFileSync(path.join(ROOT, 'infra/docker-compose.yml'), 'utf8');

  for (const broken of ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite']) {
    assert.equal(envSrc.includes(broken), false, `env.ts must not reference broken model ${broken}`);
    assert.equal(composeSrc.includes(broken), false, `docker-compose.yml must not reference broken model ${broken}`);
  }

  assert.match(envSrc, /gemini-3\.1-flash-lite/);
  assert.match(envSrc, /gemini-flash-lite-latest/);
  assert.match(envSrc, /gemini-3\.5-flash-lite/);
  assert.match(envSrc, /gemini-3-flash-preview/);
});

test('llmClient safely filters out Gemini thinking parts without leaking thought text and logs diagnostics', () => {
  const llmSrc = fs.readFileSync(
    path.join(ROOT, 'services/measurement-assistant-service/src/modules/ai/llmClient.ts'),
    'utf8'
  );
  assert.match(llmSrc, /extractGeminiResponseText/);
  assert.match(llmSrc, /!p\?\.thought/);
  assert.equal(llmSrc.includes('const anyText'), false, 'Must never fall back to leaking thought parts');
  assert.match(llmSrc, /console\.warn\('\[LLM\] Gemini attempt failed:'/);
  assert.match(llmSrc, /result\.status === 429 \|\| result\.status === 503/);

  const cartRepoSrc = fs.readFileSync(
    path.join(ROOT, 'services/commerce-service/src/modules/commerce/repositories/cart.repository.ts'),
    'utf8'
  );
  assert.match(cartRepoSrc, /pg_advisory_xact_lock/);

  const commerceRoutesSrc = fs.readFileSync(
    path.join(ROOT, 'services/commerce-service/src/modules/commerce/commerce.routes.ts'),
    'utf8'
  );
  assert.match(commerceRoutesSrc, /put\('\/cart',\s*requireAuth,\s*cartSyncRateLimiter/);
});

test('ISO 8559 sizing matches Storefront garmentSizeCalculator for 162cm 59kg chest 93.8 waist 79', () => {
  const rec = recommendSizesFromMetrics({
    heightCm: 162,
    weightKg: 59,
    chestCm: 93.8,
    waistCm: 79,
    hipCm: 94,
    fitPreference: 'regular',
    genderHint: 'male',
    wantsTop: true,
    wantsBottom: true,
  });

  assert.ok(rec);
  assert.equal(rec.topSize, 'M');
  // 79cm waist + 3.0cm trouser ease = 82.0cm -> 32 inches -> Size L (matches Storefront "Quần cỡ L (Số 32)")
  assert.equal(rec.bottomSize, 'L');
  assert.equal(rec.waistInches, 32);
  assert.match(rec.pantsNumericSize, /Số 32/);
  assert.ok(rec.bodyShapeVi);
});

test('isStylingAdviceQuery detects Vietnamese & Gen-Z styling and body-proportion questions accurately', () => {
  const shouldMatch = [
    'vs dáng người của tôi có nên mang quần ống rộng đc ko',
    'bạn có thể tư vấn cho tôi nên mặc cái gì đcko',
    'dáng người 1m62 59kg phối đồ đi làm sao cho hack dáng',
    'what should I wear for my body shape?',
  ];
  for (const q of shouldMatch) {
    assert.equal(isStylingAdviceQuery(q), true, `Expected styling query match for: ${q}`);
  }

  const shouldNotMatch = [
    'đơn hàng của tôi đang ở đâu',
    'phí ship bao nhiêu',
    'sản phẩm mới nhất',
  ];
  for (const q of shouldNotMatch) {
    assert.equal(isStylingAdviceQuery(q), false, `Did not expect styling match for: ${q}`);
  }
});

test('Project knowledge covers core FitVision 3D capabilities for Customer and Ops bots', () => {
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER, /ISO 8559-1/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER, /SMPLer-X/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER, /rawBody\.fill\(0\)/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER, /PayPal Escrow/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER, /SELECT \.\.\. FOR UPDATE/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_OPS, /30 tables/);
  assert.match(FITVISION_PLATFORM_KNOWLEDGE_OPS, /REGULAR \(50 products\)/);
});
