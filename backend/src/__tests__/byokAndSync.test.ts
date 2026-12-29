import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../auth/crypto';
import {
  decryptApiKey,
  encryptApiKey,
  getByokMasterKey,
  isValidGeminiKeyFormat,
  maskApiKey,
} from '../byok/service';
import type { DbQueryable, DbQueryResult } from '../db/pool';
import { createApp, type GeminiClientLike } from '../server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: 'admin' | 'moderator' | 'member';
  status: 'active' | 'disabled';
  last_login_at: string | null;
  created_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
}

interface ByokKeyRow {
  id: string;
  user_id: string;
  provider: string;
  key_label: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  key_version: number;
  is_active: boolean;
  updated_at: string;
}

interface SrsRow {
  id: string;
  user_id: string;
  item_id: string;
  skill: string;
  status: string;
  interval_days: number;
  ease_factor: number;
  repetitions: number;
  lapses: number;
  last_reviewed_at: string | null;
  next_review_at: string | null;
  updated_at: string;
}

interface DailyLogRow {
  user_id: string;
  review_date: string;
  reviewed_count: number;
  mastered_count: number;
  quiz_correct: number;
  quiz_total: number;
  updated_at: string;
}

interface SettingsRow {
  user_id: string;
  exam_date: string | null;
  speech_rate: number;
  updated_at: string;
}

interface AuditRow {
  actor_user_id: string | null;
  target_user_id: string | null;
  action: string;
  outcome: string;
  metadata: Record<string, unknown>;
}

class FullInMemoryDb implements DbQueryable {
  users: UserRow[] = [];
  sessions: SessionRow[] = [];
  byokKeys: ByokKeyRow[] = [];
  srsProgress: SrsRow[] = [];
  dailyLogs: DailyLogRow[] = [];
  settings: SettingsRow[] = [];
  auditLogs: AuditRow[] = [];

