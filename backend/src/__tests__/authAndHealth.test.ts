import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseCookies,
  verifyPassword,
} from '../auth/crypto';
import { type DbQueryable, type DbQueryResult, sanitizeErrorMessage } from '../db/pool';
import { seedInitialAdmin } from '../db/seed';
import { createApp } from '../server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FakeUser {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  phone: string | null;
  role: 'admin' | 'moderator' | 'member';
  status: 'active' | 'disabled';
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

interface FakeSession {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip_address: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  last_seen_at: string;
}

interface FakeAuditLog {
  id: number;
  actor_user_id: string | null;
  target_user_id: string | null;
  action: string;
  outcome: 'success' | 'failure';
  ip_address: string | null;
  user_agent: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

class InMemoryDb implements DbQueryable {
  users: FakeUser[] = [];
  sessions: FakeSession[] = [];
  auditLogs: FakeAuditLog[] = [];
  srsProgress: Array<Record<string, unknown>> = [];
  shouldFail = false;

  async query<T = Record<string, unknown>>(
    text: string,
    params: unknown[] = []
  ): Promise<DbQueryResult<T>> {
    if (this.shouldFail) {
      throw new Error('connect ECONNREFUSED postgresql://postgres:supersecret@localhost:5432/jlptn2');
    }

    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql === 'SELECT 1') {
      return { rows: [{ '?column?': 1 } as T], rowCount: 1 };
    }

    if (sql.startsWith('SELECT role, status FROM users WHERE id = $1')) {
      const match = this.users.find((u) => u.id === String(params[0]));
      return {
        rows: match ? ([{ role: match.role, status: match.status }] as T[]) : [],
        rowCount: match ? 1 : 0,
      };
    }

    if (sql.includes("SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND status = 'active'")) {
      const cnt = this.users.filter((u) => u.role === 'admin' && u.status === 'active').length;
      return { rows: [{ cnt } as T], rowCount: 1 };
    }

