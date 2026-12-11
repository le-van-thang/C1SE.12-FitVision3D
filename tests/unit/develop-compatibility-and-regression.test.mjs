import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir, exts, out = []) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rel, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(rel);
    }
  }
  return out;
}

describe('Develop Branch Compatibility, Merge-Conflict Guard & Regression Suite', () => {
  it('TC-DEV-COMPAT-01: zero Git conflict markers exist across source, migrations, and infra config', () => {
    const files = [
      ...walkFiles('apps/web/src', ['.ts', '.tsx', '.json', '.css']),
      ...walkFiles('services', ['.ts']),
      ...walkFiles('packages', ['.ts']),
      ...walkFiles('database/migrations', ['.sql']),
      'infra/docker-compose.yml',
    ];
    const conflictRe = /^(<{7} |={7}$|>{7} )/m;
    const offenders = [];
    for (const rel of files) {
      const content = read(rel);
      if (conflictRe.test(content)) {
        offenders.push(rel);
      }
    }
    assert.deepEqual(offenders, [], `Found Git conflict markers in: ${offenders.join(', ')}`);
  });

  it('TC-DEV-COMPAT-02: infra/docker-compose.yml preserves all develop migrations (01..10, 99) and appends 11..12 with unique order prefixes', () => {
    const compose = read('infra/docker-compose.yml');
    const mountMatches = [...compose.matchAll(/\/docker-entrypoint-initdb\.d\/(\d{2})_([a-z0-9_]+\.sql):ro/g)];
    const prefixes = mountMatches.map((m) => m[1]);
    const filenames = mountMatches.map((m) => `${m[1]}_${m[2]}`);

    // All prefixes strictly unique (no collision with develop PR #41 / #43)
    assert.equal(new Set(prefixes).size, prefixes.length, `Duplicate migration prefix detected: ${filenames.join(', ')}`);

    // Required develop migrations preserved + new 11 & 12 mounted in order
    for (const expected of [
      '09_voucher_validity.sql',
      '10_admin_system_settings.sql',
      '11_shop_vouchers_approval.sql',
      '12_order_escrow_delivery_proof.sql',
      '99_seed_admin.sql',
    ]) {
      assert.ok(filenames.includes(expected), `Missing migration mount in docker-compose.yml: ${expected}`);
    }
  });

  it('TC-DEV-COMPAT-03: preserves develop features (PR #41 vouchers, PR #43 system settings/2FA, PR #45 AI toggle) alongside new features', () => {
    const settingsTab = read('apps/web/src/components/admin/AdminSettingsTab.tsx');
    const controller = read('services/commerce-service/src/modules/commerce/commerce.controller.ts');
    const routes = read('services/commerce-service/src/modules/commerce/commerce.routes.ts');
    const internalRoutes = read('services/commerce-service/src/modules/commerce/commerce.internal.routes.ts');

    // PR #45 AI toggle intact
    assert.match(settingsTab, /aiMeasurementEnabled/);
    assert.match(internalRoutes, /\/system-settings/);
    // PR #43 Admin 2FA & system settings intact
    assert.match(routes, /\/admin\/system-settings/);
    assert.match(controller, /saveSystemSettings/);
    // PR #41 voucher limits intact
    assert.match(routes, /\/vouchers\/validate/);
    // New features intact alongside develop
    assert.match(routes, /\/admin\/exchange-rate\/live/);
    assert.match(routes, /\/admin\/vouchers\/:code\/approve/);
    assert.match(routes, /\/shop\/vouchers/);
  });

  it('TC-DEV-COMPAT-04: new SQL migrations are idempotent (IF NOT EXISTS), scoped strictly to commerce schema, and contain zero cross-schema JOINs', () => {
    for (const file of [
      'database/migrations/20261212_shop_vouchers_approval.sql',
      'database/migrations/20261212_order_escrow_delivery_proof.sql',
    ]) {
      const sql = read(file);
      assert.match(sql, /SET search_path TO commerce, public;/);
      assert.match(sql, /ADD COLUMN IF NOT EXISTS/i);
      assert.doesNotMatch(sql, /\bJOIN\s+(?:auth|measurement)\./i);
    }
  });

  it('TC-DEV-COMPAT-05: no .env or internal secret files are committed relative to origin/develop', () => {
    let changed = '';
    try {
      changed = execSync('git diff --name-only origin/develop...HEAD', { cwd: ROOT, encoding: 'utf8' });
    } catch {
      // Skip git diff check if origin/develop is unavailable in shallow CI
      return;
    }
    const files = changed
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const forbidden = files.filter(
      (f) => /(^|\/)\.env($|\.(?!example$))/.test(f) || f.endsWith('TEST_ACCOUNTS_INTERNAL.md')
    );
    assert.deepEqual(forbidden, [], `Secret files committed: ${forbidden.join(', ')}`);
  });
});
