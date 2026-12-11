import { ReadingPassage, StudyItem, StudyPackMeta } from '../types/jlpt';
import { reorganizeVocabState } from './vocabTopicOrganizer';
import { reorganizeGrammarState } from './grammarTopicOrganizer';

export interface KanjiTopicResolution {
  matched: boolean;
  topic: string;
  packId: string;
  packName: string;
  packTopic: string;
  order: number;
  packOrder: number;
}

export interface KanjiReorganizeResult {
  items: StudyItem[];
  packs: StudyPackMeta[];
  changed: boolean;
  stats: {
    beforePacks: number;
    afterPacks: number;
    updatedItems: number;
    kanjiCount: number;
  };
}

export interface AllPacksReorganizeResult {
  items: StudyItem[];
  packs: StudyPackMeta[];
  changed: boolean;
}

interface KanjiPackBlueprint {
  id: string;
  name: string;
  topic: string;
  order: number;
}

export const KANJI_PACKS = {
  phan1: {
    id: 'kanji-phan-1-tuan-1-2',
    name: 'Kanji N2 · Phần 1: Tuần 1–2 (Đời sống & Giao thông)',
    topic: 'Tuần 1 – Tuần 2 (12 ngày · Bảng hiệu, Tàu xe, Sinh hoạt)',
    order: 1,
  },
  phan2: {
    id: 'kanji-phan-2-tuan-3-4',
    name: 'Kanji N2 · Phần 2: Tuần 3–4 (Thương mại & Quan hệ)',
    topic: 'Tuần 3 – Tuần 4 (12 ngày · Kinh tế, Giao tiếp, Gia đình)',
    order: 2,
  },
  phan3: {
    id: 'kanji-phan-3-tuan-5-6',
    name: 'Kanji N2 · Phần 3: Tuần 5–6 (Sinh hoạt, Du lịch & Văn hóa)',
    topic: 'Tuần 5 – Tuần 6 (12 ngày · Đời sống, Địa danh, Văn hóa)',
    order: 3,
  },
  phan4: {
    id: 'kanji-phan-4-tuan-7-8',
    name: 'Kanji N2 · Phần 4: Tuần 7–8 (Công việc, Xã hội & Pháp luật)',
    topic: 'Tuần 7 – Tuần 8 (12 ngày · Sự nghiệp, Xã hội, Thời sự)',
    order: 4,
  },
  core: {
    id: 'starter-kanji-core',
    name: 'Kanji N2 · Phần 5: Từ ghép Hán tự cốt lõi N2',
    topic: 'Từ ghép Hán tự cốt lõi N2 (kèm ví dụ & mẹo phân biệt)',
    order: 5,
  },
} satisfies Record<string, KanjiPackBlueprint>;

const CANONICAL_KANJI_PACK_IDS = new Set<string>(
  Object.values(KANJI_PACKS).map((p) => p.id)
);

const STARTER_READING_PACK_META = {
  id: 'starter-reading-core',
  name: 'Đọc hiểu N2 · Đoạn văn ngắn (Thông báo & Nghị luận)',
  topic: 'Đọc hiểu ngắn Mondai 10 (Thông báo, Mail & Nghị luận)',
};

function cleanWhitespace(raw: string): string {
  return raw.replace(/\uFEFF/g, '').replace(/\s+/g, ' ').trim();
}

function getKanjiPackForWeek(weekNum: number): KanjiPackBlueprint | null {
  if (weekNum >= 1 && weekNum <= 2) return KANJI_PACKS.phan1;
  if (weekNum >= 3 && weekNum <= 4) return KANJI_PACKS.phan2;
  if (weekNum >= 5 && weekNum <= 6) return KANJI_PACKS.phan3;
  if (weekNum >= 7 && weekNum <= 8) return KANJI_PACKS.phan4;
  return null;
}

/**
 * Resolves any Kanji topic ("Tuần X - Ngày Y" or core N2 kanji compounds) into
 * its canonical topic label, chronological sort order, and canonical study pack.
 * Unrecognized custom user/AI Kanji topics return `matched: false`.
 */
