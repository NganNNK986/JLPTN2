import {
  AppState,
  MemoryStatus,
  ReadingPassage,
  SKILL_LABELS,
  StarOrderQuestion,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from '../types/jlpt';
import { createInitialSrs } from './srs';
import {
  getCanonicalVocabTopicOrder,
  resolveVocabTopicAndPack,
} from './vocabTopicOrganizer';
import {
  getCanonicalGrammarTopicOrder,
  resolveGrammarTopicAndPack,
} from './grammarTopicOrganizer';
import { resolveKanjiTopicAndPack } from './packOrganizer';

export const BUILT_IN_DECK_URL = '/assets/aistudio/jlpt-n2-deck-sorted_c35ade56.json';
export const BUILT_IN_BACKUP_URL = '/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json';

export interface ImportSummary {
  addedItems: StudyItem[];
  addedReading: ReadingPassage[];
  addedStarQuestions: StarOrderQuestion[];
  addedPacks: StudyPackMeta[];
  skippedDuplicates: number;
  invalidRows: number;
  totalParsed: number;
}

function normalizeKey(str: string): string {
  return str.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildDedupeKey(skill: StudySkillType, term: string): string {
  return `${skill}::${normalizeKey(term)}`;
}

/**
 * Natural topic ordering:
 * 1. Kanji weekly lessons ("Tuần X - Ngày Y") chronologically
 * 2. Canonical Vocab topics (Chủ đề 01–12, then Mimi Kara Unit 01–13 & Tổng hợp 1–2)
 * 3. Numbered Grammar lessons ("1課", "2課", ...)
 * 4. Remaining topics alphabetically in Vietnamese locale with numeric sorting
 */
export function compareTopicNames(a: string, b: string): number {
  const weekRegex = /^Tuần\s+(\d+)\s*[-–—]\s*Ngày\s+(\d+)/i;
  const ma = a.match(weekRegex);
  const mb = b.match(weekRegex);
  if (ma && mb) {
    const weekDiff = Number(ma[1]) - Number(mb[1]);
    if (weekDiff !== 0) return weekDiff;
    return Number(ma[2]) - Number(mb[2]);
  }
  if (ma) return -1;
  if (mb) return 1;

  const va = getCanonicalVocabTopicOrder(a);
  const vb = getCanonicalVocabTopicOrder(b);
  if (va !== null && vb !== null) return va - vb;
  if (va !== null) return -1;
  if (vb !== null) return 1;

  const ga = getCanonicalGrammarTopicOrder(a);
  const gb = getCanonicalGrammarTopicOrder(b);
  if (ga !== null && gb !== null) return ga - gb;
  if (ga !== null) return -1;
  if (gb !== null) return 1;

  const lessonRegex = /^(\d+)課/;
  const la = a.match(lessonRegex);
  const lb = b.match(lessonRegex);
  if (la && lb) {
    const diff = Number(la[1]) - Number(lb[1]);
    if (diff !== 0) return diff;
  }
  if (la) return -1;
  if (lb) return 1;

  return a.localeCompare(b, 'vi', { numeric: true });
}

/**
 * RFC-4180 compliant CSV parser handling UTF-8 BOM, quoted commas,
 * embedded newlines, and escaped double quotes ("").
 * Engineered to handle 6,000+ rows rapidly without stack overflow.
 */
export function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim() !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function mapSkillValue(raw: string | undefined, fallback: StudySkillType): StudySkillType {
  const v = (raw ?? '').trim().toLowerCase();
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

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[_\-\s]+/g, '')
  );
  for (const candidate of candidates) {
    const normCand = candidate.toLowerCase().replace(/[_\-\s]+/g, '');
    const exact = normalized.indexOf(normCand);
    if (exact !== -1) return exact;
  }
  for (const candidate of candidates) {
    const normCand = candidate.toLowerCase().replace(/[_\-\s]+/g, '');
    const partial = normalized.findIndex((h) => h.includes(normCand));
    if (partial !== -1) return partial;
  }
  return -1;
}

