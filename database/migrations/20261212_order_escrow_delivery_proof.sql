-- =============================================================================
-- Migration: 20261212_order_escrow_delivery_proof.sql
-- Purpose: Add shipping proof (carrier + tracking code), buyer delivery
--          confirmation timestamp, and 3-party return/refund approval fields
--          for strict escrow-safe order completion.
-- Schema: commerce
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS commerce;
SET search_path TO commerce, public;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS shipping_carrier VARCHAR(80) NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS tracking_code VARCHAR(100) NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS buyer_confirmed_at TIMESTAMPTZ NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS return_status VARCHAR(25) NOT NULL DEFAULT 'NONE';

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS return_reason TEXT NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS return_requested_at TIMESTAMPTZ NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS return_resolved_at TIMESTAMPTZ NULL;