    if (sql.startsWith('SELECT id FROM users WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const match = this.users.find((u) => u.email.toLowerCase() === email);
      return {
        rows: match ? ([{ id: match.id }] as T[]) : [],
        rowCount: match ? 1 : 0,
      };
    }

    if (sql.includes('FROM users WHERE LOWER(email) = $1') && sql.includes('password_hash')) {
      const email = String(params[0]).toLowerCase();
      const match = this.users.find((u) => u.email.toLowerCase() === email);
      return {
        rows: match ? ([{ ...match }] as T[]) : [],
        rowCount: match ? 1 : 0,
      };
    }

    if (sql.includes('FROM users ORDER BY created_at DESC')) {
      const rows = [...this.users].reverse().map(({ password_hash: _ignored, ...safe }) => safe);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO users (')) {
      const hasPhone = sql.includes('phone');
      const id = String(params[0]);
      const email = String(params[1]).toLowerCase();
      const password_hash = String(params[2]);
      const display_name = String(params[3]);
      const phone = hasPhone ? ((params[4] as string | null) ?? null) : null;
      const role = (hasPhone ? params[5] : params[4])
        ? (String(hasPhone ? params[5] : params[4]) as 'admin' | 'moderator' | 'member')
        : 'admin';
      const status = (hasPhone ? params[6] : params[5])
        ? (String(hasPhone ? params[6] : params[5]) as 'active' | 'disabled')
        : 'active';

      if (this.users.some((u) => u.email.toLowerCase() === email)) {
        if (sql.includes('ON CONFLICT (email) DO NOTHING')) {
          return { rows: [], rowCount: 0 };
        }
        throw new Error('duplicate key value violates unique constraint');
      }

      const now = new Date().toISOString();
      const user: FakeUser = {
        id,
        email,
        password_hash,
        display_name,
        phone,
        role,
        status,
        must_change_password: false,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      };
      this.users.push(user);
      const { password_hash: _ignored, ...safe } = user;
      return { rows: [safe as T], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)')) {
      const now = new Date().toISOString();
      const session: FakeSession = {
        id: String(params[0]),
        user_id: String(params[1]),
        token_hash: String(params[2]),
        user_agent: (params[3] as string | null) ?? null,
        ip_address: (params[4] as string | null) ?? null,
        expires_at: String(params[5]),
        revoked_at: null,
        created_at: now,
        last_seen_at: now,
      };
      this.sessions.push(session);
      return { rows: [], rowCount: 1 };
    }

    if (sql.includes('FROM sessions s INNER JOIN users u ON u.id = s.user_id')) {
      const tokenHash = String(params[0]);
      const nowMs = Date.now();
      const session = this.sessions.find(
        (s) =>
          s.token_hash === tokenHash &&
          s.revoked_at === null &&
          new Date(s.expires_at).getTime() > nowMs
      );
      if (!session) {
        return { rows: [], rowCount: 0 };
      }
      const user = this.users.find((u) => u.id === session.user_id);
      if (!user) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [
          {
            session_id: session.id,
            user_id: user.id,
            email: user.email,
            display_name: user.display_name,
            role: user.role,
            status: user.status,
            created_at: user.created_at,
            last_login_at: user.last_login_at,
          } as T,
        ],
        rowCount: 1,
      };
    }

    if (sql.startsWith('UPDATE sessions SET last_seen_at = NOW() WHERE id = $1')) {
      const id = String(params[0]);
      const session = this.sessions.find((s) => s.id === id);
      if (session) {
        session.last_seen_at = new Date().toISOString();
      }
      return { rows: [], rowCount: session ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1')) {
      const tokenHash = String(params[0]);
      const session = this.sessions.find(
        (s) => s.token_hash === tokenHash && s.revoked_at === null
      );
      if (!session) {
        return { rows: [], rowCount: 0 };
      }
      session.revoked_at = new Date().toISOString();
      return { rows: [{ user_id: session.user_id } as T], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1')) {
      const userId = String(params[0]);
      let count = 0;
      for (const s of this.sessions) {
        if (s.user_id === userId && s.revoked_at === null) {
          s.revoked_at = new Date().toISOString();
          count++;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (sql.startsWith('UPDATE users SET last_login_at = NOW()')) {
      const id = String(params[0]);
      const user = this.users.find((u) => u.id === id);
      if (user) {
        user.last_login_at = new Date().toISOString();
      }
      return { rows: [], rowCount: user ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE users SET status = $1')) {
      const nextStatus = String(params[0]) as 'active' | 'disabled';
      const id = String(params[1]);
      const user = this.users.find((u) => u.id === id);
      if (!user) {
        return { rows: [], rowCount: 0 };
      }
      user.status = nextStatus;
      user.updated_at = new Date().toISOString();
      const { password_hash: _ignored, ...safe } = user;
      return { rows: [safe as T], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE users SET password_hash = $1')) {
      const passwordHash = String(params[0]);
      const id = String(params[1]);
      const user = this.users.find((u) => u.id === id);
      if (!user) {
        return { rows: [], rowCount: 0 };
      }
      user.password_hash = passwordHash;
      user.updated_at = new Date().toISOString();
      return { rows: [{ id: user.id } as T], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO audit_logs')) {
      const entry: FakeAuditLog = {
        id: this.auditLogs.length + 1,
        actor_user_id: (params[0] as string | null) ?? null,
        target_user_id: (params[1] as string | null) ?? null,
        action: String(params[2]),
        outcome: String(params[3]) as 'success' | 'failure',
        ip_address: (params[4] as string | null) ?? null,
        user_agent: (params[5] as string | null) ?? null,
        metadata: JSON.parse(String(params[6] ?? '{}')) as Record<string, unknown>,
        created_at: new Date().toISOString(),
      };
      this.auditLogs.push(entry);
      return { rows: [], rowCount: 1 };
    }

    if (sql.includes('FROM srs_progress WHERE user_id = $1')) {
      const userId = String(params[0]);
      const rows = this.srsProgress.filter((r) => r.user_id === userId);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.includes('FROM daily_review_logs WHERE user_id = $1')) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('FROM user_study_settings WHERE user_id = $1')) {
      return { rows: [], rowCount: 0 };
    }

    throw new Error(`Unhandled SQL in InMemoryDb: ${sql}`);
  }
}

async function withServer(
  db: DbQueryable | null,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = createApp({ getDb: () => db });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('scrypt password hashing, token hashing, cookie parser, and error sanitizer work securely', async () => {
  const hash = await hashPassword('N2-Strong-Pass!');
  assert.ok(hash.startsWith('scrypt$16384$8$1$'));
  assert.equal(await verifyPassword('N2-Strong-Pass!', hash), true);
  assert.equal(await verifyPassword('Wrong-Pass!', hash), false);
  assert.equal(await verifyPassword('anything', 'invalid-hash-format'), false);

  const token = generateSessionToken();
  assert.ok(token.length >= 32);
  const hashed = hashSessionToken(token);
  assert.equal(hashed.length, 64);
  assert.notEqual(hashed, token);

  const cookies = parseCookies('a=1; jlptn2_session=tok%3D123; theme=dark');
  assert.equal(cookies.jlptn2_session, 'tok=123');
  assert.equal(cookies.theme, 'dark');

  const sanitized = sanitizeErrorMessage(
    new Error('failed connecting to postgresql://admin:mysecret@db.local:5432/jlptn2 password=abc')
  );
  assert.equal(sanitized.includes('mysecret'), false);
  assert.equal(sanitized.includes('postgresql://'), false);
  assert.ok(sanitized.includes('[REDACTED_DATABASE_URL]'));
});

test('migration 001_init.sql defines all 5 required tables, columns, foreign keys, and indexes', async () => {
  const sqlPath = path.resolve(__dirname, '../db/migrations/001_init.sql');
  const sql = await fs.readFile(sqlPath, 'utf-8');

  for (const table of ['users', 'sessions', 'byok_keys', 'srs_progress', 'audit_logs']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS\\s+${table}\\b`, 'i'));
  }
  assert.match(sql, /\bciphertext\b/i);
  assert.match(sql, /\biv\b/i);
  assert.match(sql, /\bauth_tag\b/i);
  assert.match(sql, /REFERENCES\s+users\(id\)/i);
  assert.match(sql, /CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/i);
});

test('GET /api/health pings PostgreSQL (200 when up, 503 when down without leaking secrets)', async () => {
  const db = new InMemoryDb();

  await withServer(db, async (baseUrl) => {
    const okRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as Record<string, unknown>;
    assert.equal(okBody.ok, true);
    assert.equal(okBody.db, 'up');

    db.shouldFail = true;
    const downRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(downRes.status, 503);
    const downText = await downRes.text();
    assert.equal(downText.includes('supersecret'), false);
    assert.equal(downText.includes('postgresql://'), false);
    const downBody = JSON.parse(downText) as Record<string, unknown>;
    assert.equal(downBody.ok, false);
    assert.equal(downBody.db, 'down');
  });
});

test('protected routes return 401 when unauthenticated', async () => {
  const db = new InMemoryDb();
  await withServer(db, async (baseUrl) => {
    const cases: Array<{ method: string; url: string }> = [
      { method: 'GET', url: '/api/decks' },
      { method: 'GET', url: '/api/progress' },
      { method: 'POST', url: '/api/gemini/generate-pack' },
      { method: 'GET', url: '/api/gemini/unknown' },
      { method: 'POST', url: '/api/generate-pack' },
      { method: 'POST', url: '/api/generate-exam-from-source' },
      { method: 'GET', url: '/api/auth/me' },
      { method: 'GET', url: '/api/admin/users' },
    ];

    for (const c of cases) {
      const res = await fetch(`${baseUrl}${c.url}`, {
        method: c.method,
        headers: { 'Content-Type': 'application/json' },
        body: c.method === 'POST' ? '{}' : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${c.method} ${c.url}, got ${res.status}`);
    }

    // Confirm no open self-registration endpoint exists
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new@example.com', password: 'Password123!' }),
    });
    assert.equal(regRes.status, 404);
  });
});

test('full admin-provisioned auth, RBAC 403, disable/reset, logout, and audit_logs lifecycle', async () => {
  const db = new InMemoryDb();

  // 1. Idempotent admin seed
  const seed1 = await seedInitialAdmin(db, {
    email: 'admin@jlptn2.local',
    password: 'AdminPassword123!',
    displayName: 'Root Admin',
  });
  assert.equal(seed1.created, true);

  const seed2 = await seedInitialAdmin(db, {
    email: 'ADMIN@jlptn2.local',
    password: 'AdminPassword123!',
    displayName: 'Root Admin',
  });
  assert.equal(seed2.created, false);
  assert.equal(db.users.length, 1);

  await withServer(db, async (baseUrl) => {
    // 2. Failed login writes audit_logs
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@jlptn2.local', password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);
    assert.ok(
      db.auditLogs.some((l) => l.action === 'auth.login.failed' && l.outcome === 'failure')
    );

    // 3. Valid admin login sets HttpOnly cookie & returns Bearer token without password_hash
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@jlptn2.local', password: 'AdminPassword123!' }),
    });
    assert.equal(adminLogin.status, 200);
    const setCookie = adminLogin.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /jlptn2_session=/);
    assert.match(setCookie, /HttpOnly/i);
    const adminCookie = setCookie.split(';')[0];

    const adminPayload = (await adminLogin.json()) as {
      user: Record<string, unknown>;
      token: string;
    };
    assert.equal(adminPayload.user.role, 'admin');
    assert.equal('password_hash' in adminPayload.user, false);
    assert.ok(
      db.auditLogs.some((l) => l.action === 'auth.login.success' && l.outcome === 'success')
    );

    // 4. GET /api/auth/me works with both Cookie and Bearer token
    const meByCookie = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(meByCookie.status, 200);

    const meByBearer = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${adminPayload.token}` },
    });
    assert.equal(meByBearer.status, 200);

    // 5. Admin creates a normal member
    const createUserRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminPayload.token}`,
      },
      body: JSON.stringify({
        email: 'student@jlptn2.local',
        password: 'StudentPass123!',
        displayName: 'Student One',
        role: 'member',
      }),
    });
    assert.equal(createUserRes.status, 201);
    const createdUserBody = (await createUserRes.json()) as { user: { id: string; role: string } };
    assert.equal(createdUserBody.user.role, 'member');
    assert.ok(db.auditLogs.some((l) => l.action === 'admin.user.create'));

