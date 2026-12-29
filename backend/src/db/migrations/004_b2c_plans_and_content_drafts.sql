-- Migration 004: B2C user plans (free|pro), OTP password hash, and moderator content_batches draft approval

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free'
    CHECK (plan IN ('free', 'pro'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_plan
  ON users (plan, plan_expires_at);

ALTER TABLE email_otp_verifications
  ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE TABLE IF NOT EXISTS content_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  default_skill TEXT NOT NULL CHECK (default_skill IN ('kanji', 'vocab', 'grammar')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  skipped_invalid INTEGER NOT NULL DEFAULT 0 CHECK (skipped_invalid >= 0),
  items_json JSONB NOT NULL,
  submitted_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_content_batches_status_created
  ON content_batches (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_batches_submitted_by
  ON content_batches (submitted_by, created_at DESC);
