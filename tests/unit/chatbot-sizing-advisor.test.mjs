import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isSizingQuery,
  parseBodyMetricsFromQuery,
  recommendSizesFromMetrics,
} from '../../services/measurement-assistant-service/src/modules/ai/bots/sizingAdvisor.ts';
import { buildGuestMockReply } from '../../apps/web/src/components/ai/guestBotFallback.ts';

test('parses diverse Vietnamese & Gen-Z height/weight phrasings accurately', () => {
  const cases = [
    ['1m68 54 kg gợi ý size áo và quần', 168, 54],
    ['m68 54 ký mặc sz gì', 168, 54],
    ['54 cân cao 1.68m', 168, 54],
    ['cao 175 nặng 72', 175, 72],
    ['1m7 60ky mac ao so mi vua ko', 170, 60],
    ['cc 160 cn 48 nữ mặc đầm sz nào', 160, 48],
    ['172cm 65kg', 172, 65],
  ];

  for (const [query, expectedH, expectedW] of cases) {
    const parsed = parseBodyMetricsFromQuery(query);
    assert.equal(parsed.heightCm, expectedH, `Height failed for: ${query}`);
    assert.equal(parsed.weightKg, expectedW, `Weight failed for: ${query}`);
    assert.equal(isSizingQuery(query, parsed), true, `isSizingQuery failed for: ${query}`);
  }
});

test('recommends Size S for 1m68 54kg and adjusts up for oversize / belly / broad shoulders', () => {
  const slim = recommendSizesFromMetrics(parseBodyMetricsFromQuery('1m68 54 kg gợi ý size áo và quần'));
  assert.ok(slim);
  assert.equal(slim.topSize, 'S');
  assert.equal(slim.bottomSize, 'S');
  assert.equal(slim.pantsNumericSize, '28–29');

  const oversize = recommendSizesFromMetrics(parseBodyMetricsFromQuery('1m68 54kg thích mặc rộng oversize'));
  assert.ok(oversize);
  assert.equal(oversize.topSize, 'M');

  const belly = recommendSizesFromMetrics(parseBodyMetricsFromQuery('cao 1m72 nặng 68kg hơi có bụng mặc quần áo size gì'));
  assert.ok(belly);
  assert.equal(belly.bottomSize, 'XL');

  const chestWaist = recommendSizesFromMetrics(parseBodyMetricsFromQuery('ngực 94 eo 78 mặc size nào'));
  assert.ok(chestWaist);
  assert.equal(chestWaist.topSize, 'M');
  // Storefront ISO 8559 parity: 78cm waist + 3.0cm trouser ease = 81cm -> Size L (Số 32)
  assert.equal(chestWaist.bottomSize, 'L');
});

test('detects top-only, bottom-only, and gender hints correctly', () => {
  const pantsOnly = parseBodyMetricsFromQuery('1m70 62kg tư vấn size quần tây');
  assert.equal(pantsOnly.wantsTop, false);
  assert.equal(pantsOnly.wantsBottom, true);

  const femaleDress = parseBodyMetricsFromQuery('m58 45 ký nữ mặc đầm size gì');
  assert.equal(femaleDress.genderHint, 'female');
  const rec = recommendSizesFromMetrics(femaleDress);
  assert.ok(rec);
  assert.equal(rec.topSize, 'XS');
});

test('guestBotFallback advises top/bottom size and includes clickable /dashboard 3D scan link', () => {
  const r1 = buildGuestMockReply('1m68 54 kg gợi ý size áo và quần', 'vi');
  assert.equal(r1.lang, 'vi');
  assert.match(r1.text, /size \*\*S\*\*/);
  assert.match(r1.text, /\[Quét AI 3D tại đây\]\(\/dashboard\)/);

  const r2 = buildGuestMockReply('m68 54 ký mặc rộng oversize', 'vi');
  assert.match(r2.text, /size \*\*M\*\*/);
  assert.match(r2.text, /\(\/dashboard\)/);
});
