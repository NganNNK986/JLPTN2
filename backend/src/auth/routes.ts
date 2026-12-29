import crypto from 'node:crypto';
import express from 'express';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';
import { createDefaultMailer, type Mailer } from '../mail/mailer';
import { getClientIp, getUserAgent, writeAuditLog } from './audit';
import {
  generateNumericOtp,
  generateSessionToken,
  generateTemporaryPassword,
  hashOtp,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  verifyOtpHash,
  verifyPassword,
} from './crypto';
import {
  type AuthenticatedUser,
  createAuthMiddleware,
  extractSessionToken,
  getOtpResendCooldownSeconds,
  getOtpTtlSeconds,
  getSessionCookieName,
  getSessionTtlMs,
  isAdminApprovalRequired,
  isCookieSecure,
  normalizeUserPlan,
  normalizeUserRole,
  type UserPlan,
  type UserRole,
  type UserStatus,
} from './middleware';

interface UserRow {
  id: string;
  email: string;
  password_hash?: string;
  display_name: string;
  phone?: string | null;
  role: string;
  status: UserStatus;
  plan?: string | null;
  plan_expires_at?: Date | string | null;
  must_change_password?: boolean;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at?: Date | string;
}

interface OtpRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  otp_hash: string;
  password_hash?: string | null;
  expires_at: Date | string;
  attempts: number;
  verified_at: Date | string | null;
  consumed_at: Date | string | null;
  created_at: Date | string;
}

interface AccountRequestRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  status: 'pending_admin' | 'approved' | 'rejected';
  otp_verified_at: Date | string;
  reviewed_by: string | null;
  reviewed_at: Date | string | null;
  review_note: string | null;
  created_user_id: string | null;
  created_at: Date | string;
  updated_at?: Date | string;
}

const MAX_OTP_ATTEMPTS = 5;

// Precomputed dummy scrypt hash to reduce timing differences when email is not found
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f';

function toIso(val: Date | string | null | undefined): string | null {
  return !val ? null : val instanceof Date ? val.toISOString() : String(val);
}

function toSafeUser(row: UserRow): AuthenticatedUser {
  const normalizedRole = normalizeUserRole(row.role) ?? 'member';
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    phone: row.phone ?? null,
    role: normalizedRole,
    status: row.status,
    plan: normalizeUserPlan(row.plan),
    planExpiresAt: toIso(row.plan_expires_at),
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    lastLoginAt: toIso(row.last_login_at),
  };
}

function toSafeAccountRequest(row: AccountRequestRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone ?? null,
    status: row.status,
    otpVerifiedAt: toIso(row.otp_verified_at) ?? new Date().toISOString(),
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: toIso(row.reviewed_at),
    reviewNote: row.review_note ?? null,
    createdUserId: row.created_user_id ?? null,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().slice(0, 30);
  return trimmed || null;
}

