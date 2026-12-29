import { StudyItem, StudyPackMeta } from '../types/jlpt';

export interface GrammarTopicDefinition {
  topic: string;
  packId: string;
  packName: string;
  packTopic: string;
  order: number;
  packOrder: number;
}

export interface GrammarTopicResolution {
  matched: boolean;
  topic: string;
  packId: string;
  packName: string;
  packTopic: string;
  order: number;
  packOrder: number;
  subOrder?: number;
}

export interface GrammarReorganizeResult {
  items: StudyItem[];
  packs: StudyPackMeta[];
  changed: boolean;
  stats: {
    beforeTopics: number;
    afterTopics: number;
    updatedItems: number;
    grammarCount: number;
  };
}

interface PackBlueprint {
  id: string;
  name: string;
  topic: string;
  order: number;
}

const GRAMMAR_PACKS = {
  p1: {
    id: 'grammar-phan-1-thoi-gian-quan-he',
    name: 'Ngữ pháp N2 · Phần 1: Thời gian, Phạm vi & Quan hệ (Bài 01–11)',
    topic: 'Thời gian・Phạm vi・Đối tượng・Tiêu chuẩn・Liệt kê',
    order: 301,
  },
  p2: {
    id: 'grammar-phan-2-phu-dinh-tuong-phan-ly-do',
    name: 'Ngữ pháp N2 · Phần 2: Phủ định, Tương phản & Lý do (Bài 12–17)',
    topic: 'Phủ định・Chủ đề・Nhượng bộ・Giả định・Nguyên nhân',
    order: 302,
  },
  p3: {
    id: 'grammar-phan-3-kha-nang-danh-gia-cam-xuc',
    name: 'Ngữ pháp N2 · Phần 3: Khả năng, Đánh giá & Cảm xúc (Bài 18–26)',
    topic: 'Khả năng・Đánh giá・Suy đoán・Chủ trương・Cảm xúc',
    order: 303,
  },
  p4: {
    id: 'grammar-phan-4-cau-truc-bo-sung',
    name: 'Ngữ pháp N2 · Phần 4: Cấu trúc câu, Tổng hợp & Bổ sung Mimi Kara',
    topic: 'Cấu trúc câu・Ngữ pháp văn bản・Hệ thống hình thức・Mimi Kara',
    order: 304,
  },
} satisfies Record<string, PackBlueprint>;

function makeDef(
  topic: string,
  pack: PackBlueprint,
  order: number
): GrammarTopicDefinition {
  return {
    topic,
    packId: pack.id,
    packName: pack.name,
    packTopic: pack.topic,
    order,
    packOrder: pack.order,
  };
}