  async addUser(email: string, password: string, role: 'admin' | 'moderator' | 'member' = 'member'): Promise<UserRow> {
    const user: UserRow = {
      id: crypto.randomUUID(),
      email: email.toLowerCase(),
      password_hash: await hashPassword(password),
      display_name: email.split('@')[0],
      role,
      status: 'active',
      last_login_at: null,
      created_at: new Date().toISOString(),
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

    if (sql.includes('FROM users WHERE LOWER(email) = $1')) {
      const email = String(params[0]).toLowerCase();
      const user = this.users.find((u) => u.email === email);
      return { rows: user ? ([{ ...user }] as T[]) : [], rowCount: user ? 1 : 0 };
    }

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

    if (sql.startsWith('UPDATE users SET last_login_at = NOW()')) {
      const u = this.users.find((x) => x.id === String(params[0]));
      if (u) u.last_login_at = new Date().toISOString();
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.includes('FROM sessions s INNER JOIN users u ON u.id = s.user_id')) {
      const tokenHash = String(params[0]);
      const session = this.sessions.find(
        (s) =>
          s.token_hash === tokenHash &&
          s.revoked_at === null &&
          new Date(s.expires_at).getTime() > Date.now()
      );
      if (!session) return { rows: [], rowCount: 0 };
      const u = this.users.find((x) => x.id === session.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            session_id: session.id,
            user_id: u.id,
            email: u.email,
            display_name: u.display_name,
            role: u.role,
            status: u.status,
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

    if (sql.startsWith('DELETE FROM byok_keys WHERE user_id = $1 AND provider = $2')) {
      const userId = String(params[0]);
      const provider = String(params[1]);
      const idx = this.byokKeys.findIndex((k) => k.user_id === userId && k.provider === provider);
      if (idx === -1) return { rows: [], rowCount: 0 };
      const [removed] = this.byokKeys.splice(idx, 1);
      return { rows: [{ id: removed.id } as T], rowCount: 1 };
    }

    if (sql.startsWith('SELECT') && sql.includes('FROM byok_keys WHERE user_id = $1 AND provider = $2')) {
      const userId = String(params[0]);
      const provider = String(params[1]);
      const row = this.byokKeys.find(
        (k) => k.user_id === userId && k.provider === provider && k.is_active
      );
      return { rows: row ? ([{ ...row }] as T[]) : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO byok_keys')) {
      const now = new Date().toISOString();
      const userId = String(params[1]);
      const provider = String(params[2]);
      const existing = this.byokKeys.find((k) => k.user_id === userId && k.provider === provider);
      if (existing) {
        existing.key_label = String(params[3]);
        existing.ciphertext = String(params[4]);
        existing.iv = String(params[5]);
        existing.auth_tag = String(params[6]);
        existing.is_active = true;
        existing.updated_at = now;
      } else {
        this.byokKeys.push({
          id: String(params[0]),
          user_id: userId,
          provider,
          key_label: String(params[3]),
          ciphertext: String(params[4]),
          iv: String(params[5]),
          auth_tag: String(params[6]),
          key_version: 1,
          is_active: true,
          updated_at: now,
        });
      }
      return { rows: [{ updated_at: now } as T], rowCount: 1 };
    }

    if (sql.includes('FROM srs_progress WHERE user_id = $1')) {
      const userId = String(params[0]);
      const rows = this.srsProgress.filter((r) => r.user_id === userId);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO srs_progress')) {
      const now = new Date().toISOString();
      const userId = String(params[1]);
      const itemId = String(params[2]);
      const existing = this.srsProgress.find((r) => r.user_id === userId && r.item_id === itemId);
      const next: SrsRow = {
        id: existing?.id ?? String(params[0]),
        user_id: userId,
        item_id: itemId,
        skill: String(params[3]),
        status: String(params[4]),
        interval_days: Number(params[5]),
        ease_factor: Number(params[6]),
        repetitions: Number(params[7]),
        lapses: Number(params[8]),
        last_reviewed_at: (params[9] as string | null) ?? null,
        next_review_at: (params[10] as string | null) ?? null,
        updated_at: now,
      };
      if (existing) {
        Object.assign(existing, next);
      } else {
        this.srsProgress.push(next);
      }
      return { rows: [], rowCount: 1 };
    }

    if (sql.includes('FROM daily_review_logs WHERE user_id = $1')) {
      const userId = String(params[0]);
      const rows = this.dailyLogs.filter((r) => r.user_id === userId);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO daily_review_logs')) {
      const now = new Date().toISOString();
      const userId = String(params[0]);
      const date = String(params[1]);
      const existing = this.dailyLogs.find((r) => r.user_id === userId && r.review_date === date);
      const next: DailyLogRow = {
        user_id: userId,
        review_date: date,
        reviewed_count: Number(params[2]),
        mastered_count: Number(params[3]),
        quiz_correct: Number(params[4]),
        quiz_total: Number(params[5]),
        updated_at: now,
      };
      if (existing) {
        Object.assign(existing, next);
      } else {
        this.dailyLogs.push(next);
      }
      return { rows: [], rowCount: 1 };
    }

    if (sql.includes('FROM user_study_settings WHERE user_id = $1')) {
      const userId = String(params[0]);
      const row = this.settings.find((r) => r.user_id === userId);
      return { rows: row ? ([{ ...row }] as T[]) : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO user_study_settings')) {
      const now = new Date().toISOString();
      const userId = String(params[0]);
      const examDate = (params[1] as string | null) ?? null;
      const speechRate = Number(params[2] ?? 0.95);
      const existing = this.settings.find((r) => r.user_id === userId);
      if (existing) {
        if (examDate !== null) existing.exam_date = examDate;
        existing.speech_rate = speechRate;
        existing.updated_at = now;
      } else {
        this.settings.push({
          user_id: userId,
          exam_date: examDate,
          speech_rate: speechRate,
          updated_at: now,
        });
      }
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO audit_logs')) {
      this.auditLogs.push({
        actor_user_id: (params[0] as string | null) ?? null,
        target_user_id: (params[1] as string | null) ?? null,
        action: String(params[2]),
        outcome: String(params[3]),
        metadata: JSON.parse(String(params[6] ?? '{}')) as Record<string, unknown>,
      });
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unhandled SQL in FullInMemoryDb: ${sql}`);
  }
}

async function loginAndGetToken(baseUrl: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { token: string };
  return body.token;
}

test('AES-256-GCM BYOK encryption, tamper rejection, masking, and master key parsing work securely', () => {
  const masterKey = crypto.randomBytes(32);
  const plain = 'AIzaSyTestUserSecretKey9876';

  const enc1 = encryptApiKey(plain, masterKey);
  const enc2 = encryptApiKey(plain, masterKey);
  assert.notEqual(enc1.iv, enc2.iv, 'Each encryption must use a fresh random IV');
  assert.notEqual(enc1.ciphertext, plain);
  assert.equal(decryptApiKey(enc1, masterKey), plain);
  assert.equal(decryptApiKey(enc2, masterKey), plain);

  // Tampered auth tag must throw
  const tamperedTag = Buffer.from(enc1.authTag, 'base64');
  tamperedTag[0] ^= 0xff;
  assert.throws(() =>
    decryptApiKey({ ...enc1, authTag: tamperedTag.toString('base64') }, masterKey)
  );

  assert.equal(maskApiKey(plain), '••••••••9876');
  assert.equal(maskApiKey('1234'), '••••');
  assert.equal(isValidGeminiKeyFormat(plain), true);
  assert.equal(isValidGeminiKeyFormat('short'), false);
  assert.equal(isValidGeminiKeyFormat('MY_GEMINI_API_KEY'), false);

  const prev = process.env.BYOK_ENCRYPTION_KEY;
  try {
    process.env.BYOK_ENCRYPTION_KEY = 'CHANGE_ME_64_HEX_CHARS_32_BYTES';
    assert.equal(getByokMasterKey(), null);
    process.env.BYOK_ENCRYPTION_KEY = masterKey.toString('hex');
    assert.deepEqual(getByokMasterKey(), masterKey);
    process.env.BYOK_ENCRYPTION_KEY = masterKey.toString('base64');
    assert.deepEqual(getByokMasterKey(), masterKey);
  } finally {
    if (prev === undefined) delete process.env.BYOK_ENCRYPTION_KEY;
    else process.env.BYOK_ENCRYPTION_KEY = prev;
  }
});

test('migration 002_user_analytics.sql defines daily_review_logs and user_study_settings with FKs and index', async () => {
  const sqlPath = path.resolve(__dirname, '../db/migrations/002_user_analytics.sql');
  const sql = await fs.readFile(sqlPath, 'utf-8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+daily_review_logs\b/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS\s+user_study_settings\b/i);
  assert.match(sql, /REFERENCES\s+users\(id\)/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS\s+idx_daily_review_logs_user_date\b/i);
});

test('BYOK endpoints, per-user Gemini proxy (with 412 when unconfigured), decks, and progress sync work end-to-end', async () => {
  const prevEncKey = process.env.BYOK_ENCRYPTION_KEY;
  const prevSysKey = process.env.GEMINI_API_KEY;
  process.env.BYOK_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  // Set a system key to prove the proxy NEVER falls back to a shared system key
  process.env.GEMINI_API_KEY = 'AIzaSySharedSystemKeyShouldNeverBeUsed';

  const db = new FullInMemoryDb();
  await db.addUser('user-a@jlptn2.local', 'PasswordA123!', 'member');
  await db.addUser('user-b@jlptn2.local', 'PasswordB123!', 'member');

  const usedApiKeys: string[] = [];
  const fakeGeminiFactory = (apiKey: string): GeminiClientLike => {
    usedApiKeys.push(apiKey);
    return {
      models: {
        generateContent: async (params: Record<string, unknown>) => {
          const contents = String(params.contents ?? '');
          if (contents.includes('TÀI LIỆU NGUỒN')) {
            return {
              text: JSON.stringify({
                examTitle: 'Đề N2 từ văn bản thử nghiệm',
                sourceSummaryVi: 'Tóm tắt thử nghiệm',
                items: [],
                starQuestions: [],
                passages: [],
              }),
            };
          }
          return {
            text: JSON.stringify({
              packTitle: 'Gói Từ vựng N2 thử nghiệm',
              items: [
                {
                  term: '実施',
                  reading: 'じっし',
                  hanViet: 'THỰC THI',
                  meaning: 'thực hiện',
                  exampleJp: '新しい計画を実施する。',
                  exampleVi: 'Thực hiện kế hoạch mới.',
                  distinctionTip: 'Dùng cho kế hoạch, chính sách.',
                  blankSentence: '新しい計画を（　　）する。',
                  blankAnswer: '実施',
                  blankDistractors: ['実験', '実績', '実用'],
                },
              ],
              starQuestions: [],
            }),
          };
        },
      },
    };
  };

  const app = createApp({ getDb: () => db, geminiClientFactory: fakeGeminiFactory });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Unauthenticated requests -> 401
    for (const [method, url] of [
      ['GET', '/api/byok/status'],
      ['PUT', '/api/byok/key'],
      ['DELETE', '/api/byok/key'],
      ['POST', '/api/gemini/generate'],
      ['GET', '/api/decks'],
      ['GET', '/api/decks/n2-deck-sorted'],
      ['GET', '/api/progress'],
      ['PUT', '/api/progress'],
    ] as const) {
      const res = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' || method === 'PUT' ? '{}' : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${url}`);
    }

    const tokenA = await loginAndGetToken(baseUrl, 'user-a@jlptn2.local', 'PasswordA123!');
    const tokenB = await loginAndGetToken(baseUrl, 'user-b@jlptn2.local', 'PasswordB123!');

    // 1. User A checks BYOK status -> unconfigured
    const status0 = await fetch(`${baseUrl}/api/byok/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(status0.status, 200);
    assert.deepEqual(await status0.json(), {
      configured: false,
      maskedKey: null,
      updatedAt: null,
    });

    // 2. User A calls /api/gemini/generate without BYOK key -> clear 412 error (NOT shared env key!)
    const noKeyGen = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ mode: 'pack', skill: 'vocab', topic: 'Kinh tế', count: 10 }),
    });
    assert.equal(noKeyGen.status, 412);
    const noKeyBody = (await noKeyGen.json()) as { code?: string; error?: string };
    assert.equal(noKeyBody.code, 'BYOK_KEY_REQUIRED');
    assert.ok(noKeyBody.error?.includes('BYOK'));
    assert.equal(usedApiKeys.length, 0);

    // 3. User A saves personal BYOK key -> stored encrypted, response masked only, audit logged
    const rawKeyA = 'AIzaSyUserAPersonalKey_4321';
    const putKeyRes = await fetch(`${baseUrl}/api/byok/key`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ apiKey: rawKeyA }),
    });
    assert.equal(putKeyRes.status, 200);
    const putKeyText = await putKeyRes.text();
    assert.equal(putKeyText.includes(rawKeyA), false, 'Raw key must NEVER be returned');
    const putKeyJson = JSON.parse(putKeyText) as { configured: boolean; maskedKey: string };
    assert.equal(putKeyJson.configured, true);
    assert.equal(putKeyJson.maskedKey, '••••••••4321');
    assert.equal(db.byokKeys.length, 1);
    assert.notEqual(db.byokKeys[0].ciphertext, rawKeyA);
    assert.ok(db.byokKeys[0].iv.length > 0);
    assert.ok(db.byokKeys[0].auth_tag.length > 0);
    assert.ok(
      db.auditLogs.some(
        (l) =>
          l.action === 'byok.key.update' &&
          l.outcome === 'success' &&
          !JSON.stringify(l.metadata).includes(rawKeyA)
      )
    );

    // 4. GET /api/byok/status returns configured + mask only
    const status1 = await fetch(`${baseUrl}/api/byok/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(status1.status, 200);
    const status1Text = await status1.text();
    assert.equal(status1Text.includes(rawKeyA), false);
    const status1Json = JSON.parse(status1Text) as { configured: boolean; maskedKey: string };
    assert.equal(status1Json.configured, true);
    assert.equal(status1Json.maskedKey, '••••••••4321');

    // 5. User A calls /api/gemini/generate (pack & source_exam) -> uses decrypted keyA in RAM
    const genPackRes = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ mode: 'pack', skill: 'vocab', topic: 'Kinh tế', count: 10 }),
    });
    assert.equal(genPackRes.status, 200);
    const genPackJson = (await genPackRes.json()) as { packTitle: string; items: unknown[] };
    assert.equal(genPackJson.packTitle, 'Gói Từ vựng N2 thử nghiệm');
    assert.equal(genPackJson.items.length, 1);
    assert.equal(usedApiKeys[0], rawKeyA);

    const genSourceRes = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        mode: 'source_exam',
        sourceType: 'text',
        focus: 'full_n2',
        rawText: '日本では少子高齢化が進んでおり、労働力不足が深刻な課題となっている。',
      }),
    });
    assert.equal(genSourceRes.status, 200);
    const genSourceJson = (await genSourceRes.json()) as { examTitle: string };
    assert.equal(genSourceJson.examTitle, 'Đề N2 từ văn bản thử nghiệm');
    assert.ok(db.auditLogs.filter((l) => l.action === 'gemini.generate' && l.outcome === 'success').length >= 2);

    // 6. User B still has no key -> gets 412 (strict per-user isolation)
    const userBGen = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({ mode: 'pack', skill: 'vocab', topic: 'Kinh tế', count: 10 }),
    });
    assert.equal(userBGen.status, 412);

    // 7. User A deletes BYOK key -> audit logged + status unconfigured
    const delKeyRes = await fetch(`${baseUrl}/api/byok/key`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delKeyRes.status, 200);
    assert.ok(db.auditLogs.some((l) => l.action === 'byok.key.delete' && l.outcome === 'success'));

    const statusAfterDel = await fetch(`${baseUrl}/api/byok/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const statusAfterDelJson = (await statusAfterDel.json()) as { configured: boolean };
    assert.equal(statusAfterDelJson.configured, false);

    // 8. Decks endpoints read the 2 allowlisted JSON files safely and reject traversal
    const decksRes = await fetch(`${baseUrl}/api/decks`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(decksRes.status, 200);
    const decksJson = (await decksRes.json()) as { decks: Array<{ id: string; sizeBytes: number }> };
    assert.equal(decksJson.decks.length, 2);
    assert.ok(decksJson.decks.some((d) => d.id === 'n2-deck-sorted' && d.sizeBytes > 0));
    assert.ok(decksJson.decks.some((d) => d.id === 'n2-backup-2026-12-11' && d.sizeBytes > 0));

    const deck1Res = await fetch(`${baseUrl}/api/decks/n2-deck-sorted`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(deck1Res.status, 200);
    const deck1Json = (await deck1Res.json()) as Record<string, unknown>;
    assert.equal(typeof deck1Json, 'object');

    const traversalRes = await fetch(`${baseUrl}/api/decks/..%2F..%2Fpackage.json`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(traversalRes.status, 404);

    // 9. Progress GET/PUT sync per userId with isolation
    const putProgRes = await fetch(`${baseUrl}/api/progress`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        items: [
          {
            itemId: 'kanji-001',
            skill: 'kanji',
            srs: {
              status: 'mastered',
              intervalDays: 4,
              easeFactor: 2.6,
              repetitions: 1,
              lapses: 0,
              lastReviewedAt: '2026-12-29T02:00:00.000Z',
              nextReviewAt: '2027-01-02',
            },
          },
        ],
        dailyLogs: [
          {
            date: '2026-12-29',
            reviewedCount: 12,
            masteredCount: 8,
            quizCorrect: 9,
            quizTotal: 10,
          },
        ],
        examDate: '2027-07-04',
        speechRate: 1.0,
      }),
    });
    assert.equal(putProgRes.status, 200);
    const putProgJson = (await putProgRes.json()) as {
      ok: boolean;
      upsertedItems: number;
      upsertedDailyLogs: number;
    };
    assert.equal(putProgJson.ok, true);
    assert.equal(putProgJson.upsertedItems, 1);
    assert.equal(putProgJson.upsertedDailyLogs, 1);

    const getProgA = await fetch(`${baseUrl}/api/progress`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getProgA.status, 200);
    const progAJson = (await getProgA.json()) as {
      items: Array<{ itemId: string; srs: { status: string; intervalDays: number } }>;
      dailyLogs: Array<{ date: string; reviewedCount: number }>;
      examDate: string | null;
      speechRate: number | null;
    };
    assert.equal(progAJson.items.length, 1);
    assert.equal(progAJson.items[0].itemId, 'kanji-001');
    assert.equal(progAJson.items[0].srs.status, 'mastered');
    assert.equal(progAJson.dailyLogs.length, 1);
    assert.equal(progAJson.dailyLogs[0].reviewedCount, 12);
    assert.equal(progAJson.examDate, '2027-07-04');
    assert.equal(progAJson.speechRate, 1.0);

    // User B cannot see User A's progress
    const getProgB = await fetch(`${baseUrl}/api/progress`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getProgB.status, 200);
    const progBJson = (await getProgB.json()) as { items: unknown[]; dailyLogs: unknown[] };
    assert.equal(progBJson.items.length, 0);
    assert.equal(progBJson.dailyLogs.length, 0);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (prevEncKey === undefined) delete process.env.BYOK_ENCRYPTION_KEY;
    else process.env.BYOK_ENCRYPTION_KEY = prevEncKey;
    if (prevSysKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevSysKey;
  }
});
