import crypto from 'node:crypto';
import express from 'express';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';

const VALID_SKILLS = new Set(['kanji', 'vocab', 'grammar', 'reading']);
const VALID_STATUSES = new Set(['new', 'forgot', 'hard', 'mastered']);
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ITEMS_PER_SYNC = 10_000;
const MAX_LOGS_PER_SYNC = 730;

interface SrsRow {
  item_id: string;
  skill: 'kanji' | 'vocab' | 'grammar' | 'reading';
  status: 'new' | 'forgot' | 'hard' | 'mastered';
  interval_days: number;
  ease_factor: number;
  repetitions: number;
  lapses: number;
  last_reviewed_at: Date | string | null;
  next_review_at: Date | string | null;
  updated_at: Date | string;
}

interface DailyLogRow {
  review_date: Date | string;
  reviewed_count: number;
  mastered_count: number;
  quiz_correct: number;
  quiz_total: number;
}

interface StudySettingsRow {
  exam_date: Date | string | null;
  speech_rate: number;
}

interface SyncItemInput {
  itemId: string;
  skill: 'kanji' | 'vocab' | 'grammar' | 'reading';
  srs: {
    status: 'new' | 'forgot' | 'hard' | 'mastered';
    intervalDays: number;
    easeFactor: number;
    repetitions: number;
    lapses: number;
    lastReviewedAt?: string | null;
    nextReviewAt?: string | null;
  };
}

interface SyncDailyLogInput {
  date: string;
  reviewedCount: number;
  masteredCount: number;
  quizCorrect: number;
  quizTotal: number;
}

