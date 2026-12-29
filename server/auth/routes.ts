import crypto from 'node:crypto';
import express from 'express';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';
import { getClientIp, getUserAgent, writeAuditLog } from './audit';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyPassword,
} from './crypto';
import {
  type AuthenticatedUser,
  createAuthMiddleware,
  extractSessionToken,
  getSessionCookieName,
  getSessionTtlMs,
  isCookieSecure,
  type UserRole,
  type UserStatus,
} from './middleware';

interface UserRow {
  id: string;
  email: string;
  password_hash?: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at?: Date | string;
}

// Precomputed dummy scrypt hash to reduce timing differences when email is not found
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f';

function toSafeUser(row: UserRow): AuthenticatedUser {
  const toIso = (val: Date | string | null | undefined): string | null =>
    !val ? null : val instanceof Date ? val.toISOString() : String(val);

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    lastLoginAt: toIso(row.last_login_at),
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function createAuthRouter(getDb: () => DbQueryable | null): express.Router {
  const router = express.Router();
  const { requireAuth } = createAuthMiddleware(getDb);

  // Admin-provisioned only: NO open self-registration endpoint.

  router.post('/login', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
      const rawEmail = typeof body.email === 'string' ? body.email : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const email = normalizeEmail(rawEmail);

      if (!email || !password) {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ email và mật khẩu.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Hệ thống xác thực tạm thời không khả dụng.' });
        return;
      }

      const ipAddress = getClientIp(req);
      const userAgent = getUserAgent(req);

      const userRes = await db.query<UserRow>(
        `SELECT id, email, password_hash, display_name, role, status, last_login_at, created_at
         FROM users
         WHERE LOWER(email) = $1
         LIMIT 1`,
        [email]
      );

      if (userRes.rows.length === 0) {
        await verifyPassword(password, DUMMY_PASSWORD_HASH);
        await writeAuditLog(db, {
          actorUserId: null,
          targetUserId: null,
          action: 'auth.login.failed',
          outcome: 'failure',
          ipAddress,
          userAgent,
          metadata: { reason: 'invalid_credentials', email },
        });
        res.status(401).json({ error: 'Email hoặc mật khẩu không đúng.' });
        return;
      }

      const userRow = userRes.rows[0];
      const passwordValid = await verifyPassword(password, userRow.password_hash ?? '');
      if (!passwordValid) {
        await writeAuditLog(db, {
          actorUserId: null,
          targetUserId: userRow.id,
          action: 'auth.login.failed',
          outcome: 'failure',
          ipAddress,
          userAgent,
          metadata: { reason: 'invalid_credentials' },
        });
        res.status(401).json({ error: 'Email hoặc mật khẩu không đúng.' });
        return;
      }

      if (userRow.status !== 'active') {
        await writeAuditLog(db, {
          actorUserId: userRow.id,
          targetUserId: userRow.id,
          action: 'auth.login.failed',
          outcome: 'failure',
          ipAddress,
          userAgent,
          metadata: { reason: 'account_disabled' },
        });
        res.status(403).json({ error: 'Tài khoản đã bị khóa.' });
        return;
      }

      const token = generateSessionToken();
      const tokenHash = hashSessionToken(token);
      const ttlMs = getSessionTtlMs();
      const expiresAt = new Date(Date.now() + ttlMs);
      const sessionId = crypto.randomUUID();

      await db.query(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [sessionId, userRow.id, tokenHash, userAgent, ipAddress, expiresAt.toISOString()]
      );

      const nowIso = new Date().toISOString();
      await db.query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [
        userRow.id,
      ]);

      await writeAuditLog(db, {
        actorUserId: userRow.id,
        targetUserId: userRow.id,
        action: 'auth.login.success',
        outcome: 'success',
        ipAddress,
        userAgent,
        metadata: { role: userRow.role },
      });

      res.cookie(getSessionCookieName(), token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isCookieSecure(),
        path: '/',
        maxAge: ttlMs,
      });

      res.status(200).json({
        user: toSafeUser({ ...userRow, last_login_at: nowIso }),
        token,
        sessionCode: sessionId.slice(0, 8).toUpperCase(),
        expiresAt: expiresAt.toISOString(),
      });
    } catch (err) {
      console.error('[Auth /login Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Hệ thống xác thực tạm thời không khả dụng.' });
    }
  });

  router.post('/logout', async (req, res) => {
    try {
      const token = extractSessionToken(req);
      const db = getDb();

      if (token && db) {
        const tokenHash = hashSessionToken(token);
        const revoked = await db.query<{ user_id: string }>(
          `UPDATE sessions
           SET revoked_at = NOW()
           WHERE token_hash = $1 AND revoked_at IS NULL
           RETURNING user_id`,
          [tokenHash]
        );
        const userId = revoked.rows[0]?.user_id ?? null;
        if (userId) {
          await writeAuditLog(db, {
            actorUserId: userId,
            targetUserId: userId,
            action: 'auth.logout',
            outcome: 'success',
            ipAddress: getClientIp(req),
            userAgent: getUserAgent(req),
          });
        }
      }

      res.clearCookie(getSessionCookieName(), {
        httpOnly: true,
        sameSite: 'lax',
        secure: isCookieSecure(),
        path: '/',
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error('[Auth /logout Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể đăng xuất lúc này.' });
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.status(200).json({
      user: req.user,
      sessionCode: req.sessionId ? req.sessionId.slice(0, 8).toUpperCase() : null,
    });
  });

  return router;
}

export function createAdminRouter(getDb: () => DbQueryable | null): express.Router {
  const router = express.Router();

  router.get('/users', async (_req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const result = await db.query<UserRow>(
        `SELECT id, email, display_name, role, status, last_login_at, created_at
         FROM users
         ORDER BY created_at DESC`
      );
      res.status(200).json({ users: result.rows.map(toSafeUser) });
    } catch (err) {
      console.error('[Admin GET /users Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
    }
  });

  router.post('/users', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        email?: unknown;
        password?: unknown;
        displayName?: unknown;
        role?: unknown;
        status?: unknown;
      };

      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const displayName =
        typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 120) : '';
      const role: UserRole = body.role === 'admin' ? 'admin' : 'user';
      const status: UserStatus = body.status === 'disabled' ? 'disabled' : 'active';

      if (!email || !isValidEmail(email)) {
        res.status(400).json({ error: 'Email không hợp lệ.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu phải có tối thiểu 8 ký tự.' });
        return;
      }
      if (body.role !== undefined && body.role !== 'admin' && body.role !== 'user') {
        res.status(400).json({ error: 'Role không hợp lệ (chỉ chấp nhận admin hoặc user).' });
        return;
      }
      if (body.status !== undefined && body.status !== 'active' && body.status !== 'disabled') {
        res.status(400).json({ error: 'Trạng thái không hợp lệ (chỉ chấp nhận active hoặc disabled).' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const existing = await db.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );
      if (existing.rows.length > 0) {
        res.status(409).json({ error: 'Email này đã tồn tại trong hệ thống.' });
        return;
      }

      const id = crypto.randomUUID();
      const passwordHash = await hashPassword(password);

      const inserted = await db.query<UserRow>(
        `INSERT INTO users (id, email, password_hash, display_name, role, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, email, display_name, role, status, last_login_at, created_at`,
        [id, email, passwordHash, displayName, role, status]
      );

      const created = inserted.rows[0];
      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: created.id,
        action: 'admin.user.create',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { role, status, email },
      });

      res.status(201).json({ user: toSafeUser(created) });
    } catch (err) {
      console.error('[Admin POST /users Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tạo tài khoản lúc này.' });
    }
  });

  router.patch('/users/:id/status', async (req, res) => {
    try {
      const targetId = req.params.id;
      const body = (req.body ?? {}) as { status?: unknown };
      if (body.status !== 'active' && body.status !== 'disabled') {
        res.status(400).json({ error: 'Trạng thái không hợp lệ (chỉ chấp nhận active hoặc disabled).' });
        return;
      }
      const nextStatus: UserStatus = body.status;

      if (targetId === req.user?.id && nextStatus === 'disabled') {
        res.status(400).json({ error: 'Không thể tự khóa tài khoản admin đang đăng nhập.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const updated = await db.query<UserRow>(
        `UPDATE users
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, email, display_name, role, status, last_login_at, created_at`,
        [nextStatus, targetId]
      );

      if (updated.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      if (nextStatus === 'disabled') {
        await db.query(
          'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
          [targetId]
        );
      }

      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: targetId,
        action: nextStatus === 'disabled' ? 'admin.user.disable' : 'admin.user.enable',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { status: nextStatus },
      });

      res.status(200).json({ user: toSafeUser(updated.rows[0]) });
    } catch (err) {
      console.error('[Admin PATCH /users/:id/status Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể cập nhật trạng thái tài khoản.' });
    }
  });

  router.post('/users/:id/reset-password', async (req, res) => {
    try {
      const targetId = req.params.id;
      const body = (req.body ?? {}) as { password?: unknown };
      const password = typeof body.password === 'string' ? body.password : '';

      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const updated = await db.query<{ id: string }>(
        `UPDATE users
         SET password_hash = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id`,
        [passwordHash, targetId]
      );

      if (updated.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      await db.query(
        'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [targetId]
      );

      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: targetId,
        action: 'admin.user.reset_password',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      res.status(200).json({ ok: true, userId: targetId });
    } catch (err) {
      console.error('[Admin POST /users/:id/reset-password Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể đặt lại mật khẩu lúc này.' });
    }
  });

  return router;
}