    // 6. Normal user logs in, accesses protected user routes, gets 403 on admin routes
    const userLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@jlptn2.local', password: 'StudentPass123!' }),
    });
    assert.equal(userLogin.status, 200);
    const userPayload = (await userLogin.json()) as { token: string };

    const decksRes = await fetch(`${baseUrl}/api/decks`, {
      headers: { Authorization: `Bearer ${userPayload.token}` },
    });
    assert.equal(decksRes.status, 200);

    const progressRes = await fetch(`${baseUrl}/api/progress`, {
      headers: { Authorization: `Bearer ${userPayload.token}` },
    });
    assert.equal(progressRes.status, 200);

    const forbiddenAdminList = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${userPayload.token}` },
    });
    assert.equal(forbiddenAdminList.status, 403);

    const forbiddenAdminCreate = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userPayload.token}`,
      },
      body: JSON.stringify({ email: 'x@example.com', password: 'Password123!' }),
    });
    assert.equal(forbiddenAdminCreate.status, 403);

    // 7. Admin disables user -> revokes active sessions and blocks re-login
    const disableRes = await fetch(
      `${baseUrl}/api/admin/users/${createdUserBody.user.id}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminPayload.token}`,
        },
        body: JSON.stringify({ status: 'disabled' }),
      }
    );
    assert.equal(disableRes.status, 200);
    assert.ok(db.auditLogs.some((l) => l.action === 'admin.user.disable'));

    const revokedMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${userPayload.token}` },
    });
    assert.equal(revokedMe.status, 401);

    const disabledLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@jlptn2.local', password: 'StudentPass123!' }),
    });
    assert.equal(disabledLogin.status, 403);

    // 8. Admin re-enables and resets password
    const enableRes = await fetch(
      `${baseUrl}/api/admin/users/${createdUserBody.user.id}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminPayload.token}`,
        },
        body: JSON.stringify({ status: 'active' }),
      }
    );
    assert.equal(enableRes.status, 200);

    const resetRes = await fetch(
      `${baseUrl}/api/admin/users/${createdUserBody.user.id}/reset-password`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminPayload.token}`,
        },
        body: JSON.stringify({ password: 'NewStudentPass456!' }),
      }
    );
    assert.equal(resetRes.status, 200);
    assert.ok(db.auditLogs.some((l) => l.action === 'admin.user.reset_password'));

    const oldPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@jlptn2.local', password: 'StudentPass123!' }),
    });
    assert.equal(oldPassLogin.status, 401);

    const newPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@jlptn2.local', password: 'NewStudentPass456!' }),
    });
    assert.equal(newPassLogin.status, 200);

    // 9. Logout revokes admin session
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminPayload.token}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.ok(db.auditLogs.some((l) => l.action === 'auth.logout'));

    const afterLogoutMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${adminPayload.token}` },
    });
    assert.equal(afterLogoutMe.status, 401);
  });
});