export const CANONICAL_GRAMMAR_TOPICS = {
  g01ThoiGian: makeDef('Ngữ pháp 01 · Thời gian & Trình tự (Bài 01–03)', GRAMMAR_PACKS.p1, 3001),
  g02PhamVi: makeDef('Ngữ pháp 02 · Phạm vi, Giới hạn & Bổ sung (Bài 04–06)', GRAMMAR_PACKS.p1, 3002),
  g03DoiTuongTieuChuan: makeDef('Ngữ pháp 03 · Đối tượng, Tiêu chuẩn & Tương ứng (Bài 07–09)', GRAMMAR_PACKS.p1, 3003),
  g04LietKeKhongMang: makeDef('Ngữ pháp 04 · Liệt kê & Không màng đến (Bài 10–11)', GRAMMAR_PACKS.p1, 3004),

  g05PhuDinhChuDe: makeDef('Ngữ pháp 05 · Phủ định & Đưa ra chủ đề (Bài 12–13)', GRAMMAR_PACKS.p2, 3005),
  g06NhuongBoGiaDinh: makeDef('Ngữ pháp 06 · Nhượng bộ, Tương phản & Giả định (Bài 14–15)', GRAMMAR_PACKS.p2, 3006),
  g07NguyenNhanLyDo: makeDef('Ngữ pháp 07 · Nguyên nhân & Lý do (Bài 16–17)', GRAMMAR_PACKS.p2, 3007),

  g08KhaNangDanhGia: makeDef('Ngữ pháp 08 · Khả năng, Đánh giá & Kết quả (Bài 18–20)', GRAMMAR_PACKS.p3, 3008),
  g09NhanManhSuyDoan: makeDef('Ngữ pháp 09 · Nhấn mạnh, Bắt buộc & Suy đoán (Bài 21–22)', GRAMMAR_PACKS.p3, 3009),
  g10ChuTruongDeXuat: makeDef('Ngữ pháp 10 · Chủ trương, Đề xuất & Ý chí (Bài 23–24)', GRAMMAR_PACKS.p3, 3010),
  g11CamXucUocMuon: makeDef('Ngữ pháp 11 · Cảm xúc mãnh liệt & Ước muốn (Bài 25–26)', GRAMMAR_PACKS.p3, 3011),

  g12CauTrucVanBan: makeDef('Ngữ pháp 12 · Cấu trúc câu & Ngữ pháp văn bản (Phần 2 & 3)', GRAMMAR_PACKS.p4, 3012),
  g13HeThongHinhThuc: makeDef('Ngữ pháp 13 · Hệ thống hóa mẫu hình thức (IV 文法形式の整理)', GRAMMAR_PACKS.p4, 3013),
  g14MimiKaraBoSung: makeDef('Ngữ pháp 14 · Bổ sung Mimi Kara Oboeru N2 (Mục 30–109)', GRAMMAR_PACKS.p4, 3014),
} satisfies Record<string, GrammarTopicDefinition>;

const CANONICAL_ORDER_BY_TOPIC = new Map<string, GrammarTopicDefinition>();
for (const def of Object.values(CANONICAL_GRAMMAR_TOPICS)) {
  CANONICAL_ORDER_BY_TOPIC.set(def.topic, def);
}

