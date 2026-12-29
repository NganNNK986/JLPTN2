import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAuditLog } from '../auth/audit';
import { hashPassword, normalizeEmail } from '../auth/crypto';
import { closePool, type DbQueryable, getPool, sanitizeErrorMessage } from './pool';

const __filename = fileURLToPath(import.meta.url);

export interface SeedAdminOptions {
  email: string;
  password: string;
  displayName: string;
}

export async function seedInitialAdmin(
  db: DbQueryable,
  opts: SeedAdminOptions
): Promise<{ created: boolean; email: string; userId: string | null }> {
  const email = normalizeEmail(opts.email);
  if (!email || !email.includes('@')) {
    throw new Error('Invalid admin email.');
  }
  if (!opts.password || opts.password.length < 8 || opts.password === 'CHANGE_ME_STRONG_PASSWORD') {
    throw new Error('ADMIN_PASSWORD must be set (>= 8 chars) and must not use the placeholder value.');
  }

  const existing = await db.query<{ id: string }>(
    'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
    [email]
  );

  if (existing.rows.length > 0) {
    return { created: false, email, userId: existing.rows[0].id };
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(opts.password);
  const displayName = (opts.displayName || 'JLPT N2 Admin').trim();

  const inserted = await db.query<{ id: string }>(
    `INSERT INTO users (id, email, password_hash, display_name, role, status)
     VALUES ($1, $2, $3, $4, 'admin', 'active')
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [userId, email, passwordHash, displayName]
  );

  if (inserted.rows.length === 0) {
    return { created: false, email, userId: null };
  }

  const createdId = inserted.rows[0].id;
  await writeAuditLog(db, {
    actorUserId: null,
    targetUserId: createdId,
    action: 'admin.seed.create',
    outcome: 'success',
    metadata: { via: 'seed', email },
  });

  return { created: true, email, userId: createdId };
}

function getCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  const pool = getPool();
  if (!pool) {
    console.error('[db:seed] DATABASE_URL is not configured.');
    process.exitCode = 1;
    return;
  }

  const email = getCliArg('--email') ?? process.env.ADMIN_EMAIL ?? 'admin@jlptn2.local';
  const password = getCliArg('--password') ?? process.env.ADMIN_PASSWORD ?? '';
  const displayName = getCliArg('--name') ?? process.env.ADMIN_DISPLAY_NAME ?? 'JLPT N2 Admin';

  try {
    const result = await seedInitialAdmin(pool, { email, password, displayName });
    if (result.created) {
      console.log(`[db:seed] Created initial admin account: ${result.email}`);
    } else {
      console.log(`[db:seed] Admin account already exists for ${result.email}; no changes made.`);
    }
  } catch (err) {
    console.error('[db:seed] Failed:', sanitizeErrorMessage(err));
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
