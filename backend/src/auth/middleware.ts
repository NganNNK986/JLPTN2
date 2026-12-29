import type { NextFunction, Request, Response } from 'express';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';
import { hashSessionToken, parseCookies } from './crypto';

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'disabled';

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
    }
  }
}

interface SessionUserRow {
  session_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  created_at: Date | string;
  last_login_at: Date | string | null;
}

export function getSessionCookieName(): string {
  return (process.env.SESSION_COOKIE_NAME || 'jlptn2_session').trim();
}

export function getSessionTtlMs(): number {
  const days = Number(process.env.SESSION_TTL_DAYS || 7);
  const clampedDays = Number.isFinite(days) && days > 0 ? Math.min(days, 90) : 7;
  return Math.round(clampedDays * 24 * 60 * 60 * 1000);
}

export function isCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === 'true') {
    return true;
  }
  if (process.env.COOKIE_SECURE === 'false') {
    return false;
  }
  return process.env.NODE_ENV === 'production';
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      return bearer;
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[getSessionCookieName()];
  if (cookieToken && cookieToken.trim()) {
    return cookieToken.trim();
  }

  return null;
}

function toIsoString(val: Date | string | null | undefined): string | null {
  if (!val) {
    return null;
  }
  return val instanceof Date ? val.toISOString() : String(val);
}

export function createAuthMiddleware(getDb: () => DbQueryable | null) {
  const requireAuth = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        res.status(401).json({ error: 'Yêu cầu đăng nhập để truy cập tài nguyên này.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Hệ thống xác thực tạm thời không khả dụng.' });
        return;
      }

      const tokenHash = hashSessionToken(token);
      const result = await db.query<SessionUserRow>(
        `SELECT
           s.id AS session_id,
           u.id AS user_id,
           u.email,
           u.display_name,
           u.role,
           u.status,
           u.created_at,
           u.last_login_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash]
      );

      if (result.rows.length === 0) {
        res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
        return;
      }

      const row = result.rows[0];
      if (row.status !== 'active') {
        res.status(401).json({ error: 'Tài khoản đã bị khóa.' });
        return;
      }

      req.sessionId = row.session_id;
      req.user = {
        id: row.user_id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
        status: row.status,
        createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
        lastLoginAt: toIsoString(row.last_login_at),
      };

      // Best-effort last_seen_at update without blocking request
      void db
        .query('UPDATE sessions SET last_seen_at = NOW() WHERE id = $1', [row.session_id])
        .catch(() => undefined);

      next();
    } catch (err) {
      console.error('[Auth Middleware Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Hệ thống xác thực tạm thời không khả dụng.' });
    }
  };

  const requireRole = (role: UserRole) => {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.user) {
        res.status(401).json({ error: 'Yêu cầu đăng nhập để truy cập tài nguyên này.' });
        return;
      }
      if (req.user.role !== role) {
        res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
        return;
      }
      next();
    };
  };

  return { requireAuth, requireRole };
}
