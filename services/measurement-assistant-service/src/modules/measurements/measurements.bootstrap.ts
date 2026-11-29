import { query } from '../../config/database.js';

let measurementsBootstrapPromise: Promise<void> | null = null;

/**
 * Ensures measurement schema tables (13 ISO 8559-1 metrics + mesh_parameters + async measurement_jobs)
 * exist independently without requiring cross-schema foreign keys.
 */
export async function ensureMeasurementsSchema(): Promise<void> {
  if (measurementsBootstrapPromise) return measurementsBootstrapPromise;

  measurementsBootstrapPromise = (async () => {
    try {
      await query(`
        CREATE SCHEMA IF NOT EXISTS measurement;
        CREATE EXTENSION IF NOT EXISTS "pgcrypto";

        CREATE TABLE IF NOT EXISTS biometric_inputs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          stature_cm NUMERIC(5,2) NOT NULL,
          weight_kg NUMERIC(5,2) NOT NULL,
          gender VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female', 'neutral')),
          calculated_bmi NUMERIC(4,2),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_biometric_user_id ON biometric_inputs (user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS measurements (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL,
          input_id UUID NOT NULL REFERENCES biometric_inputs(id) ON DELETE CASCADE,
          chest_circ_cm NUMERIC(5,2) NOT NULL,
          waist_circ_cm NUMERIC(5,2) NOT NULL,
          hip_circ_cm NUMERIC(5,2) NOT NULL,
          inseam_cm NUMERIC(5,2),
          shoulder_breadth_cm NUMERIC(5,2),
          arm_length_cm NUMERIC(5,2),
          bicep_circ_cm NUMERIC(5,2),
          wrist_circ_cm NUMERIC(5,2),
          thigh_circ_cm NUMERIC(5,2),
          calf_circ_cm NUMERIC(5,2),
          ankle_circ_cm NUMERIC(5,2),
          extraction_confidence NUMERIC(3,2),
          source VARCHAR(20) NOT NULL DEFAULT 'scan',
          is_live_backend BOOLEAN NOT NULL DEFAULT FALSE,
          execution_time_ms INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_measurements_user_created ON measurements (user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS mesh_parameters (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          measurement_id UUID UNIQUE NOT NULL REFERENCES measurements(id) ON DELETE CASCADE,
          base_gender_mesh VARCHAR(20) NOT NULL,
          scale_chest NUMERIC(5,3) NOT NULL DEFAULT 1.000,
          scale_waist NUMERIC(5,3) NOT NULL DEFAULT 1.000,
          scale_hips NUMERIC(5,3) NOT NULL DEFAULT 1.000,
          morph_payload JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS measurement_jobs (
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

        CREATE INDEX IF NOT EXISTS idx_measurement_jobs_user_created ON measurement_jobs (user_id, created_at DESC);
      `);
      console.log('✅ PostgreSQL Measurement & Async AI Jobs schema ready (Zero-Retention active).');
    } catch (err: any) {
      console.error('❌ Measurements bootstrap failed:', err?.message || err);
      measurementsBootstrapPromise = null;
    }
  })();

  return measurementsBootstrapPromise;
}

