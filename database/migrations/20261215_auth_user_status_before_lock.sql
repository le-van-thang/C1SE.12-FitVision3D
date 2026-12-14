-- Migration: Preserve pre-lock status on auth.users so unlocking a PENDING_VERIFY / PENDING_APPROVAL
-- account restores its original pending status instead of bypassing verification to ACTIVE.

ALTER TABLE auth.users
  ADD COLUMN IF NOT EXISTS status_before_lock VARCHAR(20) NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_status_before_lock'
  ) THEN
    ALTER TABLE auth.users
      ADD CONSTRAINT chk_users_status_before_lock
      CHECK (
        status_before_lock IS NULL
        OR status_before_lock IN ('PENDING_VERIFY', 'PENDING_APPROVAL', 'ACTIVE')
      );
  END IF;
END $$;
