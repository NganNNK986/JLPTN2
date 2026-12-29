import crypto from 'node:crypto';
import express from 'express';
import { getClientIp, getUserAgent, writeAuditLog } from '../auth/audit';
import type { UserRole } from '../auth/middleware';
import { type DbQueryable, sanitizeErrorMessage } from '../db/pool';

const VALID_SKILLS = new Set(['kanji', 'vocab', 'grammar']);
const MAX_IMPORT_ITEMS = 5_000;

interface ContentItemRow {
  id: string;
  skill: 'kanji' | 'vocab' | 'grammar';
  topic: string;
  term: string;
  reading: string;
  han_viet: string;
  meaning: string;
  example_jp: string;
  example_reading: string | null;
  example_vi: string;
  distinction_tip: string;
  blank_sentence: string | null;
  blank_answer: string | null;
  blank_distractors: unknown;
  created_at: Date | string;
}

interface ContentBatchRow {
  id: string;
  title: string;
  default_skill: 'kanji' | 'vocab' | 'grammar';
  status: 'draft' | 'approved' | 'rejected';
  item_count: number;
  skipped_invalid: number;
  items_json: unknown;
  submitted_by: string;
  submitted_by_email?: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  created_at: Date | string;
  updated_at?: Date | string;
  reviewed_at: Date | string | null;
  published_at: Date | string | null;
}

interface NormalizedImportItem {
  skill: 'kanji' | 'vocab' | 'grammar';
  topic: string;
  term: string;
  reading: string;
  hanViet: string;
  meaning: string;
  exampleJp: string;
  exampleReading: string | null;
  exampleVi: string;
  distinctionTip: string;
  blankSentence: string | null;
  blankAnswer: string | null;
  blankDistractors: string[] | null;
}

function toIso(val: Date | string | null | undefined): string | null {
  return !val ? null : val instanceof Date ? val.toISOString() : String(val);
}

function mapSkill(raw: unknown, fallback: 'kanji' | 'vocab' | 'grammar'): 'kanji' | 'vocab' | 'grammar' {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'kanji' || v.includes('hán tự') || v.includes('han tu') || v === '漢字') {
    return 'kanji';
  }
  if (v === 'grammar' || v.includes('ngữ pháp') || v.includes('ngu phap') || v === '文法') {
    return 'grammar';
  }
  if (v === 'vocab' || v === 'vocabulary' || v.includes('từ vựng') || v.includes('tu vung') || v === '語彙') {
    return 'vocab';
  }
  return fallback;
}

function normalizeEntry(
  raw: unknown,
  defaultSkill: 'kanji' | 'vocab' | 'grammar',
  defaultTopic: string
): NormalizedImportItem | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const term = String(obj.term ?? obj.word ?? obj.kanji ?? '').trim();
  const meaning = String(obj.meaning ?? obj.vietnamese ?? '').trim();
  if (!term || !meaning || term.length > 200 || meaning.length > 500) {
    return null;
  }

  const skill = mapSkill(obj.skill ?? obj.category, defaultSkill);
  const topic = String(obj.topic ?? defaultTopic).trim().slice(0, 160) || defaultTopic;
  const reading = (String(obj.reading ?? obj.hiragana ?? '').trim() || term).slice(0, 200);
  const hanViet = (String(obj.hanViet ?? obj.han_viet ?? '—').trim() || '—').slice(0, 120);
  const exampleJp = String(obj.exampleJp ?? obj.example ?? '').trim().slice(0, 600);
  const exampleReading = obj.exampleReading ? String(obj.exampleReading).trim().slice(0, 600) : null;
  const exampleVi = String(obj.exampleVi ?? obj.exampleTranslation ?? '').trim().slice(0, 600);
  const distinctionTip = String(obj.distinctionTip ?? obj.tip ?? '').trim().slice(0, 600);
  const blankSentence = obj.blankSentence ? String(obj.blankSentence).trim().slice(0, 600) : null;
  const blankAnswer = obj.blankAnswer ? String(obj.blankAnswer).trim().slice(0, 200) : null;
  const blankDistractors = Array.isArray(obj.blankDistractors)
    ? obj.blankDistractors.map((d) => String(d).trim()).filter(Boolean).slice(0, 6)
    : null;

  return {
    skill,
    topic,
    term,
    reading,
    hanViet,
    meaning,
    exampleJp,
    exampleReading,
    exampleVi,
    distinctionTip,
    blankSentence,
    blankAnswer,
    blankDistractors,
  };
}

