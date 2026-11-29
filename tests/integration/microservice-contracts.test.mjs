import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '../../packages/shared-contracts/dist/index.js';
import { resolveGatewayTarget, getGatewayRouteTable } from '../../services/api-gateway/dist/routes/gatewayRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function collectTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

describe('Integration — Microservices Topology, Schema Isolation & Gateway Contracts', () => {
  it('TC-MS-01: API Gateway routes /auth, /commerce, /admin, /measurements, and /ai cleanly to bounded services', () => {
    const mockUrls = {
      AUTH_SERVICE_URL: 'http://auth:5001',
      COMMERCE_SERVICE_URL: 'http://commerce:5002',
      MEASUREMENT_SERVICE_URL: 'http://measurement:5003',
      AI_WORKER_URL: 'http://ai-worker:8000',
    };
    const table = getGatewayRouteTable(mockUrls);
    assert.ok(table.length >= 7);

    assert.equal(resolveGatewayTarget('/api/v1/auth/login', mockUrls)?.service, 'auth-service');
    assert.equal(resolveGatewayTarget('/api/v1/user-settings/profile', mockUrls)?.service, 'auth-service');
    assert.equal(resolveGatewayTarget('/api/v1/commerce/paypal/create-order', mockUrls)?.service, 'commerce-service');
    assert.equal(resolveGatewayTarget('/api/v1/admin/stores', mockUrls)?.service, 'commerce-service');
    assert.equal(resolveGatewayTarget('/api/v1/measurements/analyze', mockUrls)?.service, 'measurement-assistant-service');
    assert.equal(resolveGatewayTarget('/api/v1/ai/chat/customer', mockUrls)?.service, 'measurement-assistant-service');
    assert.equal(resolveGatewayTarget('/api/v1/unknown/route', mockUrls), null);
  });

  it('TC-MS-02: Services enforce strict logical schema isolation (no cross-service SQL joins or table access)', () => {
    const forbiddenSql = {
      'auth-service': ['shops', 'products', 'orders', 'biometric_inputs', 'measurements', 'mesh_parameters'],
      'commerce-service': ['users', 'refresh_tokens', 'system_audit_logs', 'user_profiles', 'user_addresses', 'user_refund_banks', 'user_preferences', 'biometric_inputs', 'measurements', 'mesh_parameters'],
      'measurement-assistant-service': ['users', 'refresh_tokens', 'system_audit_logs', 'user_profiles', 'user_addresses', 'user_refund_banks', 'user_preferences', 'shops', 'products', 'orders'],
    };

    for (const [service, forbiddenTables] of Object.entries(forbiddenSql)) {
      const files = collectTsFiles(path.join(ROOT, 'services', service, 'src'));
      assert.ok(files.length > 0, `Expected TS source files for ${service}`);
      for (const file of files) {
        const src = fs.readFileSync(file, 'utf8');
        for (const table of forbiddenTables) {
          const pattern = new RegExp(`\\b(?:FROM|INTO|UPDATE|JOIN)\\s+${table}\\b`, 'i');
          assert.doesNotMatch(
            src,
            pattern,
            `${service} (${path.basename(file)}) must not query foreign table "${table}" directly`
          );
        }
      }
    }
  });

  it('TC-MS-03: Measurement service implements non-blocking 202 Async AI Job Queue & Zero-Retention wipe', () => {
    const routesSrc = fs.readFileSync(
      path.join(ROOT, 'services/measurement-assistant-service/src/modules/measurements/measurements.routes.ts'),
      'utf8'
    );
    const jobSvcSrc = fs.readFileSync(
      path.join(ROOT, 'services/measurement-assistant-service/src/modules/measurements/measurements.jobService.ts'),
      'utf8'
    );
    const aiClientSrc = fs.readFileSync(
      path.join(ROOT, 'apps/web/src/services/aiService.ts'),
      'utf8'
    );

    assert.match(routesSrc, /post\(['"]\/analyze['"]/);
    assert.match(routesSrc, /get\(['"]\/jobs\/:jobId['"]/);
    assert.match(jobSvcSrc, /measurement_jobs/);
    assert.match(jobSvcSrc, /params\.rawBody\.fill\(0\)/);
    assert.match(aiClientSrc, /\/api\/v1\/measurements\/analyze/);
    assert.equal(ErrorCode.VALIDATION_FAILED, 'VALIDATION_FAILED');
  });

  it('TC-MS-04: Microservice PostgreSQL migration creates auth, commerce, and measurement schemas + measurement_jobs', () => {
    const sql = fs.readFileSync(
      path.join(ROOT, 'database/migrations/20261129_microservice_schemas.sql'),
      'utf8'
    );
    assert.match(sql, /CREATE SCHEMA IF NOT EXISTS auth;/);
    assert.match(sql, /CREATE SCHEMA IF NOT EXISTS commerce;/);
    assert.match(sql, /CREATE SCHEMA IF NOT EXISTS measurement;/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS measurement\.measurement_jobs/);
  });

  it('TC-MS-05: Every service and infra .env.example stays clean of leaked API keys or JWTs', () => {
    const envExamples = [
      'apps/web/.env.example',
      'infra/.env.example',
      'services/api-gateway/.env.example',
      'services/auth-service/.env.example',
      'services/commerce-service/.env.example',
      'services/measurement-assistant-service/.env.example',
    ];
    for (const rel of envExamples) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(!content.includes('AIzaSy'), `Found leaked Google API key in ${rel}`);
      assert.ok(!content.includes('eyJhbGciOi'), `Found leaked JWT in ${rel}`);
    }
  });
});

