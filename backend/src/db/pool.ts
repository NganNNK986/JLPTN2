import { Pool } from 'pg';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface DbQueryable {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<DbQueryResult<T>>;
}

let singletonPool: Pool | null = null;
let singletonUrl: string | null = null;

export function sanitizeErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unknown error';
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/(password|smtp_pass|pass|token|secret|apikey|api_key)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}

export function getPool(): Pool | null {
  const connectionString = (process.env.DATABASE_URL ?? '').trim();
  if (!connectionString) {
    return null;
  }

  if (singletonPool && singletonUrl === connectionString) {
    return singletonPool;
  }

  const sslEnabled =
    process.env.DATABASE_SSL === 'true' ||
    process.env.PGSSLMODE === 'require';

  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    max: 10,
    ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
  });

  pool.on('error', (err) => {
    console.error('[DB Pool Error]', sanitizeErrorMessage(err));
  });

  singletonPool = pool;
  singletonUrl = connectionString;
  return singletonPool;
}

export async function closePool(): Promise<void> {
  if (singletonPool) {
    const poolToClose = singletonPool;
    singletonPool = null;
    singletonUrl = null;
    await poolToClose.end();
  }
}

export async function pingDatabase(
  db?: DbQueryable | null
): Promise<{ ok: boolean; latencyMs: number }> {
  const target = db === undefined ? getPool() : db;
  if (!target) {
    return { ok: false, latencyMs: 0 };
  }

  const startedAt = Date.now();
  try {
    await target.query('SELECT 1');
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (err) {
    console.error('[DB Healthcheck Error]', sanitizeErrorMessage(err));
    return { ok: false, latencyMs: Date.now() - startedAt };
  }
}
