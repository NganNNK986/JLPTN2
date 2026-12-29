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
): { items: NormalizedImportItem[]; skippedInvalid: number } | { error: string } {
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

  return { items: normalized, skippedInvalid };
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

export function createContentRouter(
  getDb: () => DbQueryable | null,
  requireRole: (...roles: UserRole[]) => express.RequestHandler
): express.Router {
  const router = express.Router();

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

  router.post('/import', requireRole('moderator', 'admin'), async (req, res) => {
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

      const upserted: ContentItemRow[] = [];
      for (const item of extracted.items) {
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
            req.user!.id,
          ]
        );
        if (resRow.rows[0]) {
          upserted.push(resRow.rows[0]);
        }
      }

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: null,
        action: 'content.import',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          role: req.user!.role,
          importedCount: upserted.length,
          skippedInvalid: extracted.skippedInvalid,
        },
      });

      res.status(201).json({
        ok: true,
        importedCount: upserted.length,
        skippedInvalid: extracted.skippedInvalid,
        items: upserted.map(toDto),
      });
    } catch (err) {
      console.error('[Content POST /api/content/import Error]', sanitizeErrorMessage(err));
      res.status(503).json({ error: 'Không thể lưu dữ liệu JSON nhập liệu lúc này.' });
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
