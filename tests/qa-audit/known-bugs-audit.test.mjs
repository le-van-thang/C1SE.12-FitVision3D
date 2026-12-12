import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VerifyEmailDto } from '../../services/auth-service/src/modules/auth/auth.dto.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Strict QA Bug-Catching Audit (Known Real Defects)', () => {
  it('TC-BUG-01: VerifyEmailDto must reject legacy verificationToken-only payloads lacking a 6-digit OTP', () => {
    const parsed = VerifyEmailDto.safeParse({
      email: 'qa@gmail.com',
      verificationToken: 'fake-token-12345678',
    });
    assert.equal(
      parsed.success,
      false,
      'BUG: VerifyEmailDto still accepts legacy verificationToken without 6-digit OTP (stale DTO contract vs auth.service.ts)'
    );
  });

  it('TC-BUG-02: FashionStoreHome mobile storefront header exposes LanguageSwitcher instead of hiding it with hidden sm:block', () => {
    const src = readRel('apps/web/src/features/ecommerce/FashionStoreHome.tsx');
    const hiddenWrapper = /<div className="hidden sm:block">\s*<LanguageSwitcher/.test(src);
    const matches = src.match(/<LanguageSwitcher/g) || [];
    assert.ok(
      !hiddenWrapper || matches.length >= 2,
      'BUG: LanguageSwitcher in FashionStoreHome.tsx is wrapped in "hidden sm:block" with no mobile instance on <640px screens'
    );
  });

  it('TC-BUG-03: AI Worker backend timeout matches frontend 60s poll timeout to avoid holding activeAiJobs slots 2m extra', () => {
    const feSrc = readRel('apps/web/src/services/aiService.ts');
    const beSrc = readRel('services/measurement-assistant-service/src/modules/measurements/measurements.jobService.ts');
    const feMatch = feSrc.match(/AI_POLL_TIMEOUT_MS\s*=\s*([0-9_]+)/);
    const beMatch = beSrc.match(/\?\s*parsedWorkerTimeout\s*:\s*([0-9_]+)/);
    assert.ok(feMatch && beMatch);
    const feMs = Number(feMatch[1].replace(/_/g, ''));
    const beMs = Number(beMatch[1].replace(/_/g, ''));
    assert.ok(
      beMs <= feMs + 15_000,
      `BUG: Backend AI_WORKER_TIMEOUT_MS (${beMs}ms) exceeds frontend AI_POLL_TIMEOUT_MS (${feMs}ms) by ${Math.round((beMs - feMs) / 1000)}s, locking activeAiJobs slots`
    );
  });
});
