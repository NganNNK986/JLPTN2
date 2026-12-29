import type { Request } from 'express';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';

export interface AuditLogEntry {
  actorUserId?: string | null;
  targetUserId?: string | null;
  action: string;
  outcome: 'success' | 'failure';
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|password_hash|token|tokenhash|token_hash|secret|apikey|api_key|authorization|cookie|connectionstring|databaseurl|database_url)$/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      cleaned[key] = sanitizeValue(val, depth + 1);
    }
    return cleaned;
  }
  if (typeof value === 'string') {
    return sanitizeErrorMessage(value);
  }
  return value;
}

export function sanitizeAuditMetadata(
  meta?: Record<string, unknown>
): Record<string, unknown> {
  if (!meta) {
    return {};
  }
  return sanitizeValue(meta, 0) as Record<string, unknown>;
}

export function getClientIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

export function getUserAgent(req: Request): string | null {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' && ua.trim() ? ua.slice(0, 512) : null;
}

export async function writeAuditLog(
  db: DbQueryable | null,
  entry: AuditLogEntry
): Promise<void> {
  if (!db) {
    return;
  }

  try {
    const safeMetadata = sanitizeAuditMetadata(entry.metadata);
    await db.query(
      `INSERT INTO audit_logs (
         actor_user_id,
         target_user_id,
         action,
         outcome,
         ip_address,
         user_agent,
         metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        entry.actorUserId ?? null,
        entry.targetUserId ?? null,
        entry.action,
        entry.outcome,
        entry.ipAddress ?? null,
        entry.userAgent ?? null,
        JSON.stringify(safeMetadata),
      ]
    );
  } catch (err) {
    console.warn('[AuditLog Error]', sanitizeErrorMessage(err));
  }
}
