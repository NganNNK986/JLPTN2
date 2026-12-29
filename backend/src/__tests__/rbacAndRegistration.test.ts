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
      const hasMustChange = sql.includes('must_change_password');
      const user: MemUser = {
        id: String(params[0]),
        email: String(params[1]).toLowerCase(),
        password_hash: String(params[2]),
        display_name: String(params[3]),
        phone: (params[4] as string | null) ?? null,
        role: String(params[5]) as MemUser['role'],
        status: hasMustChange ? 'active' : ((params[6] as MemUser['status']) ?? 'active'),
        must_change_password: hasMustChange,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      };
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
    if (sql.startsWith('INSERT INTO email_otp_verifications')) {
      this.otps.push({
        id: String(params[0]),
        email: String(params[1]).toLowerCase(),
        full_name: String(params[2]),
        phone: (params[3] as string | null) ?? null,
        otp_hash: String(params[4]),
        expires_at: String(params[5]),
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

    // Content items (Moderator/Admin JSON ingestion)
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

test('migration 003_rbac_and_registration.sql defines 4-role constraint, OTP, account_requests, and content_items', async () => {
  const sqlPath = path.resolve(__dirname, '../db/migrations/003_rbac_and_registration.sql');
  const sql = await fs.readFile(sqlPath, 'utf-8');

  assert.match(sql, /CHECK\s*\(role\s+IN\s*\('member',\s*'moderator',\s*'admin'\)\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+email_otp_verifications\b/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+account_requests\b/i);
  assert.match(sql, /pending_admin/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+content_items\b/i);
});

test('4-role RBAC matrix (guest 401, member/moderator/admin 403) and moderator JSON content import', async () => {
  const db = new RbacInMemoryDb();
  await db.seedUser('admin@jlptn2.local', 'AdminPass123!', 'admin');
  await db.seedUser('mod@jlptn2.local', 'ModPass123!', 'moderator');
  const member = await db.seedUser('member@jlptn2.local', 'MemberPass123!', 'member');

  const app = createApp({ getDb: () => db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Guest receives 401 across all protected routes
    for (const [method, url] of [
      ['GET', '/api/content'],
      ['POST', '/api/content/import'],
      ['GET', '/api/admin/account-requests'],
      ['POST', '/api/auth/change-password'],
    ] as const) {
      const res = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? '{}' : undefined,
      });
      assert.equal(res.status, 401, `Guest should get 401 on ${method} ${url}`);
    }

    const adminLogin = await login(baseUrl, 'admin@jlptn2.local', 'AdminPass123!');
    const modLogin = await login(baseUrl, 'mod@jlptn2.local', 'ModPass123!');
    const memberLogin = await login(baseUrl, 'member@jlptn2.local', 'MemberPass123!');
    const adminToken = adminLogin.body.token!;
    const modToken = modLogin.body.token!;
    const memberToken = memberLogin.body.token!;

    // 2. Member can read /api/content (200) but gets 403 on moderator import and admin routes
    const memberRead = await fetch(`${baseUrl}/api/content`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(memberRead.status, 200);

    const memberImport = await fetch(`${baseUrl}/api/content/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        items: [{ skill: 'vocab', term: '試みる', reading: 'こころみる', meaning: 'Thử nghiệm' }],
      }),
    });
    assert.equal(memberImport.status, 403);

    const memberAdmin = await fetch(`${baseUrl}/api/admin/account-requests`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(memberAdmin.status, 403);

    // 3. Moderator can import JSON (vocab, grammar, kanji) -> 201, but gets 403 on /api/admin/*
    const modImport = await fetch(`${baseUrl}/api/content/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${modToken}`,
      },
      body: JSON.stringify({
        defaultTopic: 'Đợt nhập Moderator',
        items: [
          { skill: 'vocab', term: '試みる', reading: 'こころみる', meaning: 'Thử làm' },
          { skill: 'grammar', term: '〜に際して', reading: '〜にさいして', meaning: 'Nhân dịp' },
          { skill: 'kanji', term: '迅速', reading: 'じんそく', hanViet: 'TẤN TỐC', meaning: 'Nhanh chóng' },
        ],
      }),
    });
    assert.equal(modImport.status, 201);
    const modImportJson = (await modImport.json()) as { importedCount: number; items: unknown[] };
    assert.equal(modImportJson.importedCount, 3);
    assert.equal(modImportJson.items.length, 3);

    const modAdmin = await fetch(`${baseUrl}/api/admin/account-requests`, {
      headers: { Authorization: `Bearer ${modToken}` },
    });
    assert.equal(modAdmin.status, 403);

    // 4. Admin can promote member -> moderator via PATCH /api/admin/users/:id/role
    const promoteRes = await fetch(`${baseUrl}/api/admin/users/${member.id}/role`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ role: 'moderator' }),
    });
    assert.equal(promoteRes.status, 200);
    const promoteJson = (await promoteRes.json()) as { user: { role: string } };
    assert.equal(promoteJson.user.role, 'moderator');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('full OTP registration -> pending_admin -> admin reject & approve -> generated password -> login -> change password', async () => {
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
    // 1. Guest requests OTP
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
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].kind, 'otp');
    const otpMatch = sentEmails[0].text.match(/\b(\d{6})\b/);
    assert.ok(otpMatch, 'OTP email must contain 6-digit OTP');
    const otpCode = otpMatch[1];
    // Ensure OTP is NOT leaked in HTTP response
    assert.equal(reqOtpText.includes(otpCode), false, 'OTP must not leak in HTTP response');

    // 2. Wrong OTP fails with 400
    const badOtp = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'applicant@jlptn2.local', otp: '000000' }),
    });
    assert.equal(badOtp.status, 400);

    // 3. Valid OTP creates account_requests with status pending_admin
    const verifyRes = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'applicant@jlptn2.local', otp: otpCode }),
    });
    assert.equal(verifyRes.status, 201);
    const verifyBody = (await verifyRes.json()) as {
      request: { id: string; status: string; email: string };
    };
    assert.equal(verifyBody.request.status, 'pending_admin');
    const approvedRequestId = verifyBody.request.id;

    // Also create a second request to test rejection
    await fetch(`${baseUrl}/api/auth/register/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rejectme@jlptn2.local', fullName: 'Reject User' }),
    });
    const otp2 = sentEmails[1].text.match(/\b(\d{6})\b/)![1];
    const verify2 = await fetch(`${baseUrl}/api/auth/register/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rejectme@jlptn2.local', otp: otp2 }),
    });
    const rejectedRequestId = ((await verify2.json()) as { request: { id: string } }).request.id;

    // 4. Admin lists pending requests
    const adminLogin = await login(baseUrl, 'admin@jlptn2.local', 'AdminPass123!');
    const adminToken = adminLogin.body.token!;

    const listPending = await fetch(`${baseUrl}/api/admin/account-requests?status=pending_admin`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listPending.status, 200);
    const pendingJson = (await listPending.json()) as { requests: Array<{ id: string }> };
    assert.equal(pendingJson.requests.length, 2);

    // 5. Admin rejects second request
    const rejectRes = await fetch(
      `${baseUrl}/api/admin/account-requests/${rejectedRequestId}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ note: 'Chưa đủ thông tin lớp học' }),
      }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(
      db.users.some((u) => u.email === 'rejectme@jlptn2.local'),
      false
    );

    // 6. Admin approves first request -> password sent via mailer, NEVER leaked in HTTP response or audit_logs
    const approveRes = await fetch(
      `${baseUrl}/api/admin/account-requests/${approvedRequestId}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ role: 'member', note: 'Chào mừng vào lớp N2' }),
      }
    );
    assert.equal(approveRes.status, 200);
    const approveText = await approveRes.text();
    const approvedEmail = sentEmails.find(
      (m) => m.kind === 'account_approved' && m.to === 'applicant@jlptn2.local'
    );
    assert.ok(approvedEmail, 'Approval email must be sent');
    const pwMatch = approvedEmail.text.match(/Mật khẩu tạm thời:\s*(\S+)/);
    assert.ok(pwMatch, 'Approval email must contain generated temporary password');
    const generatedPassword = pwMatch[1];
    assert.ok(generatedPassword.length >= 12);
    assert.equal(approveText.includes(generatedPassword), false, 'Password must not leak in HTTP response');
    assert.equal(
      JSON.stringify(db.auditLogs).includes(generatedPassword),
      false,
      'Password must not leak in audit_logs'
    );

    // 7. Approved user logs in with generated password -> mustChangePassword = true
    const firstLogin = await login(baseUrl, 'applicant@jlptn2.local', generatedPassword);
    assert.equal(firstLogin.status, 200);
    assert.equal(firstLogin.body.user?.role, 'member');
    assert.equal(firstLogin.body.user?.mustChangePassword, true);
    const userToken = firstLogin.body.token!;

    // 8. User changes password -> old password fails, new password succeeds & mustChangePassword = false
    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        currentPassword: generatedPassword,
        newPassword: 'MyNewPersonalPassword!2026',
      }),
    });
    assert.equal(changeRes.status, 200);

    const oldPwLogin = await login(baseUrl, 'applicant@jlptn2.local', generatedPassword);
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await login(baseUrl, 'applicant@jlptn2.local', 'MyNewPersonalPassword!2026');
    assert.equal(newPwLogin.status, 200);
    assert.equal(newPwLogin.body.user?.mustChangePassword, false);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('createDefaultMailer writes safe local dev outbox JSONL file without throwing', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jlptn2-outbox-'));
  const outboxFile = path.join(tempDir, 'mail-outbox.jsonl');
  try {
    const mailer = createDefaultMailer({ outboxFile });
    const result = await mailer.send({
      to: 'dev@jlptn2.local',
      kind: 'otp',
      subject: 'Test OTP',
      text: 'OTP: 654321',
    });
    assert.equal(result.delivered, true);
    assert.equal(result.channel, 'outbox');
    const content = await fs.readFile(outboxFile, 'utf-8');
    const parsed = JSON.parse(content.trim()) as { to: string; kind: string };
    assert.equal(parsed.to, 'dev@jlptn2.local');
    assert.equal(parsed.kind, 'otp');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
