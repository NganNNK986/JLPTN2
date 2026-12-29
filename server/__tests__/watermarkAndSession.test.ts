import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  buildWatermarkLines,
  buildWatermarkSvgDataUri,
  formatWatermarkTimestamp,
  getWatermarkConfigFromEnv,
} from '../../src/utils/watermark';
import { hashPassword } from '../auth/crypto';
import type { DbQueryable, DbQueryResult } from '../db/pool';
import { createApp } from '../../server';

test('watermark config, timestamp, line builder, and SVG data URI handle env toggles and XML escaping', () => {
  const defaultCfg = getWatermarkConfigFromEnv({});
  assert.equal(defaultCfg.enabled, true);
  assert.equal(defaultCfg.label, 'N2 DOJO · NỘI BỘ');
  assert.equal(defaultCfg.opacity, 0.06);

  const disabledCfg = getWatermarkConfigFromEnv({ VITE_WATERMARK_ENABLED: 'false' });
  assert.equal(disabledCfg.enabled, false);

  const customCfg = getWatermarkConfigFromEnv({
    VITE_WATERMARK_ENABLED: 'true',
    VITE_WATERMARK_TEXT: 'CUSTOM JLPT <N2>',
    VITE_WATERMARK_OPACITY: '0.99',
  });
  assert.equal(customCfg.enabled, true);
  assert.equal(customCfg.label, 'CUSTOM JLPT <N2>');
  assert.equal(customCfg.opacity, 0.25);

  const ts = formatWatermarkTimestamp(new Date(2026, 11, 29, 9, 5));
  assert.equal(ts, '2026-12-29 09:05');

  const lines = buildWatermarkLines({
    userIdentity: 'student@jlptn2.local (user)',
    sessionCode: 'AB12CD34',
    timestamp: ts,
    label: customCfg.label,
    scopeLabel: 'QUIZ',
  });
  assert.ok(lines[0].includes('CUSTOM JLPT <N2> [QUIZ]'));
  assert.ok(lines[0].includes('student@jlptn2.local'));
  assert.equal(lines[1], 'SID:AB12CD34 · 2026-12-29 09:05');

  const uri = buildWatermarkSvgDataUri(lines);
  assert.ok(uri.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(uri.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.ok(decoded.includes('&lt;N2&gt;'));
  assert.ok(decoded.includes('SID:AB12CD34'));
});

test('/api/auth/login and /api/auth/me expose non-secret 8-char sessionCode without leaking session token', async () => {
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword('WatermarkPass123!');
  let storedSessionId = '';
  let storedTokenHash = '';

  const fakeDb: DbQueryable = {
    async query<T = Record<string, unknown>>(
      text: string,
      params: unknown[] = []
    ): Promise<DbQueryResult<T>> {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (sql.includes('FROM users WHERE LOWER(email) = $1')) {
        return {
          rows: [
            {
              id: userId,
              email: 'wm@jlptn2.local',
              password_hash: passwordHash,
              display_name: 'WM User',
              role: 'user',
              status: 'active',
              last_login_at: null,
              created_at: new Date().toISOString(),
            } as T,
          ],
          rowCount: 1,
        };
      }
      if (sql.startsWith('INSERT INTO sessions')) {
        storedSessionId = String(params[0]);
        storedTokenHash = String(params[2]);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM sessions s INNER JOIN users u ON u.id = s.user_id')) {
        if (String(params[0]) !== storedTokenHash) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              session_id: storedSessionId,
              user_id: userId,
              email: 'wm@jlptn2.local',
              display_name: 'WM User',
              role: 'user',
              status: 'active',
              created_at: new Date().toISOString(),
              last_login_at: new Date().toISOString(),
            } as T,
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const app = createApp({ getDb: () => fakeDb });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'wm@jlptn2.local', password: 'WatermarkPass123!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as { token: string; sessionCode: string };
    assert.match(loginBody.sessionCode, /^[0-9A-F]{8}$/);
    assert.notEqual(loginBody.sessionCode, loginBody.token.slice(0, 8).toUpperCase());

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = (await meRes.json()) as { sessionCode: string };
    assert.equal(meBody.sessionCode, loginBody.sessionCode);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