export function createAuthRouter(
  getDb: () => DbQueryable | null,
  options?: { mailer?: Mailer }
): express.Router {
  const router = express.Router();
  const { requireAuth } = createAuthMiddleware(getDb);
  const mailer = options?.mailer ?? createDefaultMailer();

  // Public registration config (B2C instant vs B2B admin approval)
  router.get('/config', (_req, res) => {
    res.status(200).json({
      requireAdminApproval: isAdminApprovalRequired(),
      otpTtlSeconds: getOtpTtlSeconds(),
      otpResendCooldownSeconds: getOtpResendCooldownSeconds(),
    });
  });

  // Registration requires email OTP verification (NO direct unverified /register endpoint).

  router.post('/register/request-otp', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        email?: unknown;
        fullName?: unknown;
        phone?: unknown;
        password?: unknown;
      };
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const fullName =
        typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
      const phone = normalizePhone(body.phone);
      const password = typeof body.password === 'string' ? body.password : '';
      const requireAdminApproval = isAdminApprovalRequired();

      if (!email || !isValidEmail(email)) {
        res.status(400).json({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' });
        return;
      }
      if (fullName.length < 2) {
        res.status(400).json({ error: 'Vui lòng nhập họ và tên (tối thiểu 2 ký tự).' });
        return;
      }
      if (phone && !/^[0-9+\-\s().]{7,30}$/.test(phone)) {
        res.status(400).json({ error: 'Số điện thoại không đúng định dạng.' });
        return;
      }
      if (!requireAdminApproval && password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu phải có tối thiểu 8 ký tự.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Hệ thống đăng ký tạm thời không khả dụng.' });
        return;
      }

      const existingUser = await db.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );
      if (existingUser.rows.length > 0) {
        res.status(409).json({ error: 'Email này đã có tài khoản trong hệ thống.' });
        return;
      }

      if (requireAdminApproval) {
        const pendingReq = await db.query<{ id: string }>(
          `SELECT id FROM account_requests
           WHERE LOWER(email) = $1 AND status = 'pending_admin'
           LIMIT 1`,
          [email]
        );
        if (pendingReq.rows.length > 0) {
          res.status(409).json({
            error: 'Email này đã gửi yêu cầu đăng ký và đang chờ quản trị viên xét duyệt.',
          });
          return;
        }
      }

      // Enforce per-email OTP resend cooldown
      const cooldownSeconds = getOtpResendCooldownSeconds();
      if (cooldownSeconds > 0) {
        const recentOtp = await db.query<{ created_at: Date | string }>(
          `SELECT created_at
           FROM email_otp_verifications
           WHERE LOWER(email) = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [email]
        );
        if (recentOtp.rows.length > 0) {
          const lastSentMs = new Date(recentOtp.rows[0].created_at).getTime();
          const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
          if (Number.isFinite(elapsedSec) && elapsedSec < cooldownSeconds) {
            const retryAfterSeconds = Math.max(1, cooldownSeconds - elapsedSec);
            res.status(429).json({
              error: `Vui lòng đợi ${retryAfterSeconds} giây trước khi yêu cầu gửi lại mã OTP.`,
              retryAfterSeconds,
            });
            return;
          }
        }
      }

      const otpTtlSeconds = getOtpTtlSeconds();
      const otp = generateNumericOtp(6);
      const otpHash = hashOtp(email, otp);
      const passwordHash = !requireAdminApproval ? await hashPassword(password) : null;
      const expiresAt = new Date(Date.now() + otpTtlSeconds * 1000);
      const otpId = crypto.randomUUID();

      await db.query(
        `INSERT INTO email_otp_verifications (id, email, full_name, phone, otp_hash, password_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [otpId, email, fullName, phone, otpHash, passwordHash, expiresAt.toISOString()]
      );

      const delivery = await mailer.send({
        to: email,
        kind: 'otp',
        subject: '[N2 道場] Mã OTP xác thực đăng ký tài khoản',
        text:
          `Xin chào ${fullName},\n\n` +
          `Mã OTP xác thực email đăng ký tài khoản N2 道場 của bạn là: ${otp}\n` +
          `Mã có hiệu lực trong ${Math.round(otpTtlSeconds / 60)} phút.\n\n` +
          (requireAdminApproval
            ? 'Sau khi xác thực OTP, yêu cầu của bạn sẽ được chuyển tới quản trị viên để xét duyệt.'
            : 'Sau khi xác thực OTP, tài khoản của bạn sẽ được kích hoạt ngay để bắt đầu ôn thi JLPT N2.'),
      });

      await writeAuditLog(db, {
        actorUserId: null,
        targetUserId: null,
        action: 'auth.register.otp_sent',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          email,
          deliveryChannel: delivery.channel,
          mode: requireAdminApproval ? 'b2b' : 'b2c',
        },
      });

      res.status(200).json({
        ok: true,
        email,
        expiresInSeconds: otpTtlSeconds,
        cooldownSeconds,
        deliveryChannel: delivery.channel,
        message: 'Mã OTP đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư để xác thực.',
      });
    } catch (err) {
      console.error('[Auth /register/request-otp Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.' });
    }
  });

  router.post('/register/verify-otp', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { email?: unknown; otp?: unknown };
      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const otp = typeof body.otp === 'string' ? body.otp.trim() : '';
      const requireAdminApproval = isAdminApprovalRequired();

      if (!email || !isValidEmail(email)) {
        res.status(400).json({ error: 'Email không hợp lệ.' });
        return;
      }
      if (!/^\d{6}$/.test(otp)) {
        res.status(400).json({ error: 'Mã OTP phải gồm đúng 6 chữ số.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Hệ thống xác thực OTP tạm thời không khả dụng.' });
        return;
      }

      const otpRes = await db.query<OtpRow>(
        `SELECT id, email, full_name, phone, otp_hash, password_hash, expires_at, attempts, verified_at, consumed_at, created_at
         FROM email_otp_verifications
         WHERE LOWER(email) = $1
           AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [email]
      );

      if (otpRes.rows.length === 0) {
        res.status(400).json({
          error: 'Không tìm thấy mã OTP hợp lệ. Vui lòng yêu cầu gửi lại mã mới.',
        });
        return;
      }

      const otpRow = otpRes.rows[0];
      if (new Date(otpRow.expires_at).getTime() <= Date.now()) {
        res.status(400).json({ error: 'Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.' });
        return;
      }

      if (otpRow.attempts >= MAX_OTP_ATTEMPTS) {
        res.status(429).json({
          error: 'Bạn đã nhập sai OTP quá số lần quy định. Vui lòng yêu cầu mã OTP mới.',
        });
        return;
      }

      const matched = verifyOtpHash(email, otp, otpRow.otp_hash);
      if (!matched) {
        await db.query(
          'UPDATE email_otp_verifications SET attempts = attempts + 1 WHERE id = $1',
          [otpRow.id]
        );
        res.status(400).json({ error: 'Mã OTP không chính xác. Vui lòng kiểm tra lại.' });
        return;
      }

      // Re-check uniqueness before creating user / account_request
      const existingUser = await db.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );
      if (existingUser.rows.length > 0) {
        res.status(409).json({ error: 'Email này đã có tài khoản trong hệ thống.' });
        return;
      }

      if (!requireAdminApproval) {
        // B2C Instant Activation
        if (!otpRow.password_hash) {
          res.status(400).json({
            error: 'Phiên đăng ký thiếu thông tin mật khẩu. Vui lòng đăng ký lại từ bước đầu.',
          });
          return;
        }

        await db.query(
          'UPDATE email_otp_verifications SET verified_at = NOW(), consumed_at = NOW() WHERE id = $1',
          [otpRow.id]
        );

        const newUserId = crypto.randomUUID();
        const insertedUser = await db.query<UserRow>(
          `INSERT INTO users (id, email, password_hash, display_name, phone, role, status, plan, plan_expires_at, must_change_password)
           VALUES ($1, $2, $3, $4, $5, 'member', 'active', 'free', NULL, FALSE)
           RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
          [newUserId, email, otpRow.password_hash, otpRow.full_name, otpRow.phone]
        );

        const userRow = insertedUser.rows[0];
        const ipAddress = getClientIp(req);
        const userAgent = getUserAgent(req);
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
          action: 'auth.register.instant_member',
          outcome: 'success',
          ipAddress,
          userAgent,
          metadata: { email, role: 'member', plan: 'free' },
        });

        // Optional welcome email (best-effort)
        void mailer
          .send({
            to: email,
            kind: 'welcome_member',
            subject: '[N2 道場] Chào mừng bạn đến với hệ thống ôn thi JLPT N2',
            text:
              `Xin chào ${otpRow.full_name},\n\n` +
              `Tài khoản N2 道場 (${email}) của bạn đã được kích hoạt thành công ở gói Free.\n` +
              `Chúc bạn ôn tập hiệu quả và chinh phục kỳ thi JLPT N2!`,
          })
          .catch(() => undefined);

        res.cookie(getSessionCookieName(), token, {
          httpOnly: true,
          sameSite: 'lax',
          secure: isCookieSecure(),
          path: '/',
          maxAge: ttlMs,
        });

        res.status(201).json({
          ok: true,
          mode: 'instant',
          user: toSafeUser({ ...userRow, last_login_at: nowIso }),
          token,
          sessionCode: sessionId.slice(0, 8).toUpperCase(),
          expiresAt: expiresAt.toISOString(),
          message: 'Xác thực email thành công! Tài khoản đã được kích hoạt và đăng nhập.',
        });
        return;
      }

      // B2B Mode: create pending_admin account_requests
      const pendingReq = await db.query<{ id: string }>(
        `SELECT id FROM account_requests
         WHERE LOWER(email) = $1 AND status = 'pending_admin'
         LIMIT 1`,
        [email]
      );
      if (pendingReq.rows.length > 0) {
        res.status(409).json({
          error: 'Yêu cầu đăng ký của email này đã tồn tại và đang chờ quản trị viên duyệt.',
        });
        return;
      }

      await db.query(
        'UPDATE email_otp_verifications SET verified_at = NOW(), consumed_at = NOW() WHERE id = $1',
        [otpRow.id]
      );

      const requestId = crypto.randomUUID();
      const inserted = await db.query<AccountRequestRow>(
        `INSERT INTO account_requests (id, email, full_name, phone, status, otp_verified_at)
         VALUES ($1, $2, $3, $4, 'pending_admin', NOW())
         RETURNING id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at`,
        [requestId, email, otpRow.full_name, otpRow.phone]
      );

      await writeAuditLog(db, {
        actorUserId: null,
        targetUserId: null,
        action: 'auth.register.request_created',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { email, requestId },
      });

      res.status(201).json({
        ok: true,
        mode: 'pending_admin',
        request: toSafeAccountRequest(inserted.rows[0]),
        message:
          'Xác thực email thành công! Yêu cầu đăng ký của bạn đã được gửi tới quản trị viên để xét duyệt.',
      });
    } catch (err) {
      console.error('[Auth /register/verify-otp Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể xác thực OTP lúc này.' });
    }
  });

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
        `SELECT id, email, password_hash, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at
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

      const safeUser = toSafeUser({ ...userRow, last_login_at: nowIso });
      await writeAuditLog(db, {
        actorUserId: userRow.id,
        targetUserId: userRow.id,
        action: 'auth.login.success',
        outcome: 'success',
        ipAddress,
        userAgent,
        metadata: { role: safeUser.role, plan: safeUser.plan },
      });

      res.cookie(getSessionCookieName(), token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isCookieSecure(),
        path: '/',
        maxAge: ttlMs,
      });

      res.status(200).json({
        user: safeUser,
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

  router.post('/change-password', requireAuth, async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        currentPassword?: unknown;
        newPassword?: unknown;
      };
      const currentPassword =
        typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

      if (!currentPassword || !newPassword) {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
        return;
      }
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' });
        return;
      }
      if (newPassword === currentPassword) {
        res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const userRes = await db.query<Pick<UserRow, 'id' | 'password_hash'>>(
        'SELECT id, password_hash FROM users WHERE id = $1 LIMIT 1',
        [req.user!.id]
      );
      if (userRes.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const valid = await verifyPassword(currentPassword, userRes.rows[0].password_hash ?? '');
      if (!valid) {
        await writeAuditLog(db, {
          actorUserId: req.user!.id,
          targetUserId: req.user!.id,
          action: 'auth.password.change',
          outcome: 'failure',
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
          metadata: { reason: 'invalid_current_password' },
        });
        res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
        return;
      }

      const nextHash = await hashPassword(newPassword);
      await db.query(
        'UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2',
        [nextHash, req.user!.id]
      );

      if (req.sessionId) {
        await db.query(
          'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL',
          [req.user!.id, req.sessionId]
        );
      }

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'auth.password.change',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      res.status(200).json({ ok: true, message: 'Đổi mật khẩu thành công.' });
    } catch (err) {
      console.error('[Auth /change-password Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể đổi mật khẩu lúc này.' });
    }
  });

  return router;
}

export function createAdminRouter(
  getDb: () => DbQueryable | null,
  options?: { mailer?: Mailer }
): express.Router {
  const router = express.Router();
  const mailer = options?.mailer ?? createDefaultMailer();

  async function isLastActiveAdmin(db: DbQueryable, targetUserId: string): Promise<boolean> {
    const targetRes = await db.query<{ role: string; status: string }>(
      'SELECT role, status FROM users WHERE id = $1 LIMIT 1',
      [targetUserId]
    );
    const target = targetRes.rows[0];
    if (!target || target.role !== 'admin' || target.status !== 'active') {
      return false;
    }
    const countRes = await db.query<{ cnt: number | string }>(
      "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND status = 'active'"
    );
    const activeAdmins = Number(countRes.rows[0]?.cnt ?? 0);
    return activeAdmins <= 1;
  }

  router.get('/users', async (_req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const result = await db.query<UserRow>(
        `SELECT id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at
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
        phone?: unknown;
        role?: unknown;
        status?: unknown;
        plan?: unknown;
      };

      const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const displayName =
        typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 120) : '';
      const phone = normalizePhone(body.phone);
      const role: UserRole | null =
        body.role === undefined ? 'member' : normalizeUserRole(body.role);
      const status: UserStatus = body.status === 'disabled' ? 'disabled' : 'active';
      const plan: UserPlan = normalizeUserPlan(body.plan);

      if (!email || !isValidEmail(email)) {
        res.status(400).json({ error: 'Email không hợp lệ.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu phải có tối thiểu 8 ký tự.' });
        return;
      }
      if (!role) {
        res.status(400).json({
          error: 'Role không hợp lệ (chỉ chấp nhận member, moderator hoặc admin).',
        });
        return;
      }
      if (body.status !== undefined && body.status !== 'active' && body.status !== 'disabled') {
        res.status(400).json({
          error: 'Trạng thái không hợp lệ (chỉ chấp nhận active hoặc disabled).',
        });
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
        `INSERT INTO users (id, email, password_hash, display_name, phone, role, status, plan, plan_expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)
         RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
        [id, email, passwordHash, displayName, phone, role, status, plan]
      );

      const created = inserted.rows[0];
      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: created.id,
        action: 'admin.user.create',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { role, status, plan, email },
      });

      res.status(201).json({ user: toSafeUser(created) });
    } catch (err) {
      console.error('[Admin POST /users Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tạo tài khoản lúc này.' });
    }
  });

  router.patch('/users/:id/role', async (req, res) => {
    try {
      const targetId = req.params.id;
      const body = (req.body ?? {}) as { role?: unknown };
      const nextRole = normalizeUserRole(body.role);
      if (!nextRole) {
        res.status(400).json({
          error: 'Role không hợp lệ (chỉ chấp nhận member, moderator hoặc admin).',
        });
        return;
      }
      if (targetId === req.user?.id && nextRole !== 'admin') {
        res.status(400).json({ error: 'Không thể tự hạ quyền tài khoản admin đang đăng nhập.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      if (nextRole !== 'admin' && (await isLastActiveAdmin(db, targetId))) {
        res.status(400).json({
          error: 'Không thể hạ quyền quản trị viên hoạt động cuối cùng của hệ thống.',
        });
        return;
      }

      const updated = await db.query<UserRow>(
        `UPDATE users
         SET role = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
        [nextRole, targetId]
      );

      if (updated.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: targetId,
        action: 'admin.user.role_update',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { role: nextRole },
      });

      res.status(200).json({ user: toSafeUser(updated.rows[0]) });
    } catch (err) {
      console.error('[Admin PATCH /users/:id/role Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể cập nhật vai trò tài khoản.' });
    }
  });

  router.patch('/users/:id/plan', async (req, res) => {
    try {
      const targetId = req.params.id;
      const body = (req.body ?? {}) as { plan?: unknown; planExpiresAt?: unknown };
      if (body.plan !== 'free' && body.plan !== 'pro') {
        res.status(400).json({ error: 'Gói tài khoản không hợp lệ (chỉ chấp nhận free hoặc pro).' });
        return;
      }
      const nextPlan: UserPlan = body.plan;

      let nextExpiresAt: string | null = null;
      if (nextPlan === 'pro' && body.planExpiresAt !== undefined && body.planExpiresAt !== null && body.planExpiresAt !== '') {
        if (typeof body.planExpiresAt !== 'string') {
          res.status(400).json({ error: 'planExpiresAt phải là chuỗi ngày ISO hợp lệ.' });
          return;
        }
        const parsedTs = Date.parse(body.planExpiresAt.trim());
        if (Number.isNaN(parsedTs)) {
          res.status(400).json({ error: 'planExpiresAt không đúng định dạng ngày giờ hợp lệ.' });
          return;
        }
        nextExpiresAt = new Date(parsedTs).toISOString();
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const updated = await db.query<UserRow>(
        `UPDATE users
         SET plan = $1, plan_expires_at = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
        [nextPlan, nextExpiresAt, targetId]
      );

      if (updated.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      await writeAuditLog(db, {
        actorUserId: req.user?.id ?? null,
        targetUserId: targetId,
        action: 'admin.user.plan_update',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { plan: nextPlan, planExpiresAt: nextExpiresAt },
      });

      res.status(200).json({ user: toSafeUser(updated.rows[0]) });
    } catch (err) {
      console.error('[Admin PATCH /users/:id/plan Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể cập nhật gói tài khoản.' });
    }
  });

  router.patch('/users/:id/status', async (req, res) => {
    try {
      const targetId = req.params.id;
      const body = (req.body ?? {}) as { status?: unknown };
      if (body.status !== 'active' && body.status !== 'disabled') {
        res.status(400).json({
          error: 'Trạng thái không hợp lệ (chỉ chấp nhận active hoặc disabled).',
        });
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

      if (nextStatus === 'disabled' && (await isLastActiveAdmin(db, targetId))) {
        res.status(400).json({
          error: 'Không thể khóa quản trị viên hoạt động cuối cùng của hệ thống.',
        });
        return;
      }

      const updated = await db.query<UserRow>(
        `UPDATE users
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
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
         SET password_hash = $1, must_change_password = TRUE, updated_at = NOW()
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

  router.get('/account-requests', async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const validStatuses = new Set(['pending_admin', 'approved', 'rejected']);

      const result = validStatuses.has(statusParam)
        ? await db.query<AccountRequestRow>(
            `SELECT id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at
             FROM account_requests
             WHERE status = $1
             ORDER BY created_at DESC`,
            [statusParam]
          )
        : await db.query<AccountRequestRow>(
            `SELECT id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at
             FROM account_requests
             ORDER BY created_at DESC`
          );

      res.status(200).json({
        requests: result.rows.map(toSafeAccountRequest),
      });
    } catch (err) {
      console.error('[Admin GET /account-requests Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tải danh sách yêu cầu đăng ký.' });
    }
  });

  router.post('/account-requests/:id/approve', async (req, res) => {
    try {
      const requestId = req.params.id;
      const body = (req.body ?? {}) as { role?: unknown; note?: unknown };
      const assignedRole: UserRole =
        body.role === 'moderator' ? 'moderator' : 'member';
      if (body.role !== undefined && body.role !== 'member' && body.role !== 'moderator') {
        res.status(400).json({
          error: 'Role cấp khi duyệt chỉ chấp nhận member hoặc moderator.',
        });
        return;
      }
      const reviewNote =
        typeof body.note === 'string' ? body.note.trim().slice(0, 400) || null : null;

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const found = await db.query<AccountRequestRow>(
        `SELECT id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at
         FROM account_requests
         WHERE id = $1
         LIMIT 1`,
        [requestId]
      );
      if (found.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy yêu cầu đăng ký.' });
        return;
      }

      const requestRow = found.rows[0];
      if (requestRow.status !== 'pending_admin') {
        res.status(409).json({ error: 'Yêu cầu đăng ký này đã được xử lý trước đó.' });
        return;
      }

      const existingUser = await db.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [normalizeEmail(requestRow.email)]
      );
      if (existingUser.rows.length > 0) {
        res.status(409).json({ error: 'Email này đã có tài khoản trong hệ thống.' });
        return;
      }

      const generatedPassword = generateTemporaryPassword(14);
      const passwordHash = await hashPassword(generatedPassword);
      const newUserId = crypto.randomUUID();

      const insertedUser = await db.query<UserRow>(
        `INSERT INTO users (id, email, password_hash, display_name, phone, role, status, plan, plan_expires_at, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', 'free', NULL, TRUE)
         RETURNING id, email, display_name, phone, role, status, plan, plan_expires_at, must_change_password, last_login_at, created_at`,
        [
          newUserId,
          normalizeEmail(requestRow.email),
          passwordHash,
          requestRow.full_name,
          requestRow.phone,
          assignedRole,
        ]
      );

      const updatedReq = await db.query<AccountRequestRow>(
        `UPDATE account_requests
         SET status = 'approved',
             reviewed_by = $1,
             reviewed_at = NOW(),
             review_note = $2,
             created_user_id = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at`,
        [req.user!.id, reviewNote, newUserId, requestId]
      );

      const delivery = await mailer.send({
        to: normalizeEmail(requestRow.email),
        kind: 'account_approved',
        subject: '[N2 道場] Tài khoản của bạn đã được phê duyệt',
        text:
          `Xin chào ${requestRow.full_name},\n\n` +
          `Yêu cầu đăng ký tài khoản N2 道場 của bạn đã được quản trị viên phê duyệt.\n` +
          `Email đăng nhập: ${normalizeEmail(requestRow.email)}\n` +
          `Mật khẩu tạm thời: ${generatedPassword}\n` +
          `Vai trò: ${assignedRole}\n\n` +
          `Bạn có thể đăng nhập ngay và đổi sang mật khẩu cá nhân bất cứ lúc nào.`,
      });

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: newUserId,
        action: 'admin.account_request.approve',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          requestId,
          email: normalizeEmail(requestRow.email),
          assignedRole,
          deliveryChannel: delivery.channel,
        },
      });

      res.status(200).json({
        ok: true,
        request: toSafeAccountRequest(updatedReq.rows[0]),
        user: toSafeUser(insertedUser.rows[0]),
        delivery: {
          channel: delivery.channel,
          messageId: delivery.messageId,
        },
      });
    } catch (err) {
      console.error('[Admin POST /account-requests/:id/approve Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể duyệt yêu cầu đăng ký lúc này.' });
    }
  });

  router.post('/account-requests/:id/reject', async (req, res) => {
    try {
      const requestId = req.params.id;
      const body = (req.body ?? {}) as { note?: unknown };
      const reviewNote =
        typeof body.note === 'string' ? body.note.trim().slice(0, 400) || null : null;

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const found = await db.query<AccountRequestRow>(
        `SELECT id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at
         FROM account_requests
         WHERE id = $1
         LIMIT 1`,
        [requestId]
      );
      if (found.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy yêu cầu đăng ký.' });
        return;
      }

      const requestRow = found.rows[0];
      if (requestRow.status !== 'pending_admin') {
        res.status(409).json({ error: 'Yêu cầu đăng ký này đã được xử lý trước đó.' });
        return;
      }

      const updatedReq = await db.query<AccountRequestRow>(
        `UPDATE account_requests
         SET status = 'rejected',
             reviewed_by = $1,
             reviewed_at = NOW(),
             review_note = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, email, full_name, phone, status, otp_verified_at, reviewed_by, reviewed_at, review_note, created_user_id, created_at`,
        [req.user!.id, reviewNote, requestId]
      );

      await mailer.send({
        to: normalizeEmail(requestRow.email),
        kind: 'account_rejected',
        subject: '[N2 道場] Thông báo về yêu cầu đăng ký tài khoản',
        text:
          `Xin chào ${requestRow.full_name},\n\n` +
          `Rất tiếc, yêu cầu đăng ký tài khoản N2 道場 của bạn chưa được phê duyệt.${
            reviewNote ? `\nLý do: ${reviewNote}` : ''
          }\n\nVui lòng liên hệ quản trị viên nếu cần hỗ trợ thêm.`,
      });

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: null,
        action: 'admin.account_request.reject',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          requestId,
          email: normalizeEmail(requestRow.email),
        },
      });

      res.status(200).json({
        ok: true,
        request: toSafeAccountRequest(updatedReq.rows[0]),
      });
    } catch (err) {
      console.error('[Admin POST /account-requests/:id/reject Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể từ chối yêu cầu đăng ký lúc này.' });
    }
  });

  return router;
}