export function resolveKanjiTopicAndPack(rawTopic: string): KanjiTopicResolution {
  const cleaned = cleanWhitespace(rawTopic);
  if (!cleaned) {
    return {
      matched: false,
      topic: rawTopic,
      packId: '',
      packName: '',
      packTopic: '',
      order: 9999,
      packOrder: 9999,
    };
  }

  const weekDayMatch = cleaned.match(/^Tuần\s*(\d+)\s*[-–—·]\s*Ngày\s*(\d+)/i);
  if (weekDayMatch) {
    const week = Number(weekDayMatch[1]);
    const day = Number(weekDayMatch[2]);
    const pack = getKanjiPackForWeek(week);
    if (pack) {
      return {
        matched: true,
        topic: `Tuần ${week} - Ngày ${day}`,
        packId: pack.id,
        packName: pack.name,
        packTopic: pack.topic,
        order: week * 10 + day,
        packOrder: pack.order,
      };
    }
  }

  const lower = cleaned.toLowerCase();
  if (
    lower === 'từ ghép hán tự cốt lõi n2' ||
    lower.includes('hán tự cốt lõi') ||
    lower === 'kanji cốt lõi n2'
  ) {
    const pack = KANJI_PACKS.core;
    return {
      matched: true,
      topic: 'Từ ghép Hán tự cốt lõi N2',
      packId: pack.id,
      packName: pack.name,
      packTopic: pack.topic,
      order: 900,
      packOrder: pack.order,
    };
  }

  return {
    matched: false,
    topic: cleaned,
    packId: '',
    packName: '',
    packTopic: '',
    order: 9999,
    packOrder: 9999,
  };
}

/**
 * Reorganizes all `skill === 'kanji'` items into 5 clean, chronologically ordered
 * Kanji study packs (Tuần 1–2, Tuần 3–4, Tuần 5–6, Tuần 7–8, and Core N2),
 * replacing legacy reversed/duplicate "Bộ deck N2 nhập ngoài" and fragmented weekly packs.
 * Preserves 100% of items, SRS progress, examples, custom/AI packs, and non-kanji skills.
 */
export function reorganizeKanjiState(
  items: StudyItem[],
  packs: StudyPackMeta[],
  nowIso: string = new Date().toISOString()
): KanjiReorganizeResult {
  let updatedItems = 0;
  let kanjiCount = 0;

  const kanjiEntries: {
    item: StudyItem;
    order: number;
    originalIndex: number;
  }[] = [];

  items.forEach((item, originalIndex) => {
    if (item.skill !== 'kanji') return;

    kanjiCount++;
    const resolved = resolveKanjiTopicAndPack(item.topic);
    if (resolved.matched) {
      const nextTopic = resolved.topic;
      const nextPackId = resolved.packId;
      const itemChanged = item.topic !== nextTopic || item.packId !== nextPackId;
      if (itemChanged) updatedItems++;
      kanjiEntries.push({
        item: itemChanged ? { ...item, topic: nextTopic, packId: nextPackId } : item,
        order: resolved.order,
        originalIndex,
      });
    } else {
      kanjiEntries.push({
        item,
        order: 9999,
        originalIndex,
      });
    }
  });

  const sortedKanji = kanjiEntries.slice().sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.originalIndex - b.originalIndex;
  });

  const kanjiOrderChanged = sortedKanji.some(
    (entry, idx) => entry.item !== kanjiEntries[idx].item
  );

  let kanjiCursor = 0;
  const nextItems = items.map((orig) => {
    if (orig.skill !== 'kanji') return orig;
    return sortedKanji[kanjiCursor++].item;
  });

  const kanjiPackCounts = new Map<string, number>();
  for (const entry of sortedKanji) {
    const pid = entry.item.packId;
    kanjiPackCounts.set(pid, (kanjiPackCounts.get(pid) ?? 0) + 1);
  }

  const prevKanjiPacks = packs.filter((p) => p.skill === 'kanji');
  const existingKanjiPackMap = new Map<string, StudyPackMeta>();
  for (const p of prevKanjiPacks) {
    existingKanjiPackMap.set(p.id, p);
  }

  const canonicalKanjiPacks: StudyPackMeta[] = [];
  for (const bp of Object.values(KANJI_PACKS).sort((a, b) => a.order - b.order)) {
    const count = kanjiPackCounts.get(bp.id) ?? 0;
    if (count > 0) {
      const existing = existingKanjiPackMap.get(bp.id);
      canonicalKanjiPacks.push({
        id: bp.id,
        name: bp.name,
        skill: 'kanji',
        topic: bp.topic,
        itemCount: count,
        createdAt: existing?.createdAt ?? nowIso,
        source: existing?.source ?? 'starter',
      });
    }
  }

  const customKanjiPacks: StudyPackMeta[] = [];
  for (const p of prevKanjiPacks) {
    if (CANONICAL_KANJI_PACK_IDS.has(p.id)) continue;
    const count = kanjiPackCounts.get(p.id) ?? 0;
    if (count > 0) {
      customKanjiPacks.push(p.itemCount === count ? p : { ...p, itemCount: count });
    }
  }

  const nextKanjiPacks = [...canonicalKanjiPacks, ...customKanjiPacks];
  const nonKanjiPacks = packs.filter((p) => p.skill !== 'kanji');
  const nextPacks = [...nextKanjiPacks, ...nonKanjiPacks];

  const packsChanged =
    prevKanjiPacks.length !== nextKanjiPacks.length ||
    prevKanjiPacks.some((p, i) => {
      const np = nextKanjiPacks[i];
      return (
        !np ||
        p.id !== np.id ||
        p.name !== np.name ||
        p.itemCount !== np.itemCount ||
        p.topic !== np.topic
      );
    });

  const changed = updatedItems > 0 || kanjiOrderChanged || packsChanged;

  return {
    items: changed ? nextItems : items,
    packs: changed ? nextPacks : packs,
    changed,
    stats: {
      beforePacks: prevKanjiPacks.length,
      afterPacks: nextKanjiPacks.length,
      updatedItems,
      kanjiCount,
    },
  };
}

