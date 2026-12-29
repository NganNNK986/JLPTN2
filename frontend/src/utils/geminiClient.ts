import {
  ReadingPassage,
  SkillType,
  SourceExamFocus,
  SourceExamInputType,
  StarOrderQuestion,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from '../types/jlpt';
import { createInitialSrs } from './srs';
import { apiUrl } from './api';
import { notifyUnauthorized } from './authClient';
import {
  NormalizedSourceExamResult,
  normalizeSourceExamPayload,
} from './sourceExam';

export class ApiRequestError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

export interface GeneratePackRequest {
  skill: SkillType;
  topic: string;
  count: number;
  focusNote?: string;
  excludeTerms?: string[];
}

export interface GeneratePackResult {
  pack: StudyPackMeta;
  items: StudyItem[];
  starQuestions: StarOrderQuestion[];
  passages: ReadingPassage[];
}

export interface ByokStatus {
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
}

export async function getByokStatus(): Promise<ByokStatus> {
  const response = await fetch(apiUrl('/api/byok/status'), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Không thể kiểm tra trạng thái BYOK (${response.status}).`;
    if (response.status === 401) {
      notifyUnauthorized(message);
    }
    throw new ApiRequestError(
      message,
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined
    );
  }
  return {
    configured: Boolean(payload.configured),
    maskedKey: typeof payload.maskedKey === 'string' ? payload.maskedKey : null,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
  };
}

export async function saveByokKey(apiKey: string): Promise<ByokStatus> {
  const response = await fetch(apiUrl('/api/byok/key'), {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey }),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Không thể lưu khóa Gemini BYOK (${response.status}).`;
    if (response.status === 401) {
      notifyUnauthorized(message);
    }
    throw new ApiRequestError(
      message,
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined
    );
  }
  return {
    configured: Boolean(payload.configured),
    maskedKey: typeof payload.maskedKey === 'string' ? payload.maskedKey : null,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
  };
}

export async function deleteByokKey(): Promise<void> {
  const response = await fetch(apiUrl('/api/byok/key'), {
    method: 'DELETE',
    credentials: 'include',
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Không thể xóa khóa Gemini BYOK (${response.status}).`;
    if (response.status === 401) {
      notifyUnauthorized(message);
    }
    throw new ApiRequestError(
      message,
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined
    );
  }
}

export async function generateStudyPackFromGemini(
  req: GeneratePackRequest
): Promise<GeneratePackResult> {
  const response = await fetch(apiUrl('/api/gemini/generate'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'pack', ...req }),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Máy chủ trả về lỗi (${response.status}). Vui lòng thử lại.`;
    if (response.status === 401) {
      notifyUnauthorized(message);
    }
    throw new ApiRequestError(
      message,
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined
    );
  }

  const nowIso = new Date().toISOString();
  const packId = `gemini-${req.skill}-${Date.now()}`;
  const packTitle = String(payload.packTitle || `${req.topic}`);

  if (req.skill === 'reading') {
    const rawPassages = Array.isArray(payload.passages) ? payload.passages : [];
    const passages: ReadingPassage[] = rawPassages
      .filter((p: Record<string, unknown>) => p && p.passageJp && Array.isArray(p.options) && p.options.length >= 4)
      .map((p: Record<string, unknown>, idx: number) => ({
        id: `${packId}-r-${idx}`,
        topic: req.topic,
        packId,
        titleJp: String(p.titleJp || `短文読解 ${idx + 1}`),
        titleVi: String(p.titleVi || `Bài đọc hiểu ${idx + 1}`),
        passageJp: String(p.passageJp),
        passageVi: String(p.passageVi || ''),
        questionJp: String(p.questionJp || ''),
        questionVi: String(p.questionVi || ''),
        options: [
          String((p.options as unknown[])[0]),
          String((p.options as unknown[])[1]),
          String((p.options as unknown[])[2]),
          String((p.options as unknown[])[3]),
        ],
        correctIndex: Math.min(3, Math.max(0, Number(p.correctIndex ?? 0))) as 0 | 1 | 2 | 3,
        explanation: String(p.explanation || ''),
        keyVocab: Array.isArray(p.keyVocab)
          ? (p.keyVocab as Record<string, unknown>[]).map((kv) => ({
              term: String(kv.term || ''),
              reading: String(kv.reading || ''),
              meaning: String(kv.meaning || ''),
            }))
          : [],
        createdAt: nowIso,
        source: 'gemini',
      }));

    return {
      pack: {
        id: packId,
        name: packTitle,
        skill: 'reading',
        topic: req.topic,
        itemCount: passages.length,
        createdAt: nowIso,
        source: 'gemini',
      },
      items: [],
      starQuestions: [],
      passages,
    };
  }

  const studySkill = req.skill as StudySkillType;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: StudyItem[] = rawItems
    .filter((it: Record<string, unknown>) => it && it.term && it.meaning)
    .map((it: Record<string, unknown>, idx: number) => ({
      id: `${packId}-i-${idx}`,
      skill: studySkill,
      topic: req.topic,
      packId,
      term: String(it.term).trim(),
      reading: String(it.reading || it.term).trim(),
      hanViet: String(it.hanViet || '—').trim(),
      meaning: String(it.meaning).trim(),
      exampleJp: String(it.exampleJp || '').trim(),
      exampleReading: it.exampleReading ? String(it.exampleReading).trim() : undefined,
      exampleVi: String(it.exampleVi || '').trim(),
      distinctionTip: String(it.distinctionTip || '').trim(),
      blankSentence: it.blankSentence ? String(it.blankSentence).trim() : undefined,
      blankAnswer: it.blankAnswer ? String(it.blankAnswer).trim() : undefined,
      blankDistractors: Array.isArray(it.blankDistractors)
        ? (it.blankDistractors as unknown[]).map((d) => String(d).trim()).filter(Boolean)
        : undefined,
      createdAt: nowIso,
      source: 'gemini',
      srs: createInitialSrs(),
    }));

  const rawStars = Array.isArray(payload.starQuestions) ? payload.starQuestions : [];
  const starQuestions: StarOrderQuestion[] = rawStars
    .filter(
      (sq: Record<string, unknown>) =>
        sq && Array.isArray(sq.correctSegments) && sq.correctSegments.length === 4
    )
    .map((sq: Record<string, unknown>, idx: number) => {
      const segs = sq.correctSegments as unknown[];
      return {
        id: `${packId}-s-${idx}`,
        topic: req.topic,
        packId,
        promptBefore: String(sq.promptBefore || ''),
        promptAfter: String(sq.promptAfter || '。'),
        correctSegments: [
          String(segs[0]),
          String(segs[1]),
          String(segs[2]),
          String(segs[3]),
        ],
        starIndex: Math.min(3, Math.max(0, Number(sq.starIndex ?? 2))) as 0 | 1 | 2 | 3,
        fullSentenceJp: String(sq.fullSentenceJp || ''),
        translationVi: String(sq.translationVi || ''),
        explanation: String(sq.explanation || ''),
        grammarPoint: String(sq.grammarPoint || req.topic),
        source: 'gemini',
      };
    });

  return {
    pack: {
      id: packId,
      name: packTitle,
      skill: studySkill,
      topic: req.topic,
      itemCount: items.length,
      createdAt: nowIso,
      source: 'gemini',
    },
    items,
    starQuestions,
    passages: [],
  };
}

export interface GenerateSourceExamRequest {
  sourceType: SourceExamInputType;
  focus: SourceExamFocus;
  sourceLabel?: string;
  query?: string;
  rawText?: string;
  sourceUrl?: string;
  fileDataBase64?: string;
  fileMimeType?: string;
  fileName?: string;
  focusNote?: string;
}

export async function generateExamFromSource(
  req: GenerateSourceExamRequest
): Promise<NormalizedSourceExamResult> {
  const response = await fetch(apiUrl('/api/gemini/generate'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'source_exam', ...req }),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Máy chủ trả về lỗi (${response.status}). Vui lòng thử lại.`;
    if (response.status === 401) {
      notifyUnauthorized(message);
    }
    throw new ApiRequestError(
      message,
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined
    );
  }

  return normalizeSourceExamPayload(payload, {
    sourceType: req.sourceType,
    sourceLabel:
      req.sourceLabel?.trim() ||
      req.fileName?.trim() ||
      req.query?.trim() ||
      req.sourceUrl?.trim() ||
      'Bài báo & Đề thi cũ JLPT N2',
    focus: req.focus,
  });
}

