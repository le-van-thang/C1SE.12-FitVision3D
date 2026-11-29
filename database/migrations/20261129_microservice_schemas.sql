-- =============================================================================
-- FitVision3D Microservices Schema Isolation Migration (Strategy A)
-- Shared PostgreSQL cluster with logical schema ownership per bounded context:
--   - auth.*        -> services/auth-service (:5001)
--   - commerce.*    -> services/commerce-service (:5002)
--   - measurement.* -> services/measurement-assistant-service (:5003)
-- Idempotent: safely moves existing public.* tables if present and creates
-- measurement.measurement_jobs for asynchronous SMPLer-X dispatch (GEMINI Rule #8).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS commerce;
CREATE SCHEMA IF NOT EXISTS measurement;

DO $$
DECLARE
  t TEXT;
  auth_tables TEXT[] := ARRAY[
    'users',
    'refresh_tokens',
    'system_audit_logs',
    'user_profiles',
    'user_addresses',
    'user_refund_banks',
    'user_preferences'
  ];
  commerce_tables TEXT[] := ARRAY[
    'shops',
    'platform_settings',
    'vouchers',
    'products',
    'orders',
    'user_memberships',
    'membership_point_logs',
    'product_reviews',
    'shop_payouts',
    'shop_kyc_documents',
    'shop_bank_accounts'
  ];
  measurement_tables TEXT[] := ARRAY[
    'biometric_inputs',
    'measurements',
    'mesh_parameters',
    'garment_categories',
    'brand_size_charts',
    'recommendations',
    'measurement_jobs'
  ];
BEGIN
  FOREACH t IN ARRAY auth_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND to_regclass('auth.' || t) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA auth', t);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY commerce_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND to_regclass('commerce.' || t) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA commerce', t);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY measurement_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND to_regclass('measurement.' || t) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA measurement', t);
    END IF;
  END LOOP;
END $$;

-- Ensure async AI measurement queue table exists in measurement schema
CREATE TABLE IF NOT EXISTS measurement.measurement_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
  payload_meta JSONB,
  result_payload JSONB,
  error_message TEXT NULL,
  execution_time_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_measurement_jobs_user_created
  ON measurement.measurement_jobs (user_id, created_at DESC);