export function importFromCsvText(
  csvText: string,
  existingItems: StudyItem[],
  options: {
    defaultSkill?: StudySkillType;
    defaultTopic?: string;
    packId?: string;
  } = {}
): ImportSummary {
  const defaultSkill = options.defaultSkill ?? 'vocab';
  const defaultTopic = options.defaultTopic ?? 'Bộ thẻ nhập CSV';
  const packId = options.packId ?? `import-csv-${Date.now()}`;

  const rows = parseCsvRows(csvText);
  if (rows.length === 0) {
    return {
      addedItems: [],
      addedReading: [],
      addedStarQuestions: [],
      addedPacks: [],
      skippedDuplicates: 0,
      invalidRows: 0,
      totalParsed: 0,
    };
  }

  const headerRow = rows[0];
  let idxTerm = findColumnIndex(headerRow, ['term', 'word', 'kanji', 'expression', 'japanese', 'từgốc', 'tugoc', 'mục', 'front']);
  let idxReading = findColumnIndex(headerRow, ['reading', 'hiragana', 'kana', 'furigana', 'cáchđọc', 'cachdoc', 'phienam']);
  let idxHanViet = findColumnIndex(headerRow, ['hanviet', 'sino', 'âmhánviệt', 'amhanviet', 'hv']);
  let idxMeaning = findColumnIndex(headerRow, ['meaning', 'vietnamese', 'definition', 'nghĩa', 'nghia', 'back', 'translation']);
  const idxSkill = findColumnIndex(headerRow, ['skill', 'type', 'category', 'kỹnăng', 'kynang']);
  const idxTopic = findColumnIndex(headerRow, ['topic', 'deck', 'tag', 'chủđề', 'chude']);
  const idxExampleJp = findColumnIndex(headerRow, ['examplejp', 'example', 'sentence', 'câuvídụ', 'cauvidu']);
  const idxExampleVi = findColumnIndex(headerRow, ['examplevi', 'exampletranslation', 'dịchvídụ', 'dichvidu']);
  const idxTip = findColumnIndex(headerRow, ['distinctiontip', 'tip', 'note', 'mẹophânbiệt', 'meophanbiet', 'ghichú']);

  // If no recognizable headers exist, assume positional columns: term, reading, hanViet, meaning, exampleJp, exampleVi, distinctionTip
  const hasHeader = idxTerm !== -1 || idxMeaning !== -1;
  const startRow = hasHeader ? 1 : 0;
  if (!hasHeader) {
    idxTerm = 0;
    idxReading = 1;
    idxHanViet = 2;
    idxMeaning = 3;
  }

  const existingKeys = new Set(existingItems.map((it) => buildDedupeKey(it.skill, it.term)));
  const addedItems: StudyItem[] = [];
  let skippedDuplicates = 0;
  let invalidRows = 0;
  const nowIso = new Date().toISOString();

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    const term = (row[idxTerm] ?? '').trim();
    const meaning = (row[idxMeaning] ?? '').trim();

    if (!term || !meaning) {
      invalidRows++;
      continue;
    }

    const skill = idxSkill !== -1 ? mapSkillValue(row[idxSkill], defaultSkill) : defaultSkill;
    const dedupeKey = buildDedupeKey(skill, term);
    if (existingKeys.has(dedupeKey)) {
      skippedDuplicates++;
      continue;
    }
    existingKeys.add(dedupeKey);

    const reading = idxReading !== -1 ? (row[idxReading] ?? '').trim() : '';
    const hanViet = idxHanViet !== -1 ? (row[idxHanViet] ?? '').trim() : '';
    const rawTopic = idxTopic !== -1 && (row[idxTopic] ?? '').trim() ? row[idxTopic].trim() : defaultTopic;
    const topicResolved =
      skill === 'kanji'
        ? resolveKanjiTopicAndPack(rawTopic)
        : skill === 'vocab'
          ? resolveVocabTopicAndPack(rawTopic)
          : skill === 'grammar'
            ? resolveGrammarTopicAndPack(rawTopic)
            : null;
    const topic = topicResolved?.matched ? topicResolved.topic : rawTopic;
    const resolvedPackId = topicResolved?.matched ? topicResolved.packId : packId;
    const exampleJp =
      idxExampleJp !== -1 ? (row[idxExampleJp] ?? '').trim() : !hasHeader && row[4] ? row[4].trim() : '';
    const exampleVi =
      idxExampleVi !== -1 ? (row[idxExampleVi] ?? '').trim() : !hasHeader && row[5] ? row[5].trim() : '';
    const distinctionTip =
      idxTip !== -1 ? (row[idxTip] ?? '').trim() : !hasHeader && row[6] ? row[6].trim() : '';

    addedItems.push({
      id: `imp-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      skill,
      topic,
      packId: resolvedPackId,
      term,
      reading: reading || term,
      hanViet: hanViet || '—',
      meaning,
      exampleJp: exampleJp || `${term}を使った表現を確認しましょう。`,
      exampleVi: exampleVi || `Hãy xem cách dùng của "${term}" (${meaning}).`,
      distinctionTip: distinctionTip || 'Ôn lại trong ngữ cảnh câu để tránh nhầm sắc thái N2.',
      createdAt: nowIso,
      source: 'import',
      srs: createInitialSrs(),
    });
  }

  return {
    addedItems,
    addedReading: [],
    addedStarQuestions: [],
    addedPacks: [],
    skippedDuplicates,
    invalidRows,
    totalParsed: Math.max(0, rows.length - startRow),
  };
}

function mapMemoryStatus(raw: unknown): MemoryStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'mastered' || s === 'hard' || s === 'forgot' || s === 'new') {
    return s;
  }
  return 'new';
}

function resolveWeeklyPackMeta(
  skill: StudySkillType,
  topic: string,
  packPrefix: string,
  fallbackPackId: string,
  fallbackTopic: string
): { packId: string; packName: string; packTopic: string } {
  if (skill === 'kanji') {
    const resolved = resolveKanjiTopicAndPack(topic);
    if (resolved.matched) {
      return {
        packId: resolved.packId,
        packName: resolved.packName,
        packTopic: resolved.packTopic,
      };
    }
  }
  const weekMatch = topic.match(/^Tuần\s+(\d+)/i);
  if (weekMatch) {
    const weekNum = Number(weekMatch[1]);
    return {
      packId: `${packPrefix}-${skill}-tuan-${weekNum}`,
      packName: `${SKILL_LABELS[skill]} N2 — Tuần ${weekNum} (Ngày 1–6)`,
      packTopic: `Tuần ${weekNum}`,
    };
  }
  return {
    packId: fallbackPackId,
    packName: fallbackTopic,
    packTopic: topic || fallbackTopic,
  };
}

export function parseBySkillDeckPayload(
  payload: Record<string, unknown>,
  existingItems: StudyItem[],
  options: {
    defaultSkill?: StudySkillType;
    defaultTopic?: string;
    packId?: string;
    packPrefix?: string;
    source?: 'starter' | 'import';
    resetSrs?: boolean;
  } = {}
): ImportSummary {
  const defaultSkill = options.defaultSkill ?? 'kanji';
  const defaultTopic = options.defaultTopic ?? 'Kho từ N2';
  const packPrefix = options.packPrefix ?? `deck-${Date.now()}`;
  const fallbackPackId = options.packId ?? `${packPrefix}-misc`;
  const source = options.source ?? 'import';

  const bySkill = payload.bySkill as Record<string, Record<string, unknown[]>> | undefined;
  if (!bySkill || typeof bySkill !== 'object') {
    return {
      addedItems: [],
      addedReading: [],
      addedStarQuestions: [],
      addedPacks: [],
      skippedDuplicates: 0,
      invalidRows: 0,
      totalParsed: 0,
    };
  }

  const existingKeys = new Set(existingItems.map((it) => buildDedupeKey(it.skill, it.term)));
  const addedItems: StudyItem[] = [];
  const packCounters = new Map<
    string,
    { id: string; name: string; skill: StudySkillType; topic: string; count: number }
  >();
  let skippedDuplicates = 0;
  let invalidRows = 0;
  let totalParsed = 0;
  const nowIso = new Date().toISOString();

  for (const [skillKey, topicsObj] of Object.entries(bySkill)) {
    if (!topicsObj || typeof topicsObj !== 'object') continue;
    const skill = mapSkillValue(skillKey, defaultSkill);

    const sortedTopicNames = Object.keys(topicsObj).sort(compareTopicNames);
    for (const topicName of sortedTopicNames) {
      const entries = topicsObj[topicName];
      if (!Array.isArray(entries)) continue;

      const resolvedPack = resolveWeeklyPackMeta(
        skill,
        topicName,
        packPrefix,
        fallbackPackId,
        defaultTopic
      );

      for (let idx = 0; idx < entries.length; idx++) {
        totalParsed++;
        const raw = entries[idx];
        if (!raw || typeof raw !== 'object') {
          invalidRows++;
          continue;
        }
        const obj = raw as Record<string, unknown>;
        const term = String(obj.term ?? obj.word ?? obj.kanji ?? '').trim();
        const meaning = String(obj.meaning ?? obj.vietnamese ?? '').trim();

        if (!term || !meaning) {
          invalidRows++;
          continue;
        }

        const key = buildDedupeKey(skill, term);
        if (existingKeys.has(key)) {
          skippedDuplicates++;
          continue;
        }
        existingKeys.add(key);

        const reading = String(obj.reading ?? obj.hiragana ?? '').trim() || term;
        const hanViet = String(obj.hanViet ?? obj.han_viet ?? '').trim() || '—';
        const exampleJp = String(obj.exampleJp ?? obj.example ?? '').trim();
        const exampleVi = String(obj.exampleVi ?? obj.exampleTranslation ?? '').trim();
        const distinctionTip = String(obj.distinctionTip ?? obj.tip ?? '').trim();
        const srs = createInitialSrs();
        if (!options.resetSrs) {
          const status = mapMemoryStatus(obj.status);
          if (status !== 'new') {
            srs.status = status;
          }
        }

        addedItems.push({
          id: `${packPrefix}-${skill}-${addedItems.length + 1}`,
          skill,
          topic: topicName.trim() || defaultTopic,
          packId: resolvedPack.packId,
          term,
          reading,
          hanViet,
          meaning,
          exampleJp,
          exampleReading: obj.exampleReading ? String(obj.exampleReading).trim() : undefined,
          exampleVi,
          distinctionTip,
          blankSentence: obj.blankSentence ? String(obj.blankSentence).trim() : undefined,
          blankAnswer: obj.blankAnswer ? String(obj.blankAnswer).trim() : undefined,
          blankDistractors: Array.isArray(obj.blankDistractors)
            ? obj.blankDistractors.map(String)
            : undefined,
          createdAt: nowIso,
          source,
          srs,
        });

        const existingPack = packCounters.get(resolvedPack.packId);
        if (existingPack) {
          existingPack.count++;
        } else {
          packCounters.set(resolvedPack.packId, {
            id: resolvedPack.packId,
            name: resolvedPack.packName,
            skill,
            topic: resolvedPack.packTopic,
            count: 1,
          });
        }
      }
    }
  }

  const addedPacks: StudyPackMeta[] = Array.from(packCounters.values()).map((p) => ({
    id: p.id,
    name: p.name,
    skill: p.skill,
    topic: p.topic,
    itemCount: p.count,
    createdAt: nowIso,
    source,
  }));

  return {
    addedItems,
    addedReading: [],
    addedStarQuestions: [],
    addedPacks,
    skippedDuplicates,
    invalidRows,
    totalParsed,
  };
}

export function importFromJsonText(
  jsonText: string,
  existingItems: StudyItem[],
  existingReadings: ReadingPassage[] = [],
  existingStars: StarOrderQuestion[] = [],
  options: {
    defaultSkill?: StudySkillType;
    defaultTopic?: string;
    packId?: string;
    resetSrs?: boolean;
  } = {}
): ImportSummary {
  const defaultSkill = options.defaultSkill ?? 'vocab';
  const defaultTopic = options.defaultTopic ?? 'Bộ thẻ nhập JSON';
  const packId = options.packId ?? `import-json-${Date.now()}`;
  const resetSrs = options.resetSrs === true;

  const parsed = JSON.parse(jsonText);

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.bySkill && typeof parsed.bySkill === 'object') {
    return parseBySkillDeckPayload(parsed as Record<string, unknown>, existingItems, {
      defaultSkill,
      defaultTopic,
      packId,
      packPrefix: `imp-${Date.now()}`,
      source: 'import',
      resetSrs,
    });
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : [];
  const rawReadings: unknown[] = Array.isArray(parsed?.readingPassages)
    ? parsed.readingPassages
    : [];
  const rawStars: unknown[] = Array.isArray(parsed?.starQuestions)
    ? parsed.starQuestions
    : [];

  const existingKeys = new Set(existingItems.map((it) => buildDedupeKey(it.skill, it.term)));
  const addedItems: StudyItem[] = [];
  let skippedDuplicates = 0;
  let invalidRows = 0;
  const nowIso = new Date().toISOString();

  rawItems.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      invalidRows++;
      return;
    }
    const obj = raw as Record<string, unknown>;
    const term = String(obj.term ?? obj.word ?? obj.kanji ?? '').trim();
    const meaning = String(obj.meaning ?? obj.vietnamese ?? '').trim();

    if (!term || !meaning) {
      invalidRows++;
      return;
    }

    const skill = mapSkillValue(String(obj.skill ?? obj.category ?? ''), defaultSkill);
    const key = buildDedupeKey(skill, term);
    if (existingKeys.has(key)) {
      skippedDuplicates++;
      return;
    }
    existingKeys.add(key);

    const existingSrs =
      !resetSrs && obj.srs && typeof obj.srs === 'object'
        ? (obj.srs as StudyItem['srs'])
        : createInitialSrs();

    const rawTopic = String(obj.topic ?? defaultTopic).trim() || defaultTopic;
    const topicResolved =
      skill === 'kanji'
        ? resolveKanjiTopicAndPack(rawTopic)
        : skill === 'vocab'
          ? resolveVocabTopicAndPack(rawTopic)
          : skill === 'grammar'
            ? resolveGrammarTopicAndPack(rawTopic)
            : null;
    const resolvedTopic = topicResolved?.matched ? topicResolved.topic : rawTopic;
    const resolvedPackId = topicResolved?.matched
      ? topicResolved.packId
      : typeof obj.packId === 'string' && obj.packId.trim()
        ? obj.packId
        : packId;

    addedItems.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `imp-json-${Date.now()}-${idx}`,
      skill,
      topic: resolvedTopic,
      packId: resolvedPackId,
      term,
      reading: String(obj.reading ?? obj.hiragana ?? term).trim() || term,
      hanViet: String(obj.hanViet ?? obj.han_viet ?? '—').trim() || '—',
      meaning,
      exampleJp: String(obj.exampleJp ?? obj.example ?? '').trim(),
      exampleReading: obj.exampleReading ? String(obj.exampleReading).trim() : undefined,
      exampleVi: String(obj.exampleVi ?? obj.exampleTranslation ?? '').trim(),
      distinctionTip: String(obj.distinctionTip ?? obj.tip ?? '').trim(),
      blankSentence: obj.blankSentence ? String(obj.blankSentence).trim() : undefined,
      blankAnswer: obj.blankAnswer ? String(obj.blankAnswer).trim() : undefined,
      blankDistractors: Array.isArray(obj.blankDistractors)
        ? obj.blankDistractors.map(String)
        : undefined,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : nowIso,
      source: 'import',
      srs: existingSrs,
    });
  });

  const existingReadingTitles = new Set(existingReadings.map((r) => normalizeKey(r.titleJp)));
  const addedReading: ReadingPassage[] = [];
  rawReadings.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const titleJp = String(r.titleJp ?? '').trim();
    const passageJp = String(r.passageJp ?? '').trim();
    if (!titleJp || !passageJp || existingReadingTitles.has(normalizeKey(titleJp))) return;
    if (!Array.isArray(r.options) || r.options.length < 4) return;
    existingReadingTitles.add(normalizeKey(titleJp));

    addedReading.push({
      id: typeof r.id === 'string' ? r.id : `imp-read-${Date.now()}-${idx}`,
      topic: String(r.topic ?? 'Đọc hiểu nhập JSON'),
      packId,
      titleJp,
      titleVi: String(r.titleVi ?? titleJp),
      passageJp,
      passageVi: String(r.passageVi ?? ''),
      questionJp: String(r.questionJp ?? ''),
      questionVi: String(r.questionVi ?? ''),
      options: [
        String(r.options[0]),
        String(r.options[1]),
        String(r.options[2]),
        String(r.options[3]),
      ],
      correctIndex: Math.min(3, Math.max(0, Number(r.correctIndex ?? 0))) as 0 | 1 | 2 | 3,
      explanation: String(r.explanation ?? ''),
      keyVocab: Array.isArray(r.keyVocab)
        ? r.keyVocab.map((kv: Record<string, unknown>) => ({
            term: String(kv.term ?? ''),
            reading: String(kv.reading ?? ''),
            meaning: String(kv.meaning ?? ''),
          }))
        : [],
      createdAt: nowIso,
      source: 'import',
    });
  });

  const existingStarSentences = new Set(existingStars.map((s) => normalizeKey(s.fullSentenceJp)));
  const addedStarQuestions: StarOrderQuestion[] = [];
  rawStars.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const s = raw as Record<string, unknown>;
    const fullSentenceJp = String(s.fullSentenceJp ?? '').trim();
    if (
      !fullSentenceJp ||
      !Array.isArray(s.correctSegments) ||
      s.correctSegments.length !== 4 ||
      existingStarSentences.has(normalizeKey(fullSentenceJp))
    ) {
      return;
    }
    existingStarSentences.add(normalizeKey(fullSentenceJp));
    addedStarQuestions.push({
      id: typeof s.id === 'string' ? s.id : `imp-star-${Date.now()}-${idx}`,
      topic: String(s.topic ?? 'Sắp xếp câu ★'),
      packId,
      promptBefore: String(s.promptBefore ?? ''),
      promptAfter: String(s.promptAfter ?? ''),
      correctSegments: [
        String(s.correctSegments[0]),
        String(s.correctSegments[1]),
        String(s.correctSegments[2]),
        String(s.correctSegments[3]),
      ],
      starIndex: Math.min(3, Math.max(0, Number(s.starIndex ?? 2))) as 0 | 1 | 2 | 3,
      fullSentenceJp,
      translationVi: String(s.translationVi ?? ''),
      explanation: String(s.explanation ?? ''),
      grammarPoint: String(s.grammarPoint ?? ''),
      source: 'import',
    });
  });

  return {
    addedItems,
    addedReading,
    addedStarQuestions,
    addedPacks: [],
    skippedDuplicates,
    invalidRows,
    totalParsed: rawItems.length,
  };
}

function escapeCsvCell(value: string): string {
  const safe = value ?? '';
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportItemsToCsv(items: StudyItem[]): string {
  const header = [
    'skill',
    'topic',
    'term',
    'reading',
    'hanViet',
    'meaning',
    'exampleJp',
    'exampleVi',
    'distinctionTip',
    'status',
  ];
  const lines = [header.join(',')];
  for (const item of items) {
    lines.push(
      [
        item.skill,
        item.topic,
        item.term,
        item.reading,
        item.hanViet,
        item.meaning,
        item.exampleJp,
        item.exampleVi,
        item.distinctionTip,
        item.srs.status,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  // UTF-8 BOM so Excel opens Japanese & Vietnamese characters cleanly
  return '\uFEFF' + lines.join('\n');
}

export function exportStateToJson(state: AppState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: state.version,
      examDate: state.examDate,
      items: state.items,
      starQuestions: state.starQuestions,
      readingPassages: state.readingPassages,
      packs: state.packs,
      dailyLogs: state.dailyLogs,
    },
    null,
    2
  );
}

export function getCsvTemplateContent(): string {
  const rows = [
    ['skill', 'topic', 'term', 'reading', 'hanViet', 'meaning', 'exampleJp', 'exampleVi', 'distinctionTip'],
    [
      'vocab',
      'Phó từ N2',
      'あいにく',
      'あいにく',
      '—',
      'Đáng tiếc là, không may là',
      'あいにく、担当者はただいま席を外しております。',
      'Rất tiếc, người phụ trách hiện tại đang rời khỏi chỗ ngồi.',
      'Dùng khi từ chối lịch sự vì hoàn cảnh không như mong đợi; trang trọng hơn 残念ながら trong tình huống trực tiếp.',
    ],
    [
      'kanji',
      'Từ ghép Hán tự',
      '把握',
      'はあく',
      'BẢ ÁC',
      'Nắm bắt, hiểu rõ tình hình',
      '現状を正確に把握することが重要だ。',
      'Việc nắm bắt chính xác tình hình hiện tại là rất quan trọng.',
      'Khác với 理解 (hiểu kiến thức), 把握 nhấn mạnh nắm trọn toàn bộ dữ kiện/tình huống.',
    ],
    [
      'grammar',
      'Nguyên nhân・Kết quả',
      '〜あまり',
      '〜あまり',
      'DƯ',
      'Vì quá... đến mức...',
      '緊張のあまり、用意した原稿を忘れてしまった。',
      'Vì quá căng thẳng nên tôi đã quên mất bài phát biểu chuẩn bị sẵn.',
      'Đi với cảm xúc/trạng thái mạnh (Nのあまり / Vるあまり), vế sau thường là kết quả ngoài ý muốn.',
    ],
  ];
  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
}