function toDateOnly(val: Date | string | null | undefined): string | undefined {
  if (!val) {
    return undefined;
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  return str.length >= 10 ? str.slice(0, 10) : str || undefined;
}

function toIsoString(val: Date | string | null | undefined): string | undefined {
  if (!val) {
    return undefined;
  }
  return val instanceof Date ? val.toISOString() : String(val);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function createProgressRouter(getDb: () => DbQueryable | null): express.Router {
  const router = express.Router();

  router.get('/', async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const userId = req.user!.id;
      const [srsRes, logsRes, settingsRes] = await Promise.all([
        db.query<SrsRow>(
          `SELECT item_id, skill, status, interval_days, ease_factor, repetitions, lapses, last_reviewed_at, next_review_at, updated_at
           FROM srs_progress
           WHERE user_id = $1
           ORDER BY updated_at DESC`,
          [userId]
        ),
        db.query<DailyLogRow>(
          `SELECT review_date, reviewed_count, mastered_count, quiz_correct, quiz_total
           FROM daily_review_logs
           WHERE user_id = $1
           ORDER BY review_date DESC`,
          [userId]
        ),
        db.query<StudySettingsRow>(
          `SELECT exam_date, speech_rate
           FROM user_study_settings
           WHERE user_id = $1
           LIMIT 1`,
          [userId]
        ),
      ]);

      const items = srsRes.rows.map((row) => ({
        itemId: row.item_id,
        skill: row.skill,
        srs: {
          status: row.status,
          intervalDays: Number(row.interval_days) || 0,
          easeFactor: Number(row.ease_factor) || 2.5,
          repetitions: Number(row.repetitions) || 0,
          lapses: Number(row.lapses) || 0,
          lastReviewedAt: toIsoString(row.last_reviewed_at),
          nextReviewAt: toDateOnly(row.next_review_at),
        },
        updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
      }));

      const dailyLogs = logsRes.rows.map((row) => ({
        date: toDateOnly(row.review_date) ?? '',
        reviewedCount: Number(row.reviewed_count) || 0,
        masteredCount: Number(row.mastered_count) || 0,
        quizCorrect: Number(row.quiz_correct) || 0,
        quizTotal: Number(row.quiz_total) || 0,
      }));

      const settings = settingsRes.rows[0];
      res.status(200).json({
        items,
        dailyLogs,
        examDate: settings ? (toDateOnly(settings.exam_date) ?? null) : null,
        speechRate: settings ? Number(settings.speech_rate) : null,
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[Progress GET /api/progress Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
    }
  });

  router.put('/', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        items?: unknown;
        dailyLogs?: unknown;
        examDate?: unknown;
        speechRate?: unknown;
      };

      const parsedItems: SyncItemInput[] = [];
      if (body.items !== undefined) {
        if (!Array.isArray(body.items)) {
          res.status(400).json({ error: 'Trường items phải là mảng.' });
          return;
        }
        if (body.items.length > MAX_ITEMS_PER_SYNC) {
          res.status(400).json({ error: `Số lượng items đồng bộ vượt quá giới hạn ${MAX_ITEMS_PER_SYNC}.` });
          return;
        }
        for (const raw of body.items) {
          if (!raw || typeof raw !== 'object') {
            res.status(400).json({ error: 'Phần tử trong items không hợp lệ.' });
            return;
          }
          const entry = raw as Record<string, unknown>;
          const itemId = typeof entry.itemId === 'string' ? entry.itemId.trim() : '';
          const skill = typeof entry.skill === 'string' ? entry.skill : '';
          const srs = entry.srs as Record<string, unknown> | undefined;
          if (!itemId || itemId.length > 200 || !VALID_SKILLS.has(skill) || !srs || typeof srs !== 'object') {
            res.status(400).json({ error: 'Dữ liệu SRS item không hợp lệ.' });
            return;
          }
          const status = typeof srs.status === 'string' ? srs.status : '';
          const intervalDays = Number(srs.intervalDays ?? 0);
          const easeFactor = Number(srs.easeFactor ?? 2.5);
          const repetitions = Number(srs.repetitions ?? 0);
          const lapses = Number(srs.lapses ?? 0);
          const nextReviewAt =
            typeof srs.nextReviewAt === 'string' && srs.nextReviewAt.trim()
              ? srs.nextReviewAt.trim()
              : null;
          const lastReviewedAt =
            typeof srs.lastReviewedAt === 'string' && srs.lastReviewedAt.trim()
              ? srs.lastReviewedAt.trim()
              : null;

          if (
            !VALID_STATUSES.has(status) ||
            !isNonNegativeInt(intervalDays) ||
            !Number.isFinite(easeFactor) ||
            easeFactor < 1.0 ||
            easeFactor > 5.0 ||
            !isNonNegativeInt(repetitions) ||
            !isNonNegativeInt(lapses) ||
            (nextReviewAt !== null && !DATE_ISO_RE.test(nextReviewAt))
          ) {
            res.status(400).json({ error: `Thông số SRS không hợp lệ cho item "${itemId}".` });
            return;
          }

          parsedItems.push({
            itemId,
            skill: skill as SyncItemInput['skill'],
            srs: {
              status: status as SyncItemInput['srs']['status'],
              intervalDays,
              easeFactor,
              repetitions,
              lapses,
              lastReviewedAt,
              nextReviewAt,
            },
          });
        }
      }

      const parsedLogs: SyncDailyLogInput[] = [];
      if (body.dailyLogs !== undefined) {
        if (!Array.isArray(body.dailyLogs)) {
          res.status(400).json({ error: 'Trường dailyLogs phải là mảng.' });
          return;
        }
        if (body.dailyLogs.length > MAX_LOGS_PER_SYNC) {
          res.status(400).json({ error: `Số lượng dailyLogs vượt quá giới hạn ${MAX_LOGS_PER_SYNC}.` });
          return;
        }
        for (const raw of body.dailyLogs) {
          if (!raw || typeof raw !== 'object') {
            res.status(400).json({ error: 'Phần tử trong dailyLogs không hợp lệ.' });
            return;
          }
          const log = raw as Record<string, unknown>;
          const date = typeof log.date === 'string' ? log.date.trim() : '';
          const reviewedCount = Number(log.reviewedCount ?? 0);
          const masteredCount = Number(log.masteredCount ?? 0);
          const quizCorrect = Number(log.quizCorrect ?? 0);
          const quizTotal = Number(log.quizTotal ?? 0);

          if (
            !DATE_ISO_RE.test(date) ||
            !isNonNegativeInt(reviewedCount) ||
            !isNonNegativeInt(masteredCount) ||
            !isNonNegativeInt(quizCorrect) ||
            !isNonNegativeInt(quizTotal)
          ) {
            res.status(400).json({ error: `Dữ liệu dailyLogs không hợp lệ cho ngày "${date}".` });
            return;
          }

          parsedLogs.push({ date, reviewedCount, masteredCount, quizCorrect, quizTotal });
        }
      }

      let examDate: string | null | undefined;
      if (body.examDate !== undefined) {
        if (body.examDate === null || body.examDate === '') {
          examDate = null;
        } else if (typeof body.examDate === 'string' && DATE_ISO_RE.test(body.examDate.trim())) {
          examDate = body.examDate.trim();
        } else {
          res.status(400).json({ error: 'examDate phải có định dạng YYYY-MM-DD.' });
          return;
        }
      }

      let speechRate: number | undefined;
      if (body.speechRate !== undefined) {
        const rate = Number(body.speechRate);
        if (!Number.isFinite(rate) || rate < 0.5 || rate > 2.0) {
          res.status(400).json({ error: 'speechRate phải nằm trong khoảng 0.5 đến 2.0.' });
          return;
        }
        speechRate = rate;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const userId = req.user!.id;

      for (const item of parsedItems) {
        await db.query(
          `INSERT INTO srs_progress (
             id, user_id, item_id, skill, status, interval_days, ease_factor, repetitions, lapses, last_reviewed_at, next_review_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
           ON CONFLICT (user_id, item_id) DO UPDATE SET
             skill = EXCLUDED.skill,
             status = EXCLUDED.status,
             interval_days = EXCLUDED.interval_days,
             ease_factor = EXCLUDED.ease_factor,
             repetitions = EXCLUDED.repetitions,
             lapses = EXCLUDED.lapses,
             last_reviewed_at = EXCLUDED.last_reviewed_at,
             next_review_at = EXCLUDED.next_review_at,
             updated_at = NOW()`,
          [
            crypto.randomUUID(),
            userId,
            item.itemId,
            item.skill,
            item.srs.status,
            item.srs.intervalDays,
            item.srs.easeFactor,
            item.srs.repetitions,
            item.srs.lapses,
            item.srs.lastReviewedAt ?? null,
            item.srs.nextReviewAt ?? null,
          ]
        );
      }

      for (const log of parsedLogs) {
        await db.query(
          `INSERT INTO daily_review_logs (
             user_id, review_date, reviewed_count, mastered_count, quiz_correct, quiz_total, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id, review_date) DO UPDATE SET
             reviewed_count = EXCLUDED.reviewed_count,
             mastered_count = EXCLUDED.mastered_count,
             quiz_correct = EXCLUDED.quiz_correct,
             quiz_total = EXCLUDED.quiz_total,
             updated_at = NOW()`,
          [
            userId,
            log.date,
            log.reviewedCount,
            log.masteredCount,
            log.quizCorrect,
            log.quizTotal,
          ]
        );
      }

      if (examDate !== undefined || speechRate !== undefined) {
        await db.query(
          `INSERT INTO user_study_settings (user_id, exam_date, speech_rate, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             exam_date = COALESCE($2, user_study_settings.exam_date),
             speech_rate = COALESCE($3, user_study_settings.speech_rate),
             updated_at = NOW()`,
          [userId, examDate ?? null, speechRate ?? 0.95]
        );
      }

      res.status(200).json({
        ok: true,
        upsertedItems: parsedItems.length,
        upsertedDailyLogs: parsedLogs.length,
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[Progress PUT /api/progress Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể đồng bộ tiến độ học tập lúc này.' });
    }
  });

  return router;
}
