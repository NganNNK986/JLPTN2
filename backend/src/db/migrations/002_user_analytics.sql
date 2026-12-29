-- Migration 002: User daily review analytics and study preferences

CREATE TABLE IF NOT EXISTS daily_review_logs (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  review_date DATE NOT NULL,
  reviewed_count INTEGER NOT NULL DEFAULT 0 CHECK (reviewed_count >= 0),
  mastered_count INTEGER NOT NULL DEFAULT 0 CHECK (mastered_count >= 0),
  quiz_correct INTEGER NOT NULL DEFAULT 0 CHECK (quiz_correct >= 0),
  quiz_total INTEGER NOT NULL DEFAULT 0 CHECK (quiz_total >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, review_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_review_logs_user_date
  ON daily_review_logs (user_id, review_date DESC);

CREATE TABLE IF NOT EXISTS user_study_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  exam_date DATE,
  speech_rate REAL NOT NULL DEFAULT 0.95 CHECK (speech_rate >= 0.5 AND speech_rate <= 2.0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