const LESSON_NUMBER_MAP: Record<number, GrammarTopicDefinition> = {
  1: CANONICAL_GRAMMAR_TOPICS.g01ThoiGian,
  2: CANONICAL_GRAMMAR_TOPICS.g01ThoiGian,
  3: CANONICAL_GRAMMAR_TOPICS.g01ThoiGian,
  4: CANONICAL_GRAMMAR_TOPICS.g02PhamVi,
  5: CANONICAL_GRAMMAR_TOPICS.g02PhamVi,
  6: CANONICAL_GRAMMAR_TOPICS.g02PhamVi,
  7: CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan,
  8: CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan,
  9: CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan,
  10: CANONICAL_GRAMMAR_TOPICS.g04LietKeKhongMang,
  11: CANONICAL_GRAMMAR_TOPICS.g04LietKeKhongMang,
  12: CANONICAL_GRAMMAR_TOPICS.g05PhuDinhChuDe,
  13: CANONICAL_GRAMMAR_TOPICS.g05PhuDinhChuDe,
  14: CANONICAL_GRAMMAR_TOPICS.g06NhuongBoGiaDinh,
  15: CANONICAL_GRAMMAR_TOPICS.g06NhuongBoGiaDinh,
  16: CANONICAL_GRAMMAR_TOPICS.g07NguyenNhanLyDo,
  17: CANONICAL_GRAMMAR_TOPICS.g07NguyenNhanLyDo,
  18: CANONICAL_GRAMMAR_TOPICS.g08KhaNangDanhGia,
  19: CANONICAL_GRAMMAR_TOPICS.g08KhaNangDanhGia,
  20: CANONICAL_GRAMMAR_TOPICS.g08KhaNangDanhGia,
  21: CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan,
  22: CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan,
  23: CANONICAL_GRAMMAR_TOPICS.g10ChuTruongDeXuat,
  24: CANONICAL_GRAMMAR_TOPICS.g10ChuTruongDeXuat,
  25: CANONICAL_GRAMMAR_TOPICS.g11CamXucUocMuon,
  26: CANONICAL_GRAMMAR_TOPICS.g11CamXucUocMuon,
};

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/[・·•–—/,-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EXACT_ALIAS_ENTRIES: [string, GrammarTopicDefinition, number][] = [
  // Unnumbered duplicates of Shinkanzen lessons 7, 8, 9, 12
  ['〜について 〜を相手にして', CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan, 7],
  ['〜を基準にして', CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan, 8],
  ['〜に関連して 〜に対応して', CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan, 9],
  ['強く否定する 強く否定しない', CANONICAL_GRAMMAR_TOPICS.g05PhuDinhChuDe, 12],

  // Starter & preset Vietnamese topics
  ['thời điểm trình tự', CANONICAL_GRAMMAR_TOPICS.g01ThoiGian, 90],
  ['thời điểm trình tự hành động', CANONICAL_GRAMMAR_TOPICS.g01ThoiGian, 90],
  ['văn viết trang trọng', CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan, 90],
  ['văn viết trang trọng & tin tức', CANONICAL_GRAMMAR_TOPICS.g03DoiTuongTieuChuan, 90],
  ['nhượng bộ tương phản', CANONICAL_GRAMMAR_TOPICS.g06NhuongBoGiaDinh, 90],
  ['nguyên nhân kết quả', CANONICAL_GRAMMAR_TOPICS.g07NguyenNhanLyDo, 90],
  ['nguyên nhân kết quả lý do', CANONICAL_GRAMMAR_TOPICS.g07NguyenNhanLyDo, 90],
  ['đánh giá phán đoán', CANONICAL_GRAMMAR_TOPICS.g08KhaNangDanhGia, 90],
  ['đánh giá phán đoán quan điểm', CANONICAL_GRAMMAR_TOPICS.g08KhaNangDanhGia, 90],
  ['nhấn mạnh bắt buộc', CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan, 90],
  ['nhấn mạnh bắt buộc phạm vi', CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan, 90],
];

const ALIAS_LOOKUP = new Map<string, { def: GrammarTopicDefinition; subOrder: number }>();
for (const [alias, def, subOrder] of EXACT_ALIAS_ENTRIES) {
  ALIAS_LOOKUP.set(normalizeLookupKey(alias), { def, subOrder });
}

/**
 * Resolves any legacy, fragmented, or already-normalized grammar topic into
 * a clean canonical topic and parent pack. Unknown custom user topics are
 * returned with `matched: false` so custom decks are never overwritten.
 */
export function resolveGrammarTopicAndPack(rawTopic: string): GrammarTopicResolution {
  const trimmed = (rawTopic ?? '').trim();
  if (!trimmed) {
    return {
      matched: false,
      topic: '',
      packId: '',
      packName: '',
      packTopic: '',
      order: 9999,
      packOrder: 9999,
    };
  }

  // 1. Already canonical
  const canonical = CANONICAL_ORDER_BY_TOPIC.get(trimmed);
  if (canonical) {
    return {
      matched: true,
      ...canonical,
    };
  }

  // 2. Fragmented Mimi Kara N2 supplementary grammar items: e.g. "Mimi Kara Oboeru N2 (Bổ sung - Mục 30)"
  if (/mimi\s*kara/i.test(trimmed)) {
    const itemNumMatch =
      trimmed.match(/(?:mục|no\.?|#)\s*(\d+)/i) ?? trimmed.match(/[-–—]\s*(\d+)\s*\)?\s*$/);
    return {
      matched: true,
      ...CANONICAL_GRAMMAR_TOPICS.g14MimiKaraBoSung,
      subOrder: itemNumMatch ? Number(itemNumMatch[1]) : undefined,
    };
  }

  // 3. Shinkanzen Part 1 numbered lessons: "1課 ..." .. "26課 ..."
  const lessonMatch = trimmed.match(/^(\d+)課/);
  if (lessonMatch) {
    const lessonNum = Number(lessonMatch[1]);
    const def = LESSON_NUMBER_MAP[lessonNum];
    if (def) {
      return {
        matched: true,
        ...def,
        subOrder: lessonNum,
      };
    }
  }

  // 4. Shinkanzen Part 2 & Part 3: "第2部 X課 ..." / "第3部 X課 ..."
  const partMatch = trimmed.match(/^第([23])部\s*(\d+)課/);
  if (partMatch) {
    const partNum = Number(partMatch[1]);
    const lessonNum = Number(partMatch[2]);
    return {
      matched: true,
      ...CANONICAL_GRAMMAR_TOPICS.g12CauTrucVanBan,
      subOrder: partNum * 100 + lessonNum,
    };
  }

  // 5. Shinkanzen Part IV form review: "IV 文法形式の整理 A ..." .. "F ..."
  const ivMatch = trimmed.match(/^IV\s*文法形式の整理\s*([A-Z])/i);
  if (ivMatch) {
    return {
      matched: true,
      ...CANONICAL_GRAMMAR_TOPICS.g13HeThongHinhThuc,
      subOrder: ivMatch[1].toUpperCase().charCodeAt(0),
    };
  }

  // 6. Unnumbered duplicates & Vietnamese starter topics
  const normKey = normalizeLookupKey(trimmed);
  const aliased = ALIAS_LOOKUP.get(normKey);
  if (aliased) {
    return {
      matched: true,
      ...aliased.def,
      subOrder: aliased.subOrder,
    };
  }

  return {
    matched: false,
    topic: trimmed,
    packId: '',
    packName: '',
    packTopic: '',
    order: 9999,
    packOrder: 9999,
  };
}

/**
 * Returns the canonical sort rank for a known grammar topic, or null if not canonical.
 */
export function getCanonicalGrammarTopicOrder(topic: string): number | null {
  const def = CANONICAL_ORDER_BY_TOPIC.get(topic.trim());
  return def ? def.order : null;
}

/**
 * Compares two grammar topic names in pedagogical order (Ngữ pháp 01 → 14).
 */
export function compareGrammarTopicNames(a: string, b: string): number {
  const oa = getCanonicalGrammarTopicOrder(a);
  const ob = getCanonicalGrammarTopicOrder(b);
  if (oa !== null && ob !== null) return oa - ob;
  if (oa !== null) return -1;
  if (ob !== null) return 1;
  return a.localeCompare(b, 'vi', { numeric: true });
}

const CANONICAL_PACK_BY_ID = new Map<string, PackBlueprint>();
for (const bp of Object.values(GRAMMAR_PACKS)) {
  CANONICAL_PACK_BY_ID.set(bp.id, bp);
}

/**
 * Non-destructively reorganizes all `skill: "grammar"` items and rebuilds
 * grammar study packs cleanly, preserving every item's SRS progress, examples,
 * and non-grammar skills (`kanji`, `vocab`, `reading`).
 *
 * Idempotent: running it again on an already-organized state returns `changed: false`.
 */
export function reorganizeGrammarState(
  items: StudyItem[],
  packs: StudyPackMeta[],
  nowIso: string = new Date().toISOString()
): GrammarReorganizeResult {
  const beforeTopicsSet = new Set<string>();
  const afterTopicsSet = new Set<string>();
  let updatedItems = 0;
  let grammarCount = 0;

  const grammarEntries: {
    item: StudyItem;
    order: number;
    subOrder: number;
    originalIndex: number;
  }[] = [];

  items.forEach((item, originalIndex) => {
    if (item.skill !== 'grammar') return;

    grammarCount++;
    beforeTopicsSet.add(item.topic);

    const resolved = resolveGrammarTopicAndPack(item.topic);
    if (resolved.matched) {
      const nextTopic = resolved.topic;
      const nextPackId = resolved.packId;
      const itemChanged = item.topic !== nextTopic || item.packId !== nextPackId;
      if (itemChanged) updatedItems++;
      afterTopicsSet.add(nextTopic);

      grammarEntries.push({
        item: itemChanged ? { ...item, topic: nextTopic, packId: nextPackId } : item,
        order: resolved.order,
        subOrder: resolved.subOrder ?? Number.MAX_SAFE_INTEGER,
        originalIndex,
      });
    } else {
      afterTopicsSet.add(item.topic);
      grammarEntries.push({
        item,
        order: 9999,
        subOrder: Number.MAX_SAFE_INTEGER,
        originalIndex,
      });
    }
  });

  const sortedGrammar = grammarEntries.slice().sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    if (a.subOrder !== b.subOrder) return a.subOrder - b.subOrder;
    return a.originalIndex - b.originalIndex;
  });

  const grammarOrderChanged = sortedGrammar.some(
    (entry, idx) => entry.item !== grammarEntries[idx].item
  );

  let grammarCursor = 0;
  const nextItems = items.map((orig) => {
    if (orig.skill !== 'grammar') return orig;
    return sortedGrammar[grammarCursor++].item;
  });

  // Count grammar items per packId
  const grammarPackCounts = new Map<string, number>();
  for (const entry of sortedGrammar) {
    const pid = entry.item.packId;
    grammarPackCounts.set(pid, (grammarPackCounts.get(pid) ?? 0) + 1);
  }

  const nonGrammarPacks = packs.filter((p) => p.skill !== 'grammar');
  const existingGrammarPackMap = new Map<string, StudyPackMeta>();
  for (const p of packs) {
    if (p.skill === 'grammar') existingGrammarPackMap.set(p.id, p);
  }

  const canonicalGrammarPacks: StudyPackMeta[] = [];
  for (const bp of Object.values(GRAMMAR_PACKS).sort((a, b) => a.order - b.order)) {
    const count = grammarPackCounts.get(bp.id) ?? 0;
    if (count > 0) {
      const existing = existingGrammarPackMap.get(bp.id);
      canonicalGrammarPacks.push({
        id: bp.id,
        name: bp.name,
        skill: 'grammar',
        topic: bp.topic,
        itemCount: count,
        createdAt: existing?.createdAt ?? nowIso,
        source: existing?.source ?? 'starter',
      });
    }
  }

  const customGrammarPacks: StudyPackMeta[] = [];
  for (const p of packs) {
    if (p.skill !== 'grammar') continue;
    if (CANONICAL_PACK_BY_ID.has(p.id)) continue;
    const count = grammarPackCounts.get(p.id) ?? 0;
    if (count > 0) {
      customGrammarPacks.push(p.itemCount === count ? p : { ...p, itemCount: count });
    }
  }

  const nextGrammarPacks = [...canonicalGrammarPacks, ...customGrammarPacks];
  const prevGrammarPacks = packs.filter((p) => p.skill === 'grammar');
  const packsChanged =
    prevGrammarPacks.length !== nextGrammarPacks.length ||
    prevGrammarPacks.some((p, i) => {
      const np = nextGrammarPacks[i];
      return !np || p.id !== np.id || p.name !== np.name || p.itemCount !== np.itemCount || p.topic !== np.topic;
    });

  // Keep vocab & kanji packs in their existing relative order, append clean grammar packs cleanly
  const nextPacks = [...nonGrammarPacks, ...nextGrammarPacks];
  const changed = updatedItems > 0 || grammarOrderChanged || packsChanged;

  return {
    items: changed ? nextItems : items,
    packs: changed ? nextPacks : packs,
    changed,
    stats: {
      beforeTopics: beforeTopicsSet.size,
      afterTopics: afterTopicsSet.size,
      updatedItems,
      grammarCount,
    },
  };
}
