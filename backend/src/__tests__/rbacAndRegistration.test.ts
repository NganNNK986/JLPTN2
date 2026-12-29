import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../auth/crypto';
import type { DbQueryable, DbQueryResult } from '../db/pool';
import { createDefaultMailer, type Mailer, type MailMessage } from '../mail/mailer';
import { createApp } from '../server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface MemUser {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  phone: string | null;
  role: 'member' | 'moderator' | 'admin';
  status: 'active' | 'disabled';
  plan: 'free' | 'pro';
  plan_expires_at: string | null;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MemSession {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
}

interface MemOtp {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  otp_hash: string;
  password_hash: string | null;
  expires_at: string;
  attempts: number;
  verified_at: string | null;
  consumed_at: string | null;
  created_at: string;
}

interface MemAccountRequest {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  status: 'pending_admin' | 'approved' | 'rejected';
  otp_verified_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_user_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MemContentBatch {
  id: string;
  title: string;
  default_skill: 'kanji' | 'vocab' | 'grammar';
  status: 'draft' | 'approved' | 'rejected';
  item_count: number;
  skipped_invalid: number;
  items_json: unknown[];
  submitted_by: string;
  reviewed_by: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  published_at: string | null;
}

interface MemContentItem {
  id: string;
  skill: 'kanji' | 'vocab' | 'grammar';
  topic: string;
  term: string;
  reading: string;
  han_viet: string;
  meaning: string;
  example_jp: string;
  example_reading: string | null;
  example_vi: string;
  distinction_tip: string;
  blank_sentence: string | null;
  blank_answer: string | null;
  blank_distractors: string[] | null;
  created_by: string | null;
  created_at: string;
}

interface MemAudit {
  action: string;
  outcome: string;
  metadata: Record<string, unknown>;
}

class RbacInMemoryDb implements DbQueryable {
  users: MemUser[] = [];
  sessions: MemSession[] = [];
  otps: MemOtp[] = [];
  accountRequests: MemAccountRequest[] = [];
  contentBatches: MemContentBatch[] = [];
  contentItems: MemContentItem[] = [];
  auditLogs: MemAudit[] = [];