function normalizeReadingPacks(
  packs: StudyPackMeta[],
  readingPassages?: ReadingPassage[]
): { readingPacks: StudyPackMeta[]; changed: boolean } {
  const prevReading = packs.filter((p) => p.skill === 'reading');
  if (prevReading.length === 0) {
    return { readingPacks: [], changed: false };
  }

  const readingCountByPack = new Map<string, number>();
  if (readingPassages) {
    for (const r of readingPassages) {
      readingCountByPack.set(r.packId, (readingCountByPack.get(r.packId) ?? 0) + 1);
    }
  }

  const nextReading: StudyPackMeta[] = [];
  for (const p of prevReading) {
    const computedCount = readingPassages
      ? readingCountByPack.get(p.id) ?? 0
      : p.itemCount;
    if (readingPassages && computedCount === 0) continue;

    if (p.id === STARTER_READING_PACK_META.id) {
      nextReading.push({
        ...p,
        name: STARTER_READING_PACK_META.name,
        topic: STARTER_READING_PACK_META.topic,
        itemCount: computedCount,
      });
    } else {
      nextReading.push(
        p.itemCount === computedCount ? p : { ...p, itemCount: computedCount }
      );
    }
  }

  const changed =
    prevReading.length !== nextReading.length ||
    prevReading.some((p, i) => {
      const np = nextReading[i];
      return (
        !np ||
        p.id !== np.id ||
        p.name !== np.name ||
        p.topic !== np.topic ||
        p.itemCount !== np.itemCount
      );
    });

  return { readingPacks: nextReading, changed };
}

/**
 * Unified organizer for ALL study packs & topics across Kanji, Vocab, Grammar, and Reading:
 * 1. Organizes Kanji -> 5 canonical packs (chronological Tuần 1–8 + Core N2)
 * 2. Organizes Vocab -> 7 canonical packs (4 thematic parts + 3 Mimi Kara parts) & 46 topics
 * 3. Organizes Grammar -> 4 canonical packs & 14 topics
 * 4. Normalizes Reading packs and orders all packs consistently: Kanji -> Vocab -> Grammar -> Reading.
 *
 * Strictly preserves 100% of items, SRS progress, custom/AI packs, and is idempotent.
 */
export function organizeAllStudyPacks(
  items: StudyItem[],
  packs: StudyPackMeta[],
  readingPassages?: ReadingPassage[],
  nowIso: string = new Date().toISOString()
): AllPacksReorganizeResult {
  const afterKanji = reorganizeKanjiState(items, packs, nowIso);
  const afterVocab = reorganizeVocabState(afterKanji.items, afterKanji.packs, nowIso);
  const afterGrammar = reorganizeGrammarState(afterVocab.items, afterVocab.packs, nowIso);

  const kanjiPacks = afterGrammar.packs.filter((p) => p.skill === 'kanji');
  const vocabPacks = afterGrammar.packs.filter((p) => p.skill === 'vocab');
  const grammarPacks = afterGrammar.packs.filter((p) => p.skill === 'grammar');
  const readingNorm = normalizeReadingPacks(afterGrammar.packs, readingPassages);

  const orderedPacks = [
    ...kanjiPacks,
    ...vocabPacks,
    ...grammarPacks,
    ...readingNorm.readingPacks,
  ];

  const orderOrMetaChanged =
    orderedPacks.length !== packs.length ||
    orderedPacks.some((p, idx) => {
      const prev = packs[idx];
      return (
        !prev ||
        prev.id !== p.id ||
        prev.name !== p.name ||
        prev.topic !== p.topic ||
        prev.itemCount !== p.itemCount ||
        prev.skill !== p.skill
      );
    });

  const changed =
    afterKanji.changed ||
    afterVocab.changed ||
    afterGrammar.changed ||
    readingNorm.changed ||
    orderOrMetaChanged;

  return {
    items: changed ? afterGrammar.items : items,
    packs: changed ? orderedPacks : packs,
    changed,
  };
}