function extractImportItems(
  body: unknown
):
  | {
      title: string;
      defaultSkill: 'kanji' | 'vocab' | 'grammar';
      items: NormalizedImportItem[];
      skippedInvalid: number;
    }
  | { error: string } {
  if (!body || typeof body !== 'object') {
    return { error: 'Dữ liệu JSON nhập liệu không hợp lệ.' };
  }

  const record = body as Record<string, unknown>;
  const defaultSkillRaw = typeof record.defaultSkill === 'string' ? record.defaultSkill : 'vocab';
  const defaultSkill = VALID_SKILLS.has(defaultSkillRaw)
    ? (defaultSkillRaw as 'kanji' | 'vocab' | 'grammar')
    : 'vocab';
  const defaultTopic =
    typeof record.defaultTopic === 'string' && record.defaultTopic.trim()
      ? record.defaultTopic.trim().slice(0, 160)
      : 'Kho nội dung Moderator';
  const title =
    typeof record.title === 'string' && record.title.trim()
      ? record.title.trim().slice(0, 160)
      : defaultTopic;

  const normalized: NormalizedImportItem[] = [];
  let skippedInvalid = 0;

  if (record.bySkill && typeof record.bySkill === 'object' && !Array.isArray(record.bySkill)) {
    const bySkill = record.bySkill as Record<string, Record<string, unknown[]>>;
    for (const [skillKey, topicsObj] of Object.entries(bySkill)) {
      if (!topicsObj || typeof topicsObj !== 'object') continue;
      const skill = mapSkill(skillKey, defaultSkill);
      for (const [topicName, entries] of Object.entries(topicsObj)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const item = normalizeEntry(entry, skill, topicName || defaultTopic);
          if (item) normalized.push(item);
          else skippedInvalid++;
        }
      }
    }
  } else {
    const rawList = Array.isArray(body)
      ? body
      : Array.isArray(record.items)
        ? record.items
        : null;
    if (!rawList) {
      return {
        error:
          'Cần cung cấp mảng items, mảng JSON trực tiếp hoặc cấu trúc bySkill cho từ vựng, ngữ pháp, Kanji.',
      };
    }
    for (const entry of rawList) {
      const item = normalizeEntry(entry, defaultSkill, defaultTopic);
      if (item) normalized.push(item);
      else skippedInvalid++;
    }
  }

  if (normalized.length === 0) {
    return { error: 'Không có mục từ vựng/ngữ pháp/Kanji hợp lệ nào để nhập.' };
  }
  if (normalized.length > MAX_IMPORT_ITEMS) {
    return { error: `Số lượng mục nhập vượt quá giới hạn ${MAX_IMPORT_ITEMS} mục/lần.` };
  }

  return { title, defaultSkill, items: normalized, skippedInvalid };
}

function toDto(row: ContentItemRow) {
  const createdAt =
    row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
  return {
    id: `content-${row.id}`,
    dbId: row.id,
    skill: row.skill,
    topic: row.topic,
    packId: `curated-${row.skill}`,
    term: row.term,
    reading: row.reading || row.term,
    hanViet: row.han_viet || '—',
    meaning: row.meaning,
    exampleJp: row.example_jp || '',
    exampleReading: row.example_reading ?? undefined,
    exampleVi: row.example_vi || '',
    distinctionTip: row.distinction_tip || '',
    blankSentence: row.blank_sentence ?? undefined,
    blankAnswer: row.blank_answer ?? undefined,
    blankDistractors: Array.isArray(row.blank_distractors)
      ? row.blank_distractors.map(String)
      : undefined,
    createdAt,
    source: 'import' as const,
  };
}

