import crypto from 'node:crypto';
import type { DbQueryable } from '../db/pool';

const AES_ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const GEMINI_PROVIDER = 'gemini';

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface ByokStatusResult {
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
}

export type ResolveByokKeyResult =
  | { ok: true; apiKey: string }
  | {
      ok: false;
      code:
        | 'BYOK_NOT_CONFIGURED'
        | 'BYOK_ENCRYPTION_UNAVAILABLE'
        | 'BYOK_DECRYPT_FAILED';
    };

interface ByokRow {
  id: string;
  key_label: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  is_active: boolean;
  updated_at: Date | string;
}

export function getByokMasterKey(): Buffer | null {
  const raw = (process.env.BYOK_ENCRYPTION_KEY ?? '').trim();
  if (!raw || raw.startsWith('CHANGE_ME')) {
    return null;
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  try {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === KEY_BYTES) {
      return decoded;
    }
  } catch {
    return null;
  }

  return null;
}

export function encryptApiKey(plainKey: string, masterKey: Buffer): EncryptedPayload {
  if (masterKey.length !== KEY_BYTES) {
    throw new Error('BYOK master key must be 32 bytes.');
  }
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, masterKey, iv);
  const encrypted = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptApiKey(record: EncryptedPayload, masterKey: Buffer): string {
  if (masterKey.length !== KEY_BYTES) {
    throw new Error('BYOK master key must be 32 bytes.');
  }
  const iv = Buffer.from(record.iv, 'base64');
  const authTag = Buffer.from(record.authTag, 'base64');
  const ciphertext = Buffer.from(record.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv(AES_ALGORITHM, masterKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(plainKey: string): string {
  const trimmed = plainKey.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  return `••••••••${trimmed.slice(-4)}`;
}

export function isValidGeminiKeyFormat(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length < 16 || trimmed.length > 256) {
    return false;
  }
  if (/\s/.test(trimmed)) {
    return false;
  }
  if (trimmed === 'MY_GEMINI_API_KEY') {
    return false;
  }
  return true;
}

function toIsoString(val: Date | string | null | undefined): string | null {
  if (!val) {
    return null;
  }
  return val instanceof Date ? val.toISOString() : String(val);
}

export async function getByokStatus(
  db: DbQueryable,
  userId: string,
  masterKey: Buffer | null = getByokMasterKey()
): Promise<ByokStatusResult> {
  const res = await db.query<ByokRow>(
    `SELECT id, key_label, ciphertext, iv, auth_tag, is_active, updated_at
     FROM byok_keys
     WHERE user_id = $1 AND provider = $2 AND is_active = TRUE
     LIMIT 1`,
    [userId, GEMINI_PROVIDER]
  );

  if (res.rows.length === 0) {
    return { configured: false, maskedKey: null, updatedAt: null };
  }

  const row = res.rows[0];
  let maskedKey = row.key_label && row.key_label !== 'default' ? row.key_label : null;
  if (!maskedKey && masterKey) {
    try {
      const plain = decryptApiKey(
        { ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag },
        masterKey
      );
      maskedKey = maskApiKey(plain);
    } catch {
      maskedKey = '••••••••';
    }
  }

  return {
    configured: true,
    maskedKey: maskedKey ?? '••••••••',
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function upsertByokKey(
  db: DbQueryable,
  userId: string,
  plainKey: string,
  masterKey: Buffer
): Promise<ByokStatusResult> {
  const trimmed = plainKey.trim();
  const maskedKey = maskApiKey(trimmed);
  const encrypted = encryptApiKey(trimmed, masterKey);
  const id = crypto.randomUUID();

  const res = await db.query<{ updated_at: Date | string }>(
    `INSERT INTO byok_keys (
       id, user_id, provider, key_label, ciphertext, iv, auth_tag, key_version, is_active, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, TRUE, NOW())
     ON CONFLICT (user_id, provider) DO UPDATE SET
       key_label = EXCLUDED.key_label,
       ciphertext = EXCLUDED.ciphertext,
       iv = EXCLUDED.iv,
       auth_tag = EXCLUDED.auth_tag,
       key_version = EXCLUDED.key_version,
       is_active = TRUE,
       updated_at = NOW()
     RETURNING updated_at`,
    [
      id,
      userId,
      GEMINI_PROVIDER,
      maskedKey,
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.authTag,
    ]
  );

  return {
    configured: true,
    maskedKey,
    updatedAt: toIsoString(res.rows[0]?.updated_at) ?? new Date().toISOString(),
  };
}

export async function deleteByokKey(
  db: DbQueryable,
  userId: string
): Promise<{ deleted: boolean }> {
  const res = await db.query<{ id: string }>(
    `DELETE FROM byok_keys
     WHERE user_id = $1 AND provider = $2
     RETURNING id`,
    [userId, GEMINI_PROVIDER]
  );
  return { deleted: res.rows.length > 0 };
}

export async function resolveUserGeminiApiKey(
  db: DbQueryable,
  userId: string,
  masterKey: Buffer | null = getByokMasterKey()
): Promise<ResolveByokKeyResult> {
  const res = await db.query<Pick<ByokRow, 'ciphertext' | 'iv' | 'auth_tag'>>(
    `SELECT ciphertext, iv, auth_tag
     FROM byok_keys
     WHERE user_id = $1 AND provider = $2 AND is_active = TRUE
     LIMIT 1`,
    [userId, GEMINI_PROVIDER]
  );

  if (res.rows.length === 0) {
    return { ok: false, code: 'BYOK_NOT_CONFIGURED' };
  }

  if (!masterKey) {
    return { ok: false, code: 'BYOK_ENCRYPTION_UNAVAILABLE' };
  }

  try {
    const row = res.rows[0];
    const apiKey = decryptApiKey(
      { ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag },
      masterKey
    );
    if (!apiKey) {
      return { ok: false, code: 'BYOK_DECRYPT_FAILED' };
    }
    return { ok: true, apiKey };
  } catch {
    return { ok: false, code: 'BYOK_DECRYPT_FAILED' };
  }
}
