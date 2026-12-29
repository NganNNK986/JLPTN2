import express from 'express';
import { getClientIp, getUserAgent, writeAuditLog } from '../auth/audit';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';
import {
  deleteByokKey,
  getByokMasterKey,
  getByokStatus,
  isValidGeminiKeyFormat,
  upsertByokKey,
} from './service';

export function createByokRouter(getDb: () => DbQueryable | null): express.Router {
  const router = express.Router();

  router.get('/status', async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const status = await getByokStatus(db, req.user!.id);
      res.status(200).json(status);
    } catch (err) {
      console.error('[BYOK GET /status Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể kiểm tra trạng thái khóa BYOK lúc này.' });
    }
  });

  router.put('/key', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { apiKey?: unknown; key?: unknown };
      const rawKey =
        typeof body.apiKey === 'string'
          ? body.apiKey
          : typeof body.key === 'string'
            ? body.key
            : '';

      if (!isValidGeminiKeyFormat(rawKey)) {
        res.status(400).json({
          error:
            'Khóa Gemini API không hợp lệ (cần tối thiểu 16 ký tự, không chứa khoảng trắng).',
        });
        return;
      }

      const masterKey = getByokMasterKey();
      if (!masterKey) {
        res.status(503).json({
          error: 'Máy chủ chưa cấu hình BYOK_ENCRYPTION_KEY hợp lệ để mã hóa khóa.',
          code: 'BYOK_ENCRYPTION_UNAVAILABLE',
        });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const status = await upsertByokKey(db, req.user!.id, rawKey, masterKey);
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'byok.key.update',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { provider: 'gemini', maskedKey: status.maskedKey },
      });

      res.status(200).json(status);
    } catch (err) {
      console.error('[BYOK PUT /key Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể lưu khóa BYOK lúc này.' });
    }
  });

  router.delete('/key', async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const { deleted } = await deleteByokKey(db, req.user!.id);
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'byok.key.delete',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { provider: 'gemini', deleted },
      });

      res.status(200).json({
        ok: true,
        configured: false,
        maskedKey: null,
        deleted,
      });
    } catch (err) {
      console.error('[BYOK DELETE /key Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể xóa khóa BYOK lúc này.' });
    }
  });

  return router;
}
