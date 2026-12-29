import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAuditLog } from '../auth/audit';
import { hashPassword, normalizeEmail } from '../auth/crypto';
import { closePool, getPool, sanitizeErrorMessage } from '../db/pool';

const __filename = fileURLToPath(import.meta.url);

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function printUsage(): void {
  console.log(`Usage:
  npm run admin:user -- create --email <email> --password <password> [--role member|moderator|admin] [--name "<name>"]
  npm run admin:user -- disable --email <email>
  npm run admin:user -- enable --email <email>
  npm run admin:user -- reset-password --email <email> --password <password>`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || !['create', 'disable', 'enable', 'reset-password'].includes(command)) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const rawEmail = getFlag(args, '--email') ?? '';
  const email = normalizeEmail(rawEmail);
  if (!email || !email.includes('@')) {
    console.error('[admin:user] Valid --email is required.');
    process.exitCode = 1;
    return;
  }

  const pool = getPool();
  if (!pool) {
    console.error('[admin:user] DATABASE_URL is not configured.');
    process.exitCode = 1;
    return;
  }

  try {
    if (command === 'create') {
      const password = getFlag(args, '--password') ?? '';
      const roleArg = getFlag(args, '--role') ?? 'member';
      const displayName = (getFlag(args, '--name') ?? '').trim();

      if (password.length < 8) {
        console.error('[admin:user] --password must be at least 8 characters.');
        process.exitCode = 1;
        return;
      }
      if (roleArg !== 'admin' && roleArg !== 'moderator' && roleArg !== 'member') {
        console.error('[admin:user] --role must be "member", "moderator", or "admin".');
        process.exitCode = 1;
        return;
      }

      const existing = await pool.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email]
      );
      if (existing.rows.length > 0) {
        console.error(`[admin:user] User already exists: ${email}`);
        process.exitCode = 1;
        return;
      }

      const id = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      await pool.query(
        `INSERT INTO users (id, email, password_hash, display_name, role, status)
         VALUES ($1, $2, $3, $4, $5, 'active')`,
        [id, email, passwordHash, displayName, roleArg]
      );

      await writeAuditLog(pool, {
        actorUserId: null,
        targetUserId: id,
        action: 'admin.user.create',
        outcome: 'success',
        metadata: { via: 'cli', role: roleArg, email },
      });

      console.log(`[admin:user] Created ${roleArg} account: ${email} (id=${id})`);
      return;
    }

    const found = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [email]
    );
    if (found.rows.length === 0) {
      console.error(`[admin:user] User not found: ${email}`);
      process.exitCode = 1;
      return;
    }
    const userId = found.rows[0].id;

    if (command === 'disable' || command === 'enable') {
      const nextStatus = command === 'disable' ? 'disabled' : 'active';
      await pool.query('UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2', [
        nextStatus,
        userId,
      ]);
      if (nextStatus === 'disabled') {
        await pool.query(
          'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
          [userId]
        );
      }
      await writeAuditLog(pool, {
        actorUserId: null,
        targetUserId: userId,
        action: nextStatus === 'disabled' ? 'admin.user.disable' : 'admin.user.enable',
        outcome: 'success',
        metadata: { via: 'cli', status: nextStatus, email },
      });
      console.log(`[admin:user] Updated ${email} status -> ${nextStatus}`);
      return;
    }

    if (command === 'reset-password') {
      const password = getFlag(args, '--password') ?? '';
      if (password.length < 8) {
        console.error('[admin:user] --password must be at least 8 characters.');
        process.exitCode = 1;
        return;
      }
      const passwordHash = await hashPassword(password);
      await pool.query(
        'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [passwordHash, userId]
      );
      await pool.query(
        'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [userId]
      );
      await writeAuditLog(pool, {
        actorUserId: null,
        targetUserId: userId,
        action: 'admin.user.reset_password',
        outcome: 'success',
        metadata: { via: 'cli', email },
      });
      console.log(`[admin:user] Password reset and sessions revoked for ${email}`);
    }
  } catch (err) {
    console.error('[admin:user] Failed:', sanitizeErrorMessage(err));
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isMain) {
  void main();
}