function parseBatchItems(raw: unknown): NormalizedImportItem[] {
  if (Array.isArray(raw)) {
    return raw as NormalizedImportItem[];
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as NormalizedImportItem[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toBatchSummaryDto(row: ContentBatchRow) {
  return {
    id: row.id,
    title: row.title,
    defaultSkill: row.default_skill,
    status: row.status,
    itemCount: Number(row.item_count) || 0,
    skippedInvalid: Number(row.skipped_invalid) || 0,
    submittedBy: row.submitted_by,
    submittedByEmail: row.submitted_by_email ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewNote: row.review_note ?? null,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    reviewedAt: toIso(row.reviewed_at),
    publishedAt: toIso(row.published_at),
  };
}

export function createContentRouter(
  getDb: () => DbQueryable | null,
  requireRole: (...roles: UserRole[]) => express.RequestHandler
): express.Router {
  const router = express.Router();

  // Published content readable by all authenticated roles (member | moderator | admin)
  router.get('/', async (_req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const result = await db.query<ContentItemRow>(
        `SELECT id, skill, topic, term, reading, han_viet, meaning, example_jp, example_reading, example_vi, distinction_tip, blank_sentence, blank_answer, blank_distractors, created_at
         FROM content_items
         ORDER BY created_at DESC
         LIMIT 5000`
      );

      res.status(200).json({
        items: result.rows.map(toDto),
      });
    } catch (err) {
      console.error('[Content GET /api/content Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tải danh sách nội dung học liệu.' });
    }
  });

  // Export published content JSON (moderator | admin only; member -> 403)
  router.get('/export', requireRole('moderator', 'admin'), async (_req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const result = await db.query<ContentItemRow>(
        `SELECT id, skill, topic, term, reading, han_viet, meaning, example_jp, example_reading, example_vi, distinction_tip, blank_sentence, blank_answer, blank_distractors, created_at
         FROM content_items
         ORDER BY created_at DESC
         LIMIT 5000`
      );

      const items = result.rows.map(toDto);
      res.status(200).json({
        exportedAt: new Date().toISOString(),
        count: items.length,
        items,
      });
    } catch (err) {
      console.error('[Content GET /api/content/export Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể xuất dữ liệu học liệu lúc này.' });
    }
  });

  // Shared draft batch submission handler (NO direct publish shortcut bypassing Admin approval)
  const handleSubmitDraftBatch: express.RequestHandler = async (req, res) => {
    try {
      const extracted = extractImportItems(req.body);
      if ('error' in extracted) {
        res.status(400).json({ error: extracted.error });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const batchId = crypto.randomUUID();
      const inserted = await db.query<ContentBatchRow>(
        `INSERT INTO content_batches (
           id, title, default_skill, status, item_count, skipped_invalid, items_json, submitted_by
         ) VALUES ($1, $2, $3, 'draft', $4, $5, $6::jsonb, $7)
         RETURNING id, title, default_skill, status, item_count, skipped_invalid, items_json, submitted_by, reviewed_by, review_note, created_at, reviewed_at, published_at`,
        [
          batchId,
          extracted.title,
          extracted.defaultSkill,
          extracted.items.length,
          extracted.skippedInvalid,
          JSON.stringify(extracted.items),
          req.user!.id,
        ]
      );

      const batch = inserted.rows[0];
      const skillBreakdown = extracted.items.reduce(
        (acc, item) => {
          acc[item.skill]++;
          return acc;
        },
        { kanji: 0, vocab: 0, grammar: 0 }
      );

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: null,
        action: 'content.batch.submit',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          batchId,
          role: req.user!.role,
          itemCount: extracted.items.length,
          skippedInvalid: extracted.skippedInvalid,
          skillBreakdown,
        },
      });

      res.status(201).json({
        ok: true,
        status: 'draft',
        batch: {
          ...toBatchSummaryDto(batch),
          submittedByEmail: req.user!.email,
        },
        skillBreakdown,
        importedCount: extracted.items.length,
        skippedInvalid: extracted.skippedInvalid,
        message: 'Đã lưu bản nháp JSON thành công và gửi chờ quản trị viên phê duyệt.',
      });
    } catch (err) {
      console.error('[Content POST /batches Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể lưu bản nháp JSON lúc này.' });
    }
  };

  router.post('/batches', requireRole('moderator', 'admin'), handleSubmitDraftBatch);
  router.post('/import', requireRole('moderator', 'admin'), handleSubmitDraftBatch);

  // List draft/approved/rejected batches (admin sees all; moderator sees own batches)
  router.get('/batches', requireRole('moderator', 'admin'), async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const validStatuses = new Set(['draft', 'approved', 'rejected']);
      const isAdmin = req.user!.role === 'admin';

      let result;
      if (isAdmin) {
        result = validStatuses.has(statusParam)
          ? await db.query<ContentBatchRow>(
              `SELECT b.id, b.title, b.default_skill, b.status, b.item_count, b.skipped_invalid, b.submitted_by, u.email AS submitted_by_email, b.reviewed_by, b.review_note, b.created_at, b.reviewed_at, b.published_at
               FROM content_batches b
               LEFT JOIN users u ON u.id = b.submitted_by
               WHERE b.status = $1
               ORDER BY b.created_at DESC`,
              [statusParam]
            )
          : await db.query<ContentBatchRow>(
              `SELECT b.id, b.title, b.default_skill, b.status, b.item_count, b.skipped_invalid, b.submitted_by, u.email AS submitted_by_email, b.reviewed_by, b.review_note, b.created_at, b.reviewed_at, b.published_at
               FROM content_batches b
               LEFT JOIN users u ON u.id = b.submitted_by
               ORDER BY b.created_at DESC`
            );
      } else {
        result = validStatuses.has(statusParam)
          ? await db.query<ContentBatchRow>(
              `SELECT b.id, b.title, b.default_skill, b.status, b.item_count, b.skipped_invalid, b.submitted_by, u.email AS submitted_by_email, b.reviewed_by, b.review_note, b.created_at, b.reviewed_at, b.published_at
               FROM content_batches b
               LEFT JOIN users u ON u.id = b.submitted_by
               WHERE b.submitted_by = $1 AND b.status = $2
               ORDER BY b.created_at DESC`,
              [req.user!.id, statusParam]
            )
          : await db.query<ContentBatchRow>(
              `SELECT b.id, b.title, b.default_skill, b.status, b.item_count, b.skipped_invalid, b.submitted_by, u.email AS submitted_by_email, b.reviewed_by, b.review_note, b.created_at, b.reviewed_at, b.published_at
               FROM content_batches b
               LEFT JOIN users u ON u.id = b.submitted_by
               WHERE b.submitted_by = $1
               ORDER BY b.created_at DESC`,
              [req.user!.id]
            );
      }

      res.status(200).json({
        batches: result.rows.map(toBatchSummaryDto),
      });
    } catch (err) {
      console.error('[Content GET /batches Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tải danh sách bản nháp nhập liệu.' });
    }
  });

  // Get batch detail with preview items
  router.get('/batches/:id', requireRole('moderator', 'admin'), async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const found = await db.query<ContentBatchRow>(
        `SELECT b.id, b.title, b.default_skill, b.status, b.item_count, b.skipped_invalid, b.items_json, b.submitted_by, u.email AS submitted_by_email, b.reviewed_by, b.review_note, b.created_at, b.reviewed_at, b.published_at
         FROM content_batches b
         LEFT JOIN users u ON u.id = b.submitted_by
         WHERE b.id = $1
         LIMIT 1`,
        [req.params.id]
      );

      if (found.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy bản nháp nhập liệu.' });
        return;
      }

      const batch = found.rows[0];
      if (req.user!.role !== 'admin' && batch.submitted_by !== req.user!.id) {
        res.status(403).json({ error: 'Bạn không có quyền xem bản nháp của người khác.' });
        return;
      }

      res.status(200).json({
        batch: {
          ...toBatchSummaryDto(batch),
          items: parseBatchItems(batch.items_json),
        },
      });
    } catch (err) {
      console.error('[Content GET /batches/:id Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể tải chi tiết bản nháp.' });
    }
  });

  // Admin approves draft batch -> upserts items into published content_items
  router.post('/batches/:id/approve', requireRole('admin'), async (req, res) => {
    try {
      const batchId = req.params.id;
      const body = (req.body ?? {}) as { note?: unknown };
      const reviewNote =
        typeof body.note === 'string' ? body.note.trim().slice(0, 400) || null : null;

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const found = await db.query<ContentBatchRow>(
        `SELECT id, title, default_skill, status, item_count, skipped_invalid, items_json, submitted_by, reviewed_by, review_note, created_at, reviewed_at, published_at
         FROM content_batches
         WHERE id = $1
         LIMIT 1`,
        [batchId]
      );
      if (found.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy bản nháp nhập liệu.' });
        return;
      }

      const batch = found.rows[0];
      if (batch.status !== 'draft') {
        res.status(409).json({ error: 'Bản nháp này đã được xử lý trước đó.' });
        return;
      }

      const items = parseBatchItems(batch.items_json);
      let publishedCount = 0;

      for (const item of items) {
        const resRow = await db.query<ContentItemRow>(
          `INSERT INTO content_items (
             id, skill, topic, term, reading, han_viet, meaning, example_jp, example_reading, example_vi, distinction_tip, blank_sentence, blank_answer, blank_distractors, created_by, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, NOW())
           ON CONFLICT (skill, term) DO UPDATE SET
             topic = EXCLUDED.topic,
             reading = EXCLUDED.reading,
             han_viet = EXCLUDED.han_viet,
             meaning = EXCLUDED.meaning,
             example_jp = EXCLUDED.example_jp,
             example_reading = EXCLUDED.example_reading,
             example_vi = EXCLUDED.example_vi,
             distinction_tip = EXCLUDED.distinction_tip,
             blank_sentence = EXCLUDED.blank_sentence,
             blank_answer = EXCLUDED.blank_answer,
             blank_distractors = EXCLUDED.blank_distractors,
             updated_at = NOW()
           RETURNING id, skill, topic, term, reading, han_viet, meaning, example_jp, example_reading, example_vi, distinction_tip, blank_sentence, blank_answer, blank_distractors, created_at`,
          [
            crypto.randomUUID(),
            item.skill,
            item.topic,
            item.term,
            item.reading,
            item.hanViet,
            item.meaning,
            item.exampleJp,
            item.exampleReading,
            item.exampleVi,
            item.distinctionTip,
            item.blankSentence,
            item.blankAnswer,
            item.blankDistractors ? JSON.stringify(item.blankDistractors) : null,
            batch.submitted_by,
          ]
        );
        if (resRow.rows[0]) {
          publishedCount++;
        }
      }

      const updated = await db.query<ContentBatchRow>(
        `UPDATE content_batches
         SET status = 'approved',
             reviewed_by = $1,
             review_note = $2,
             reviewed_at = NOW(),
             published_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, title, default_skill, status, item_count, skipped_invalid, submitted_by, reviewed_by, review_note, created_at, reviewed_at, published_at`,
        [req.user!.id, reviewNote, batchId]
      );

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: batch.submitted_by,
        action: 'content.batch.approve',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { batchId, publishedCount },
      });

      res.status(200).json({
        ok: true,
        publishedCount,
        batch: toBatchSummaryDto(updated.rows[0]),
      });
    } catch (err) {
      console.error('[Content POST /batches/:id/approve Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể duyệt bản nháp lúc này.' });
    }
  });

  // Admin rejects draft batch
  router.post('/batches/:id/reject', requireRole('admin'), async (req, res) => {
    try {
      const batchId = req.params.id;
      const body = (req.body ?? {}) as { note?: unknown };
      const reviewNote =
        typeof body.note === 'string' ? body.note.trim().slice(0, 400) || null : null;

      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const found = await db.query<ContentBatchRow>(
        `SELECT id, title, default_skill, status, item_count, skipped_invalid, submitted_by, reviewed_by, review_note, created_at, reviewed_at, published_at
         FROM content_batches
         WHERE id = $1
         LIMIT 1`,
        [batchId]
      );
      if (found.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy bản nháp nhập liệu.' });
        return;
      }

      const batch = found.rows[0];
      if (batch.status !== 'draft') {
        res.status(409).json({ error: 'Bản nháp này đã được xử lý trước đó.' });
        return;
      }

      const updated = await db.query<ContentBatchRow>(
        `UPDATE content_batches
         SET status = 'rejected',
             reviewed_by = $1,
             review_note = $2,
             reviewed_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, title, default_skill, status, item_count, skipped_invalid, submitted_by, reviewed_by, review_note, created_at, reviewed_at, published_at`,
        [req.user!.id, reviewNote, batchId]
      );

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: batch.submitted_by,
        action: 'content.batch.reject',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { batchId },
      });

      res.status(200).json({
        ok: true,
        batch: toBatchSummaryDto(updated.rows[0]),
      });
    } catch (err) {
      console.error('[Content POST /batches/:id/reject Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể từ chối bản nháp lúc này.' });
    }
  });

  router.delete('/:id', requireRole('moderator', 'admin'), async (req, res) => {
    try {
      const db = getDb();
      if (!db) {
        res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
        return;
      }

      const rawId = String(req.params.id ?? '').replace(/^content-/, '');
      const deleted = await db.query<{ id: string }>(
        'DELETE FROM content_items WHERE id = $1 RETURNING id',
        [rawId]
      );
      if (deleted.rows.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy mục học liệu.' });
        return;
      }

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: null,
        action: 'content.delete',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { contentId: rawId },
      });

      res.status(200).json({ ok: true, id: rawId });
    } catch (err) {
      console.error('[Content DELETE /api/content/:id Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể xóa mục học liệu lúc này.' });
    }
  });

  return router;
}