  async seedUser(
    email: string,
    password: string,
    role: 'member' | 'moderator' | 'admin'
  ): Promise<MemUser> {
    const now = new Date().toISOString();
    const user: MemUser = {
      id: crypto.randomUUID(),
      email: email.toLowerCase(),
      password_hash: await hashPassword(password),
      display_name: email.split('@')[0],
      phone: null,
      role,
      status: 'active',
      plan: 'free',
      plan_expires_at: null,
      must_change_password: false,
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.push(user);
    return user;
  }

  async query<T = Record<string, unknown>>(
    text: string,
    params: unknown[] = []
  ): Promise<DbQueryResult<T>> {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql === 'SELECT 1') {
      return { rows: [{ '?column?': 1 } as T], rowCount: 1 };
    }

    // Users lookups
    if (sql.startsWith('SELECT role, status FROM users WHERE id = $1')) {
      const found = this.users.find((u) => u.id === String(params[0]));
      return {
        rows: found ? ([{ role: found.role, status: found.status }] as T[]) : [],
        rowCount: found ? 1 : 0,
      };
    }
    if (sql.includes("SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND status = 'active'")) {
      const cnt = this.users.filter((u) => u.role === 'admin' && u.status === 'active').length;
      return { rows: [{ cnt } as T], rowCount: 1 };
    }
    if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const found = this.users.find((u) => u.email === email);
      return { rows: found ? ([{ id: found.id }] as T[]) : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT id, password_hash FROM users WHERE id = $1')) {
      const found = this.users.find((u) => u.id === String(params[0]));
      return {
        rows: found ? ([{ id: found.id, password_hash: found.password_hash }] as T[]) : [],
        rowCount: found ? 1 : 0,
      };
    }
    if (sql.includes('FROM users WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const found = this.users.find((u) => u.email === email);
      return { rows: found ? ([{ ...found }] as T[]) : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes('FROM users ORDER BY created_at DESC')) {
      const rows = [...this.users].reverse().map(({ password_hash: _ignored, ...safe }) => safe);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith('INSERT INTO users (')) {
      const now = new Date().toISOString();
      const isInstantB2c = sql.includes("'member', 'active', 'free', NULL, FALSE");
      const isApprovedB2b = sql.includes("'active', 'free', NULL, TRUE");
      let user: MemUser;
      if (isInstantB2c) {
        user = {
          id: String(params[0]),
          email: String(params[1]).toLowerCase(),
          password_hash: String(params[2]),
          display_name: String(params[3]),
          phone: (params[4] as string | null) ?? null,
          role: 'member',
          status: 'active',
          plan: 'free',
          plan_expires_at: null,
          must_change_password: false,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        };
      } else if (isApprovedB2b) {
        user = {
          id: String(params[0]),
          email: String(params[1]).toLowerCase(),
          password_hash: String(params[2]),
          display_name: String(params[3]),
          phone: (params[4] as string | null) ?? null,
          role: String(params[5]) as MemUser['role'],
          status: 'active',
          plan: 'free',
          plan_expires_at: null,
          must_change_password: true,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        };
      } else {
        user = {
          id: String(params[0]),
          email: String(params[1]).toLowerCase(),
          password_hash: String(params[2]),
          display_name: String(params[3]),
          phone: (params[4] as string | null) ?? null,
          role: String(params[5]) as MemUser['role'],
          status: (params[6] as MemUser['status']) ?? 'active',
          plan: (params[7] as MemUser['plan']) ?? 'free',
          plan_expires_at: null,
          must_change_password: false,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        };
      }
      this.users.push(user);
      const { password_hash: _ignored, ...safe } = user;
      return { rows: [safe as T], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE users SET last_login_at = NOW()')) {
      const u = this.users.find((x) => x.id === String(params[0]));
      if (u) u.last_login_at = new Date().toISOString();
      return { rows: [], rowCount: u ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE users SET role = $1')) {
      const role = String(params[0]) as MemUser['role'];
      const u = this.users.find((x) => x.id === String(params[1]));
      if (!u) return { rows: [], rowCount: 0 };
      u.role = role;
      u.updated_at = new Date().toISOString();
      const { password_hash: _ignored, ...safe } = u;
      return { rows: [safe as T], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE users SET plan = $1, plan_expires_at = $2')) {
      const plan = String(params[0]) as MemUser['plan'];
      const expiresAt = (params[1] as string | null) ?? null;
      const u = this.users.find((x) => x.id === String(params[2]));
      if (!u) return { rows: [], rowCount: 0 };
      u.plan = plan;
      u.plan_expires_at = expiresAt;
      u.updated_at = new Date().toISOString();
      const { password_hash: _ignored, ...safe } = u;
      return { rows: [safe as T], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE users SET status = $1')) {
      const status = String(params[0]) as MemUser['status'];
      const u = this.users.find((x) => x.id === String(params[1]));
      if (!u) return { rows: [], rowCount: 0 };
      u.status = status;
      u.updated_at = new Date().toISOString();
      const { password_hash: _ignored, ...safe } = u;
      return { rows: [safe as T], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE users SET password_hash = $1, must_change_password = FALSE')) {
      const u = this.users.find((x) => x.id === String(params[1]));
      if (!u) return { rows: [], rowCount: 0 };
      u.password_hash = String(params[0]);
      u.must_change_password = false;
      u.updated_at = new Date().toISOString();
      return { rows: [{ id: u.id } as T], rowCount: 1 };
    }

    // Sessions
    if (sql.startsWith('INSERT INTO sessions')) {
      this.sessions.push({
        id: String(params[0]),
        user_id: String(params[1]),
        token_hash: String(params[2]),
        expires_at: String(params[5]),
        revoked_at: null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM sessions s INNER JOIN users u ON u.id = s.user_id')) {
      const tokenHash = String(params[0]);
      const s = this.sessions.find(
        (x) => x.token_hash === tokenHash && x.revoked_at === null && new Date(x.expires_at).getTime() > Date.now()
      );
      if (!s) return { rows: [], rowCount: 0 };
      const u = this.users.find((x) => x.id === s.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            session_id: s.id,
            user_id: u.id,
            email: u.email,
            display_name: u.display_name,
            phone: u.phone,
            role: u.role,
            status: u.status,
            plan: u.plan,
            plan_expires_at: u.plan_expires_at,
            must_change_password: u.must_change_password,
            created_at: u.created_at,
            last_login_at: u.last_login_at,
          } as T,
        ],
        rowCount: 1,
      };
    }
    if (sql.startsWith('UPDATE sessions SET last_seen_at = NOW()')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2')) {
      const userId = String(params[0]);
      const keepId = String(params[1]);
      for (const s of this.sessions) {
        if (s.user_id === userId && s.id !== keepId && s.revoked_at === null) {
          s.revoked_at = new Date().toISOString();
        }
      }
      return { rows: [], rowCount: 1 };
    }

    // OTP verifications
    if (sql.startsWith('SELECT created_at FROM email_otp_verifications WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const matches = this.otps.filter((o) => o.email === email);
      const latest = matches[matches.length - 1];
      return { rows: latest ? ([{ created_at: latest.created_at }] as T[]) : [], rowCount: latest ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO email_otp_verifications')) {
      this.otps.push({
        id: String(params[0]),
        email: String(params[1]).toLowerCase(),
        full_name: String(params[2]),
        phone: (params[3] as string | null) ?? null,
        otp_hash: String(params[4]),
        password_hash: (params[5] as string | null) ?? null,
        expires_at: String(params[6]),
        attempts: 0,
        verified_at: null,
        consumed_at: null,
        created_at: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM email_otp_verifications WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const matches = this.otps.filter((o) => o.email === email && o.consumed_at === null);
      const latest = matches[matches.length - 1];
      return { rows: latest ? ([{ ...latest }] as T[]) : [], rowCount: latest ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE email_otp_verifications SET attempts = attempts + 1')) {
      const o = this.otps.find((x) => x.id === String(params[0]));
      if (o) o.attempts++;
      return { rows: [], rowCount: o ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE email_otp_verifications SET verified_at = NOW(), consumed_at = NOW()')) {
      const o = this.otps.find((x) => x.id === String(params[0]));
      if (o) {
        const now = new Date().toISOString();
        o.verified_at = now;
        o.consumed_at = now;
      }
      return { rows: [], rowCount: o ? 1 : 0 };
    }

    // Account requests
    if (sql.startsWith('SELECT id FROM account_requests WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const found = this.accountRequests.find(
        (r) => r.email === email && r.status === 'pending_admin'
      );
      return { rows: found ? ([{ id: found.id }] as T[]) : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO account_requests')) {
      const now = new Date().toISOString();
      const row: MemAccountRequest = {
        id: String(params[0]),
        email: String(params[1]).toLowerCase(),
        full_name: String(params[2]),
        phone: (params[3] as string | null) ?? null,
        status: 'pending_admin',
        otp_verified_at: now,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        created_user_id: null,
        created_at: now,
        updated_at: now,
      };
      this.accountRequests.push(row);
      return { rows: [{ ...row } as T], rowCount: 1 };
    }
    if (sql.includes('FROM account_requests WHERE id = $1')) {
      const found = this.accountRequests.find((r) => r.id === String(params[0]));
      return { rows: found ? ([{ ...found }] as T[]) : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes('FROM account_requests WHERE status = $1')) {
      const status = String(params[0]);
      const rows = this.accountRequests.filter((r) => r.status === status).reverse();
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes('FROM account_requests ORDER BY created_at DESC')) {
      const rows = [...this.accountRequests].reverse();
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("UPDATE account_requests SET status = 'approved'")) {
      const r = this.accountRequests.find((x) => x.id === String(params[3]));
      if (!r) return { rows: [], rowCount: 0 };
      const now = new Date().toISOString();
      r.status = 'approved';
      r.reviewed_by = String(params[0]);
      r.reviewed_at = now;
      r.review_note = (params[1] as string | null) ?? null;
      r.created_user_id = String(params[2]);
      r.updated_at = now;
      return { rows: [{ ...r } as T], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE account_requests SET status = 'rejected'")) {
      const r = this.accountRequests.find((x) => x.id === String(params[2]));
      if (!r) return { rows: [], rowCount: 0 };
      const now = new Date().toISOString();
      r.status = 'rejected';
      r.reviewed_by = String(params[0]);
      r.reviewed_at = now;
      r.review_note = (params[1] as string | null) ?? null;
      r.updated_at = now;
      return { rows: [{ ...r } as T], rowCount: 1 };
    }

    // Content batches (Moderator draft -> Admin approve/reject)
    if (sql.startsWith('INSERT INTO content_batches')) {
      const now = new Date().toISOString();
      const row: MemContentBatch = {
        id: String(params[0]),
        title: String(params[1]),
        default_skill: String(params[2]) as MemContentBatch['default_skill'],
        status: 'draft',
        item_count: Number(params[3]),
        skipped_invalid: Number(params[4]),
        items_json: JSON.parse(String(params[5])) as unknown[],
        submitted_by: String(params[6]),
        reviewed_by: null,
        review_note: null,
        created_at: now,
        updated_at: now,
        reviewed_at: null,
        published_at: null,
      };
      this.contentBatches.push(row);
      return { rows: [{ ...row } as T], rowCount: 1 };
    }
    if (sql.includes('FROM content_batches b LEFT JOIN users u') && sql.includes('WHERE b.id = $1')) {
      const found = this.contentBatches.find((b) => b.id === String(params[0]));
      if (!found) return { rows: [], rowCount: 0 };
      const submitter = this.users.find((u) => u.id === found.submitted_by);
      return {
        rows: [{ ...found, submitted_by_email: submitter?.email ?? null } as T],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM content_batches WHERE id = $1')) {
      const found = this.contentBatches.find((b) => b.id === String(params[0]));
      return { rows: found ? ([{ ...found }] as T[]) : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes('FROM content_batches b LEFT JOIN users u')) {
      let list = [...this.contentBatches];
      if (sql.includes('WHERE b.submitted_by = $1 AND b.status = $2')) {
        list = list.filter((b) => b.submitted_by === String(params[0]) && b.status === String(params[1]));
      } else if (sql.includes('WHERE b.submitted_by = $1')) {
        list = list.filter((b) => b.submitted_by === String(params[0]));
      } else if (sql.includes('WHERE b.status = $1')) {
        list = list.filter((b) => b.status === String(params[0]));
      }
      const rows = list.reverse().map((b) => {
        const submitter = this.users.find((u) => u.id === b.submitted_by);
        return { ...b, submitted_by_email: submitter?.email ?? null };
      });
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("UPDATE content_batches SET status = 'approved'")) {
      const b = this.contentBatches.find((x) => x.id === String(params[2]));
      if (!b) return { rows: [], rowCount: 0 };
      const now = new Date().toISOString();
      b.status = 'approved';
      b.reviewed_by = String(params[0]);
      b.review_note = (params[1] as string | null) ?? null;
      b.reviewed_at = now;
      b.published_at = now;
      b.updated_at = now;
      return { rows: [{ ...b } as T], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE content_batches SET status = 'rejected'")) {
      const b = this.contentBatches.find((x) => x.id === String(params[2]));
      if (!b) return { rows: [], rowCount: 0 };
      const now = new Date().toISOString();
      b.status = 'rejected';
      b.reviewed_by = String(params[0]);
      b.review_note = (params[1] as string | null) ?? null;
      b.reviewed_at = now;
      b.updated_at = now;
      return { rows: [{ ...b } as T], rowCount: 1 };
    }

    // Content items (published)
    if (sql.includes('FROM content_items ORDER BY created_at DESC')) {
      return { rows: [...this.contentItems].reverse() as T[], rowCount: this.contentItems.length };
    }
    if (sql.startsWith('INSERT INTO content_items')) {
      const now = new Date().toISOString();
      const skill = String(params[1]) as MemContentItem['skill'];
      const term = String(params[3]);
      const existing = this.contentItems.find((c) => c.skill === skill && c.term === term);
      const next: MemContentItem = {
        id: existing?.id ?? String(params[0]),
        skill,
        topic: String(params[2]),
        term,
        reading: String(params[4]),
        han_viet: String(params[5]),
        meaning: String(params[6]),
        example_jp: String(params[7]),
        example_reading: (params[8] as string | null) ?? null,
        example_vi: String(params[9]),
        distinction_tip: String(params[10]),
        blank_sentence: (params[11] as string | null) ?? null,
        blank_answer: (params[12] as string | null) ?? null,
        blank_distractors: params[13] ? (JSON.parse(String(params[13])) as string[]) : null,
        created_by: (params[14] as string | null) ?? null,
        created_at: existing?.created_at ?? now,
      };
      if (existing) {
        Object.assign(existing, next);
      } else {
        this.contentItems.push(next);
      }
      return { rows: [{ ...next } as T], rowCount: 1 };
    }

    // Progress/Decks stubs
    if (sql.includes('FROM srs_progress WHERE user_id = $1')) return { rows: [], rowCount: 0 };
    if (sql.includes('FROM daily_review_logs WHERE user_id = $1')) return { rows: [], rowCount: 0 };
    if (sql.includes('FROM user_study_settings WHERE user_id = $1')) return { rows: [], rowCount: 0 };

    // Audit logs
    if (sql.startsWith('INSERT INTO audit_logs')) {
      this.auditLogs.push({
        action: String(params[2]),
        outcome: String(params[3]),
        metadata: JSON.parse(String(params[6] ?? '{}')) as Record<string, unknown>,
      });
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unhandled SQL in RbacInMemoryDb: ${sql}`);
  }
}

async function login(baseUrl: string, email: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as { token?: string; user?: Record<string, unknown> };
  return { status: res.status, body };
}

test('migrations 003 & 004 define 4-role constraint, plans, OTP password_hash, account_requests, and content_batches', async () => {
  const sql003 = await fs.readFile(
    path.resolve(__dirname, '../db/migrations/003_rbac_and_registration.sql'),
    'utf-8'
  );
  assert.match(sql003, /CHECK\s*\(role\s+IN\s*\('member',\s*'moderator',\s*'admin'\)\)/i);
  assert.match(sql003, /CREATE TABLE IF NOT EXISTS\s+email_otp_verifications\b/i);
  assert.match(sql003, /CREATE TABLE IF NOT EXISTS\s+account_requests\b/i);

  const sql004 = await fs.readFile(
    path.resolve(__dirname, '../db/migrations/004_b2c_plans_and_content_drafts.sql'),
    'utf-8'
  );
  assert.match(sql004, /ADD COLUMN IF NOT EXISTS\s+plan\b/i);
  assert.match(sql004, /ADD COLUMN IF NOT EXISTS\s+plan_expires_at\b/i);
  assert.match(sql004, /ADD COLUMN IF NOT EXISTS\s+password_hash\b/i);
  assert.match(sql004, /CREATE TABLE IF NOT EXISTS\s+content_batches\b/i);
});

test('B2C default mode (REQUIRE_ADMIN_APPROVAL=false): config, cooldown 429, instant OTP activation (member/free), immediate decks & progress access', async () => {
  const prevApproval = process.env.REQUIRE_ADMIN_APPROVAL;
  const prevCooldown = process.env.OTP_RESEND_COOLDOWN_SECONDS;
  process.env.REQUIRE_ADMIN_APPROVAL = 'false';
  process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';

  const db = new RbacInMemoryDb();
  const sentEmails: MailMessage[] = [];
  const spyMailer: Mailer = {
    async send(msg) {
      sentEmails.push(msg);
      return { delivered: true, channel: 'smtp', messageId: `smtp-${sentEmails.length}` };
    },
  };

  const app = createApp({ getDb: () => db, mailer: spyMailer });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Public config reports B2C mode
    const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as { requireAdminApproval: boolean; otpResendCooldownSeconds: number };
    assert.equal(cfg.requireAdminApproval, false);
    assert.equal(cfg.otpResendCooldownSeconds, 60);

    // 2. B2C request-otp requires password >= 8 chars
    const noPwRes = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'b2c@jlptn2.local', fullName: 'B2C Learner' }),
    });
    assert.equal(noPwRes.status, 400);

    // 3. Valid B2C request-otp sends OTP via SMTP and enforces 429 cooldown
    const reqRes = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'b2c@jlptn2.local',
        fullName: 'B2C Learner',
        password: 'B2cPassword!2026',
      }),
    });
    assert.equal(reqRes.status, 200);
    assert.equal(sentEmails.length, 1);
    const otpCode = sentEmails[0].text.match(/\b(\d{6})\b/)![1];

    const cooldownRes = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'b2c@jlptn2.local',
        fullName: 'B2C Learner',
        password: 'B2cPassword!2026',
      }),
    });
    assert.equal(cooldownRes.status, 429);

    // 4. Verify OTP activates member immediately with plan='free' + returns cookie & Bearer token
    const verifyRes = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'b2c@jlptn2.local', otp: otpCode }),
    });
    assert.equal(verifyRes.status, 201);
    const setCookie = verifyRes.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /jlptn2_session=/);
    const verifyJson = (await verifyRes.json()) as {
      mode: string;
      token: string;
      user: { role: string; plan: string; planExpiresAt: string | null; mustChangePassword: boolean };
    };
    assert.equal(verifyJson.mode, 'instant');
    assert.equal(verifyJson.user.role, 'member');
    assert.equal(verifyJson.user.plan, 'free');
    assert.equal(verifyJson.user.planExpiresAt, null);
    assert.equal(verifyJson.user.mustChangePassword, false);

    // 5. Immediate access to /api/decks and /api/progress
    const decksRes = await fetch(`${baseUrl}/api/decks`, {
      headers: { Authorization: `Bearer ${verifyJson.token}` },
    });
    assert.equal(decksRes.status, 200);

    const progRes = await fetch(`${baseUrl}/api/progress`, {
      headers: { Authorization: `Bearer ${verifyJson.token}` },
    });
    assert.equal(progRes.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (prevApproval === undefined) delete process.env.REQUIRE_ADMIN_APPROVAL;
    else process.env.REQUIRE_ADMIN_APPROVAL = prevApproval;
    if (prevCooldown === undefined) delete process.env.OTP_RESEND_COOLDOWN_SECONDS;
    else process.env.OTP_RESEND_COOLDOWN_SECONDS = prevCooldown;
  }
});

test('4-role RBAC matrix, plan management, last-admin protection, and moderator draft -> admin approve/reject workflow', async () => {
  const db = new RbacInMemoryDb();
  const admin = await db.seedUser('admin@jlptn2.local', 'AdminPass123!', 'admin');
  await db.seedUser('mod@jlptn2.local', 'ModPass123!', 'moderator');
  const member = await db.seedUser('member@jlptn2.local', 'MemberPass123!', 'member');

  const app = createApp({ getDb: () => db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Guest gets 401
    for (const [method, url] of [
      ['GET', '/api/content'],
      ['GET', '/api/content/export'],
      ['POST', '/api/content/batches'],
      ['GET', '/api/admin/account-requests'],
    ] as const) {
      const res = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? '{}' : undefined,
      });
      assert.equal(res.status, 401, `Guest should get 401 on ${method} ${url}`);
    }

    const adminToken = (await login(baseUrl, 'admin@jlptn2.local', 'AdminPass123!')).body.token!;
    const modToken = (await login(baseUrl, 'mod@jlptn2.local', 'ModPass123!')).body.token!;
    const memberToken = (await login(baseUrl, 'member@jlptn2.local', 'MemberPass123!')).body.token!;

    // Member is blocked (403) from export, submitting draft batches, and plan updates
    const memberExport = await fetch(`${baseUrl}/api/content/export`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(memberExport.status, 403);

    const memberBatch = await fetch(`${baseUrl}/api/content/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ items: [{ skill: 'vocab', term: '試みる', meaning: 'Thử' }] }),
    });
    assert.equal(memberBatch.status, 403);

    const memberPlanUpdate = await fetch(`${baseUrl}/api/admin/users/${member.id}/plan`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ plan: 'pro' }),
    });
    assert.equal(memberPlanUpdate.status, 403);

    // Moderator submits a draft batch -> NOT visible in GET /api/content yet!
    const modSubmit = await fetch(`${baseUrl}/api/content/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({
        title: 'Gói từ vựng N2 đợt 1',
        defaultSkill: 'vocab',
        items: [
          { skill: 'vocab', term: '試みる', reading: 'こころみる', meaning: 'Thử làm' },
          { skill: 'grammar', term: '〜に際して', reading: '〜にさいして', meaning: 'Nhân dịp' },
          { skill: 'kanji', term: '迅速', reading: 'じんそく', hanViet: 'TẤN TỐC', meaning: 'Nhanh chóng' },
        ],
      }),
    });
    assert.equal(modSubmit.status, 201);
    const modSubmitJson = (await modSubmit.json()) as { status: string; batch: { id: string } };
    assert.equal(modSubmitJson.status, 'draft');
    const batch1Id = modSubmitJson.batch.id;

    // Member still sees 0 published items before admin approval
    const beforeApprove = await fetch(`${baseUrl}/api/content`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(beforeApprove.status, 200);
    assert.equal(((await beforeApprove.json()) as { items: unknown[] }).items.length, 0);

    // Moderator cannot self-approve (403)
    const modSelfApprove = await fetch(`${baseUrl}/api/content/batches/${batch1Id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(modSelfApprove.status, 403);

    // Admin approves batch1 -> published to content_items -> member can now read all 3 items
    const adminApprove = await fetch(`${baseUrl}/api/content/batches/${batch1Id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ note: 'Đạt chuẩn N2' }),
    });
    assert.equal(adminApprove.status, 200);
    const approveJson = (await adminApprove.json()) as { publishedCount: number };
    assert.equal(approveJson.publishedCount, 3);

    const afterApprove = await fetch(`${baseUrl}/api/content`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(((await afterApprove.json()) as { items: unknown[] }).items.length, 3);

    // Moderator can export published content (200)
    const modExport = await fetch(`${baseUrl}/api/content/export`, {
      headers: { Authorization: `Bearer ${modToken}` },
    });
    assert.equal(modExport.status, 200);
    assert.equal(((await modExport.json()) as { count: number }).count, 3);

    // Moderator submits batch2 -> Admin rejects with note -> content_items count stays 3
    const modSubmit2 = await fetch(`${baseUrl}/api/content/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${modToken}` },
      body: JSON.stringify({
        title: 'Gói lỗi',
        items: [{ skill: 'vocab', term: '仮', meaning: 'Tạm' }],
      }),
    });
    const batch2Id = ((await modSubmit2.json()) as { batch: { id: string } }).batch.id;

    const adminReject = await fetch(`${baseUrl}/api/content/batches/${batch2Id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ note: 'Thiếu ví dụ minh họa' }),
    });
    assert.equal(adminReject.status, 200);
    assert.equal(db.contentItems.length, 3);

    // Admin updates member plan -> pro with expiry, then back to free
    const proRes = await fetch(`${baseUrl}/api/admin/users/${member.id}/plan`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ plan: 'pro', planExpiresAt: '2027-12-31' }),
    });
    assert.equal(proRes.status, 200);
    const proJson = (await proRes.json()) as { user: { plan: string; planExpiresAt: string | null } };
    assert.equal(proJson.user.plan, 'pro');
    assert.ok(proJson.user.planExpiresAt?.startsWith('2027-12-31'));

    const freeRes = await fetch(`${baseUrl}/api/admin/users/${member.id}/plan`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ plan: 'free' }),
    });
    assert.equal(freeRes.status, 200);
    const freeJson = (await freeRes.json()) as { user: { plan: string; planExpiresAt: string | null } };
    assert.equal(freeJson.user.plan, 'free');
    assert.equal(freeJson.user.planExpiresAt, null);

    // Last active admin cannot be demoted or disabled (400)
    const demoteSelf = await fetch(`${baseUrl}/api/admin/users/${admin.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'member' }),
    });
    assert.equal(demoteSelf.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('B2B mode (REQUIRE_ADMIN_APPROVAL=true): OTP -> pending_admin -> admin reject & approve -> generated password -> login -> change password', async () => {
  const prevApproval = process.env.REQUIRE_ADMIN_APPROVAL;
  process.env.REQUIRE_ADMIN_APPROVAL = 'true';

  const db = new RbacInMemoryDb();
  await db.seedUser('admin@jlptn2.local', 'AdminPass123!', 'admin');

  const sentEmails: MailMessage[] = [];
  const spyMailer: Mailer = {
    async send(msg) {
      sentEmails.push(msg);
      return { delivered: true, channel: 'outbox', messageId: `msg-${sentEmails.length}` };
    },
  };

  const app = createApp({ getDb: () => db, mailer: spyMailer });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const reqOtp = await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'applicant@jlptn2.local',
        fullName: 'Nguyen Van Hoc Vien',
        phone: '0901234567',
      }),
    });
    assert.equal(reqOtp.status, 200);
    const reqOtpText = await reqOtp.text();
    const otpCode = sentEmails[0].text.match(/\b(\d{6})\b/)![1];
    assert.equal(reqOtpText.includes(otpCode), false, 'OTP must not leak in HTTP response');

    const verifyRes = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'applicant@jlptn2.local', otp: otpCode }),
    });
    assert.equal(verifyRes.status, 201);
    const verifyBody = (await verifyRes.json()) as {
      mode: string;
      request: { id: string; status: string };
    };
    assert.equal(verifyBody.mode, 'pending_admin');
    assert.equal(verifyBody.request.status, 'pending_admin');

    const adminToken = (await login(baseUrl, 'admin@jlptn2.local', 'AdminPass123!')).body.token!;
    const approveRes = await fetch(
      `${baseUrl}/api/admin/account-requests/${verifyBody.request.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: 'member', note: 'OK' }),
      }
    );
    assert.equal(approveRes.status, 200);
    const approveText = await approveRes.text();
    const approvedEmail = sentEmails.find((m) => m.kind === 'account_approved')!;
    const generatedPassword = approvedEmail.text.match(/Mật khẩu tạm thời:\s*(\S+)/)![1];
    assert.equal(approveText.includes(generatedPassword), false);
    assert.equal(JSON.stringify(db.auditLogs).includes(generatedPassword), false);

    const firstLogin = await login(baseUrl, 'applicant@jlptn2.local', generatedPassword);
    assert.equal(firstLogin.status, 200);
    assert.equal(firstLogin.body.user?.mustChangePassword, true);
    assert.equal(firstLogin.body.user?.plan, 'free');

    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firstLogin.body.token!}`,
      },
      body: JSON.stringify({
        currentPassword: generatedPassword,
        newPassword: 'MyNewPersonalPassword!2026',
      }),
    });
    assert.equal(changeRes.status, 200);

    const newPwLogin = await login(baseUrl, 'applicant@jlptn2.local', 'MyNewPersonalPassword!2026');
    assert.equal(newPwLogin.status, 200);
    assert.equal(newPwLogin.body.user?.mustChangePassword, false);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (prevApproval === undefined) delete process.env.REQUIRE_ADMIN_APPROVAL;
    else process.env.REQUIRE_ADMIN_APPROVAL = prevApproval;
  }
});

test('createDefaultMailer supports real SMTP transport channel and safe dev outbox fallback', async () => {
  const captured: Array<{ from: string; to: string; subject: string; text: string }> = [];
  const smtpMailer = createDefaultMailer({
    smtpTransport: {
      async sendMail(opts) {
        captured.push(opts);
        return { messageId: '<smtp-test-id@jlptn2.local>' };
      },
    },
  });

  const smtpRes = await smtpMailer.send({
    to: 'user@example.com',
    kind: 'otp',
    subject: 'OTP Test',
    text: 'Code: 987654',
  });
  assert.equal(smtpRes.delivered, true);
  assert.equal(smtpRes.channel, 'smtp');
  assert.equal(smtpRes.messageId, '<smtp-test-id@jlptn2.local>');
  assert.equal(captured.length, 1);
  assert.equal(captured[0].to, 'user@example.com');

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jlptn2-outbox-'));
  const outboxFile = path.join(tempDir, 'mail-outbox.jsonl');
  try {
    const outboxMailer = createDefaultMailer({ outboxFile });
    const outRes = await outboxMailer.send({
      to: 'dev@jlptn2.local',
      kind: 'otp',
      subject: 'Test OTP',
      text: 'OTP: 654321',
    });
    assert.equal(outRes.delivered, true);
    assert.equal(outRes.channel, 'outbox');
    const content = await fs.readFile(outboxFile, 'utf-8');
    const parsed = JSON.parse(content.trim()) as { to: string; kind: string };
    assert.equal(parsed.to, 'dev@jlptn2.local');
    assert.equal(parsed.kind, 'otp');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
