-- Migration 003: 4-role RBAC (guest|member|moderator|admin), OTP registration, account_requests, and content_items

UPDATE users SET role = 'member' WHERE role = 'user';

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'member';
ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('member', 'moderator', 'admin'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS email_otp_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_otp_email_created
  ON email_otp_verifications (LOWER(email), created_at DESC);

CREATE TABLE IF NOT EXISTS account_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending_admin' CHECK (status IN ('pending_admin', 'approved', 'rejected')),
  otp_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_requests_status_created
  ON account_requests (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_requests_pending_email
  ON account_requests (LOWER(email))
  WHERE status = 'pending_admin';

CREATE TABLE IF NOT EXISTS content_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skill TEXT NOT NULL CHECK (skill IN ('kanji', 'vocab', 'grammar')),
  topic TEXT NOT NULL,
  term TEXT NOT NULL,
  reading TEXT NOT NULL DEFAULT '',
  han_viet TEXT NOT NULL DEFAULT '—',
  meaning TEXT NOT NULL,
  example_jp TEXT NOT NULL DEFAULT '',
  example_reading TEXT,
  example_vi TEXT NOT NULL DEFAULT '',
  distinction_tip TEXT NOT NULL DEFAULT '',
  blank_sentence TEXT,
  blank_answer TEXT,
  blank_distractors JSONB,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_content_items_skill_term UNIQUE (skill, term)
);

CREATE INDEX IF NOT EXISTS idx_content_items_skill_topic
  ON content_items (skill, topic);
