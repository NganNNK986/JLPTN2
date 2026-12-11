import { StudyItem, StudyPackMeta } from '../types/jlpt';

export interface VocabTopicDefinition {
  topic: string;
  packId: string;
  packName: string;
  packTopic: string;
  order: number;
  packOrder: number;
}

export interface VocabTopicResolution {
  matched: boolean;
  topic: string;
  packId: string;
  packName: string;
  packTopic: string;
  order: number;
  packOrder: number;
  unitItemNumber?: number;
}

export interface VocabReorganizeResult {
  items: StudyItem[];
  packs: StudyPackMeta[];
  changed: boolean;
  stats: {
    beforeTopics: number;
    afterTopics: number;
    updatedItems: number;
    vocabCount: number;
  };
}

interface PackBlueprint {
  id: string;
  name: string;
  topic: string;
  order: number;
}

const PACKS = {
  phan1: {
    id: 'vocab-phan-1-con-nguoi-sinh-hoat',
    name: 'Từ vựng N2 · Phần 1: Con người, Gia đình & Sinh hoạt (Ch. 01–03)',
    topic: 'Quan hệ con người・Sinh hoạt hằng ngày・Ở nhà',
    order: 101,
  },
  phan2: {
    id: 'vocab-phan-2-do-thi-hoc-tap-cong-viec',
    name: 'Từ vựng N2 · Phần 2: Phố xá, Trường học & Công việc (Ch. 04–06)',
    topic: 'Đô thị & Giao thông・Trường học・Công ty & Sự nghiệp',
    order: 102,
  },
  phan3: {
    id: 'vocab-phan-3-giai-tri-du-lich-suc-khoe',
    name: 'Từ vựng N2 · Phần 3: Giải trí, Du lịch & Sức khỏe (Ch. 07–09)',
    topic: 'Sở thích & Giải trí・Du lịch & Thiên nhiên・Sức khỏe',
    order: 103,
  },
  phan4: {
    id: 'vocab-phan-4-xa-hoi-cam-xuc-thanh-ngu',
    name: 'Từ vựng N2 · Phần 4: Xã hội, Cảm xúc & Thành ngữ (Ch. 10–12)',
    topic: 'Xã hội & Thế giới・Tính cách & Cảm xúc・Thành ngữ & Phó từ',
    order: 104,
  },
  mimiP1: {
    id: 'vocab-mimi-phan-1',
    name: 'Mimi Kara N2 · Phần 1: Unit 01–04 (Từ 1–370)',
    topic: 'Danh từ A・Động từ A・Tính từ A・Danh từ B',
    order: 201,
  },
  mimiP2: {
    id: 'vocab-mimi-phan-2',
    name: 'Mimi Kara N2 · Phần 2: Tổng hợp 1–2 & Unit 05–07 (Từ 371–680)',
    topic: 'Động từ ghép・Katakana A・Phó từ A・Danh từ C',
    order: 202,
  },
  mimiP3: {
    id: 'vocab-mimi-phan-3',
    name: 'Mimi Kara N2 · Phần 3: Unit 08–13 (Từ 681–1160)',
    topic: 'Động từ B・Katakana B・Tính từ B・Danh từ D・Động từ C・Phó từ B',
    order: 203,
  },
} satisfies Record<string, PackBlueprint>;

function makeDef(
  topic: string,
  pack: PackBlueprint,
  order: number
): VocabTopicDefinition {
  return {
    topic,
    packId: pack.id,
    packName: pack.name,
    packTopic: pack.topic,
    order,
    packOrder: pack.order,
  };
}

export const CANONICAL_VOCAB_TOPICS = {
  // Chương 01: Quan hệ con người
  ch01GiaDinh: makeDef('Chủ đề 01 · Gia đình', PACKS.phan1, 101),
  ch01BanBe: makeDef('Chủ đề 01 · Bạn bè', PACKS.phan1, 102),
  ch01NguoiQuen: makeDef('Chủ đề 01 · Người quen & Giao tiếp', PACKS.phan1, 103),
  ch01NguoiYeu: makeDef('Chủ đề 01 · Người yêu', PACKS.phan1, 104),
  ch01QuanHeXau: makeDef('Chủ đề 01 · Mối quan hệ xấu đi', PACKS.phan1, 105),

  // Chương 02: Sinh hoạt hằng ngày
  ch02NoiO: makeDef('Chủ đề 02 · Nơi ở & Chuyển nhà', PACKS.phan1, 201),
  ch02BuaAn: makeDef('Chủ đề 02 · Bữa ăn & Nấu ăn', PACKS.phan1, 202),
  ch02MuaSam: makeDef('Chủ đề 02 · Mua sắm & Tiền bạc', PACKS.phan1, 203),
  ch02ThoiGian: makeDef('Chủ đề 02 · Biểu đạt thời gian', PACKS.phan1, 204),

  // Chương 03: Ở nhà
  ch03ONha: makeDef('Chủ đề 03 · Ở nhà & Việc nhà (家で)', PACKS.phan1, 301),

  // Chương 04: Phố xá & Giao thông
  ch04PhoXa: makeDef('Chủ đề 04 · Phố xá & Đô thị (町)', PACKS.phan2, 401),
  ch04GiaoThongHanhChinh: makeDef('Chủ đề 04 · Giao thông, Hành chính & Quê hương', PACKS.phan2, 402),

  // Chương 05: Trường học & Học tập
  ch05TruongHoc: makeDef('Chủ đề 05 · Trường học & Học đường (学校で)', PACKS.phan2, 501),
  ch05HocTapThiCu: makeDef('Chủ đề 05 · Học tập, Thi cử & Đại học', PACKS.phan2, 502),

  // Chương 06: Công ty & Sự nghiệp
  ch06CongViecCongTy: makeDef('Chủ đề 06 · Công việc & Công ty', PACKS.phan2, 601),
  ch06QuanHeCongSo: makeDef('Chủ đề 06 · Quan hệ công sở & Đời sống đi làm', PACKS.phan2, 602),
  ch06TimViecChuyenViec: makeDef('Chủ đề 06 · Tìm việc & Chuyển việc', PACKS.phan2, 603),
  ch06NganhNgheCongNghe: makeDef('Chủ đề 06 · Ngành nghề, Công nghiệp & Công nghệ', PACKS.phan2, 604),

  // Chương 07: Sở thích & Giải trí
  ch07SoThichSach: makeDef('Chủ đề 07 · Sở thích & Sách', PACKS.phan3, 701),
  ch07GiaiTriThiDau: makeDef('Chủ đề 07 · Giải trí, Thi đấu & Thời trang', PACKS.phan3, 702),

  // Chương 08: Du lịch & Thiên nhiên
  ch08DuLichNgayNghi: makeDef('Chủ đề 08 · Du lịch & Ngày nghỉ', PACKS.phan3, 801),
  ch08ThienNhienThoiTiet: makeDef('Chủ đề 08 · Thời tiết, Thiên nhiên & Thiên tai', PACKS.phan3, 802),

  // Chương 09: Sức khỏe & Làm đẹp
  ch09CoTheLamDep: makeDef('Chủ đề 09 · Cơ thể, Sức khỏe & Làm đẹp', PACKS.phan3, 901),
  ch09BenhTatDieuTri: makeDef('Chủ đề 09 · Bệnh tật, Triệu chứng & Điều trị', PACKS.phan3, 902),

  // Chương 10: Xã hội & Thế giới
  ch10ChinhTriXaHoi: makeDef('Chủ đề 10 · Chính trị, Xã hội & Môi trường', PACKS.phan4, 1001),
  ch10TaiNanSuCo: makeDef('Chủ đề 10 · Tai nạn & Rắc rối sự cố', PACKS.phan4, 1002),

  // Chương 11: Tính cách & Cảm xúc
  ch11TinhCachAnTuong: makeDef('Chủ đề 11 · Tính cách & Ấn tượng', PACKS.phan4, 1101),
  ch11CamXucTamTrang: makeDef('Chủ đề 11 · Cảm xúc & Tâm trạng', PACKS.phan4, 1102),

  // Chương 12: Thành ngữ, Phó từ & Trọng tâm N2
  ch12ThanhNgu: makeDef('Chủ đề 12 · Thành ngữ quán dụng (慣用句)', PACKS.phan4, 1201),
  ch12PhoTuNoi: makeDef('Chủ đề 12 · Phó từ & Cách nói nối', PACKS.phan4, 1202),
  ch12TrongTamN2: makeDef('Chủ đề 12 · Từ láy, Kính ngữ & Cặp từ dễ nhầm', PACKS.phan4, 1203),

  // Mimi Kara Oboeru N2 (Units 01–13 + Tổng hợp 1 & 2 in textbook order 1 → 1160)
  mimiU01: makeDef('Mimi Kara · Unit 01 — Danh từ A (1–100)', PACKS.mimiP1, 2001),
  mimiU02: makeDef('Mimi Kara · Unit 02 — Động từ A (101–220)', PACKS.mimiP1, 2002),
  mimiU03: makeDef('Mimi Kara · Unit 03 — Tính từ A (221–270)', PACKS.mimiP1, 2003),
  mimiU04: makeDef('Mimi Kara · Unit 04 — Danh từ B (271–370)', PACKS.mimiP1, 2004),
  mimiTH1: makeDef('Mimi Kara · Tổng hợp 1 — Động từ ghép (371–460)', PACKS.mimiP2, 2005),
  mimiU05: makeDef('Mimi Kara · Unit 05 — Katakana A (461–510)', PACKS.mimiP2, 2006),
  mimiU06: makeDef('Mimi Kara · Unit 06 — Phó từ A & Liên từ (511–580)', PACKS.mimiP2, 2007),
  mimiU07: makeDef('Mimi Kara · Unit 07 — Danh từ C (581–655)', PACKS.mimiP2, 2008),
  mimiTH2: makeDef('Mimi Kara · Tổng hợp 2 — Danh từ cùng chữ Hán (656–680)', PACKS.mimiP2, 2009),
  mimiU08: makeDef('Mimi Kara · Unit 08 — Động từ B (681–790)', PACKS.mimiP3, 2010),
  mimiU09: makeDef('Mimi Kara · Unit 09 — Katakana B (791–840)', PACKS.mimiP3, 2011),
  mimiU10: makeDef('Mimi Kara · Unit 10 — Tính từ B (841–890)', PACKS.mimiP3, 2012),
  mimiU11: makeDef('Mimi Kara · Unit 11 — Danh từ D (891–990)', PACKS.mimiP3, 2013),
  mimiU12: makeDef('Mimi Kara · Unit 12 — Động từ C (991–1090)', PACKS.mimiP3, 2014),
  mimiU13: makeDef('Mimi Kara · Unit 13 — Phó từ B & Liên thể từ (1091–1160)', PACKS.mimiP3, 2015),
} satisfies Record<string, VocabTopicDefinition>;

const CANONICAL_ORDER_BY_TOPIC = new Map<string, VocabTopicDefinition>();
for (const def of Object.values(CANONICAL_VOCAB_TOPICS)) {
  CANONICAL_ORDER_BY_TOPIC.set(def.topic, def);
}

const MIMI_UNIT_MAP: Record<number, VocabTopicDefinition> = {
  1: CANONICAL_VOCAB_TOPICS.mimiU01,
  2: CANONICAL_VOCAB_TOPICS.mimiU02,
  3: CANONICAL_VOCAB_TOPICS.mimiU03,
  4: CANONICAL_VOCAB_TOPICS.mimiU04,
  5: CANONICAL_VOCAB_TOPICS.mimiU05,
  6: CANONICAL_VOCAB_TOPICS.mimiU06,
  7: CANONICAL_VOCAB_TOPICS.mimiU07,
  8: CANONICAL_VOCAB_TOPICS.mimiU08,
  9: CANONICAL_VOCAB_TOPICS.mimiU09,
  10: CANONICAL_VOCAB_TOPICS.mimiU10,
  11: CANONICAL_VOCAB_TOPICS.mimiU11,
  12: CANONICAL_VOCAB_TOPICS.mimiU12,
  13: CANONICAL_VOCAB_TOPICS.mimiU13,
};

function normalizeTopicLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/[・·•–—/,-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EXACT_ALIAS_ENTRIES: [string, VocabTopicDefinition][] = [
  // Chương 01
  ['gia đình', CANONICAL_VOCAB_TOPICS.ch01GiaDinh],
  ['từ vựng n2 chủ đề gia đình', CANONICAL_VOCAB_TOPICS.ch01GiaDinh],
  ['bạn bè', CANONICAL_VOCAB_TOPICS.ch01BanBe],
  ['từ vựng n2 chủ đề bạn bè', CANONICAL_VOCAB_TOPICS.ch01BanBe],
  ['từ vựng n2 người quen mối quan hệ giao tiếp', CANONICAL_VOCAB_TOPICS.ch01NguoiQuen],
  ['người quen mối quan hệ giao tiếp', CANONICAL_VOCAB_TOPICS.ch01NguoiQuen],
  ['người yêu', CANONICAL_VOCAB_TOPICS.ch01NguoiYeu],
  ['từ vựng n2 người yêu', CANONICAL_VOCAB_TOPICS.ch01NguoiYeu],
  ['mối quan hệ xấu đi', CANONICAL_VOCAB_TOPICS.ch01QuanHeXau],
  ['mối quan hệ (trở nên) xấu đi', CANONICAL_VOCAB_TOPICS.ch01QuanHeXau],
  ['từ vựng n2 mối quan hệ (trở nên) xấu đi', CANONICAL_VOCAB_TOPICS.ch01QuanHeXau],

  // Chương 02
  ['nơi ở', CANONICAL_VOCAB_TOPICS.ch02NoiO],
  ['chuyển nhà', CANONICAL_VOCAB_TOPICS.ch02NoiO],
  ['bữa ăn', CANONICAL_VOCAB_TOPICS.ch02BuaAn],
  ['nấu ăn', CANONICAL_VOCAB_TOPICS.ch02BuaAn],
  ['mua sắm', CANONICAL_VOCAB_TOPICS.ch02MuaSam],
  ['tiền bạc', CANONICAL_VOCAB_TOPICS.ch02MuaSam],
  ['từ thể hiện thời gian', CANONICAL_VOCAB_TOPICS.ch02ThoiGian],

  // Chương 03
  ['chapter 3 家で(ở nhà)', CANONICAL_VOCAB_TOPICS.ch03ONha],
  ['buổi sáng', CANONICAL_VOCAB_TOPICS.ch03ONha],
  ['công việc hàng ngày', CANONICAL_VOCAB_TOPICS.ch03ONha],
  ['việc nhà', CANONICAL_VOCAB_TOPICS.ch03ONha],

  // Chương 04
  ['chapter 4 町(phố xá)', CANONICAL_VOCAB_TOPICS.ch04PhoXa],
  ['phố xá', CANONICAL_VOCAB_TOPICS.ch04PhoXa],
  ['giao thông', CANONICAL_VOCAB_TOPICS.ch04GiaoThongHanhChinh],
  ['ủy ban (văn phòng nhà nước)', CANONICAL_VOCAB_TOPICS.ch04GiaoThongHanhChinh],
  ['quê hương', CANONICAL_VOCAB_TOPICS.ch04GiaoThongHanhChinh],

  // Chương 05
  ['chapter 5 学校で(tại trường học)', CANONICAL_VOCAB_TOPICS.ch05TruongHoc],
  ['trường học', CANONICAL_VOCAB_TOPICS.ch05TruongHoc],
  ['học tập', CANONICAL_VOCAB_TOPICS.ch05HocTapThiCu],
  ['thi cử', CANONICAL_VOCAB_TOPICS.ch05HocTapThiCu],
  ['đại học cao học', CANONICAL_VOCAB_TOPICS.ch05HocTapThiCu],

  // Chương 06
  ['công việc', CANONICAL_VOCAB_TOPICS.ch06CongViecCongTy],
  ['công ty', CANONICAL_VOCAB_TOPICS.ch06CongViecCongTy],
  ['quan hệ trên dưới', CANONICAL_VOCAB_TOPICS.ch06QuanHeCongSo],
  ['từ vựng n2 đời sống & công việc', CANONICAL_VOCAB_TOPICS.ch06QuanHeCongSo],
  ['tìm việc', CANONICAL_VOCAB_TOPICS.ch06TimViecChuyenViec],
  ['tìm việc việc làm', CANONICAL_VOCAB_TOPICS.ch06TimViecChuyenViec],
  ['nghỉ việc chuyển chỗ làm', CANONICAL_VOCAB_TOPICS.ch06TimViecChuyenViec],
  ['các ngành công nghiệp', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['máy tính (điện thoại thông minh)', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['nghề nghiệp hậu tố ～士', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['nghề nghiệp hậu tố ～家', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['nghề nghiệp hậu tố ～師', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['nghề nghiệp hậu tố ～者', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],
  ['lĩnh vực hậu tố ～界', CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe],

  // Chương 07
  ['sở thích ý thích', CANONICAL_VOCAB_TOPICS.ch07SoThichSach],
  ['sách', CANONICAL_VOCAB_TOPICS.ch07SoThichSach],
  ['giải trí', CANONICAL_VOCAB_TOPICS.ch07GiaiTriThiDau],
  ['thi đấu', CANONICAL_VOCAB_TOPICS.ch07GiaiTriThiDau],
  ['thời trang', CANONICAL_VOCAB_TOPICS.ch07GiaiTriThiDau],

  // Chương 08
  ['du lịch', CANONICAL_VOCAB_TOPICS.ch08DuLichNgayNghi],
  ['ngày nghỉ', CANONICAL_VOCAB_TOPICS.ch08DuLichNgayNghi],
  ['khí hậu và thời tiết', CANONICAL_VOCAB_TOPICS.ch08ThienNhienThoiTiet],
  ['thiên nhiên', CANONICAL_VOCAB_TOPICS.ch08ThienNhienThoiTiet],
  ['bão động đất', CANONICAL_VOCAB_TOPICS.ch08ThienNhienThoiTiet],

  // Chương 09
  ['cơ thể và sức khỏe', CANONICAL_VOCAB_TOPICS.ch09CoTheLamDep],
  ['làm đẹp', CANONICAL_VOCAB_TOPICS.ch09CoTheLamDep],
  ['trước khi đổ bệnh', CANONICAL_VOCAB_TOPICS.ch09BenhTatDieuTri],
  ['triệu chứng bệnh', CANONICAL_VOCAB_TOPICS.ch09BenhTatDieuTri],
  ['bệnh và điều trị', CANONICAL_VOCAB_TOPICS.ch09BenhTatDieuTri],

  // Chương 10
  ['chính trị', CANONICAL_VOCAB_TOPICS.ch10ChinhTriXaHoi],
  ['xã hội', CANONICAL_VOCAB_TOPICS.ch10ChinhTriXaHoi],
  ['thế giới môi trường', CANONICAL_VOCAB_TOPICS.ch10ChinhTriXaHoi],
  ['tai nạn', CANONICAL_VOCAB_TOPICS.ch10TaiNanSuCo],
  ['rắc rối sự cố', CANONICAL_VOCAB_TOPICS.ch10TaiNanSuCo],

  // Chương 11
  ['tính cách', CANONICAL_VOCAB_TOPICS.ch11TinhCachAnTuong],
  ['hình ảnh tích cực', CANONICAL_VOCAB_TOPICS.ch11TinhCachAnTuong],
  ['hình ảnh tiêu cực', CANONICAL_VOCAB_TOPICS.ch11TinhCachAnTuong],
  ['cảm giác thoải mái', CANONICAL_VOCAB_TOPICS.ch11CamXucTamTrang],
  ['cảm giác buồn bã', CANONICAL_VOCAB_TOPICS.ch11CamXucTamTrang],

  // Chương 12
  ['thành ngữ (1) tính khí tâm hồn tâm trạng', CANONICAL_VOCAB_TOPICS.ch12ThanhNgu],
  ['thành ngữ (2) đầu mặt', CANONICAL_VOCAB_TOPICS.ch12ThanhNgu],
  ['thành ngữ (3) cơ thể', CANONICAL_VOCAB_TOPICS.ch12ThanhNgu],
  ['cách nói nối', CANONICAL_VOCAB_TOPICS.ch12PhoTuNoi],
  ['phó từ', CANONICAL_VOCAB_TOPICS.ch12PhoTuNoi],
  ['phó từ n2 (副詞)', CANONICAL_VOCAB_TOPICS.ch12PhoTuNoi],
  ['từ láy tượng thanh tượng hình', CANONICAL_VOCAB_TOPICS.ch12TrongTamN2],
  ['kính ngữ & công sở (敬語)', CANONICAL_VOCAB_TOPICS.ch12TrongTamN2],
  ['kính ngữ & khiêm nhường ngữ (敬語)', CANONICAL_VOCAB_TOPICS.ch12TrongTamN2],
  ['động từ ghép n2 (複合動詞)', CANONICAL_VOCAB_TOPICS.ch12TrongTamN2],
  ['từ đồng nghĩa & cặp từ dễ nhầm', CANONICAL_VOCAB_TOPICS.ch12TrongTamN2],
];

const ALIAS_LOOKUP = new Map<string, VocabTopicDefinition>();
for (const [alias, def] of EXACT_ALIAS_ENTRIES) {
  ALIAS_LOOKUP.set(normalizeTopicLookupKey(alias), def);
}

/**
 * Resolves any legacy, fragmented, or already-normalized vocab topic into
 * a clean canonical topic and parent pack. Unknown custom user topics are
 * returned with `matched: false` so custom decks are never overwritten.
 */
export function resolveVocabTopicAndPack(rawTopic: string): VocabTopicResolution {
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
  const existingCanonical = CANONICAL_ORDER_BY_TOPIC.get(trimmed);
  if (existingCanonical) {
    return {
      matched: true,
      ...existingCanonical,
    };
  }

  // 2. Fragmented single-item Mimi Kara topics: e.g. "Động từ N2 (Unit 08 - 741)"
  const singleUnitMatch = trimmed.match(/\(Unit\s+(\d+)\s*[-–—]\s*(\d+)\)\s*$/i);
  if (singleUnitMatch) {
    const unitNum = Number(singleUnitMatch[1]);
    const itemNum = Number(singleUnitMatch[2]);
    const def = MIMI_UNIT_MAP[unitNum];
    if (def) {
      return {
        matched: true,
        ...def,
        unitItemNumber: itemNum,
      };
    }
  }

  // 3. Mimi Kara Oboeru N2 multi-item topics (Units 01–13 & Tổng hợp 1–2)
  if (/mimi\s*kara/i.test(trimmed)) {
    const thMatch = trimmed.match(/tổng\s*hợp\s*([12])/i);
    if (thMatch) {
      const def =
        thMatch[1] === '1'
          ? CANONICAL_VOCAB_TOPICS.mimiTH1
          : CANONICAL_VOCAB_TOPICS.mimiTH2;
      return { matched: true, ...def };
    }
    const unitMatch = trimmed.match(/unit\s*0?(\d+)/i);
    if (unitMatch) {
      const unitNum = Number(unitMatch[1]);
      const def = MIMI_UNIT_MAP[unitNum];
      if (def) {
        const rangeMatch = trimmed.match(/\((\d+)\s*[-–—]\s*\d+\)/);
        return {
          matched: true,
          ...def,
          unitItemNumber: rangeMatch ? Number(rangeMatch[1]) : undefined,
        };
      }
    }
  }

  // 4. Exact thematic / starter aliases
  const normKey = normalizeTopicLookupKey(trimmed);
  const aliased = ALIAS_LOOKUP.get(normKey);
  if (aliased) {
    return {
      matched: true,
      ...aliased,
    };
  }

  // 5. Prefix-based safety fallback for suffix groups (Nghề nghiệp - hậu tố ～...)
  if (normKey.startsWith('nghề nghiệp hậu tố') || normKey.startsWith('lĩnh vực hậu tố')) {
    return {
      matched: true,
      ...CANONICAL_VOCAB_TOPICS.ch06NganhNgheCongNghe,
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
 * Returns the canonical sort rank for a known vocab topic, or null if not a
 * canonical vocab topic.
 */
export function getCanonicalVocabTopicOrder(topic: string): number | null {
  const def = CANONICAL_ORDER_BY_TOPIC.get(topic.trim());
  return def ? def.order : null;
}

/**
 * Compares two vocab topic names in pedagogical order:
 * - Thematic Chapters 01–12 in chapter & subtopic order
 * - Mimi Kara Oboeru N2 Units 01–13 (with Tổng hợp 1 & 2 in exact textbook slots)
 * - Other custom topics in Vietnamese natural order
 */
export function compareVocabTopicNames(a: string, b: string): number {
  const oa = getCanonicalVocabTopicOrder(a);
  const ob = getCanonicalVocabTopicOrder(b);
  if (oa !== null && ob !== null) {
    return oa - ob;
  }
  if (oa !== null) return -1;
  if (ob !== null) return 1;
  return a.localeCompare(b, 'vi', { numeric: true });
}

const CANONICAL_PACK_BY_ID = new Map<string, PackBlueprint>();
for (const bp of Object.values(PACKS)) {
  CANONICAL_PACK_BY_ID.set(bp.id, bp);
}

/**
 * Non-destructively reorganizes all `skill: "vocab"` items and rebuilds vocab
 * study packs cleanly, preserving every item's SRS progress, examples, and
 * non-vocab skills (`kanji`, `grammar`, `reading`).
 *
 * Idempotent: running it again on an already-organized state returns `changed: false`.
 */
export function reorganizeVocabState(
  items: StudyItem[],
  packs: StudyPackMeta[],
  nowIso: string = new Date().toISOString()
): VocabReorganizeResult {
  const beforeTopicsSet = new Set<string>();
  const afterTopicsSet = new Set<string>();
  let updatedItems = 0;
  let vocabCount = 0;

  // Track sort metadata for vocab items so Mimi Kara unit entries stay in exact 1..1160 sequence
  const nonVocabBefore: StudyItem[] = [];
  const vocabEntries: {
    item: StudyItem;
    order: number;
    unitItemNumber: number;
    originalIndex: number;
  }[] = [];

  items.forEach((item, originalIndex) => {
    if (item.skill !== 'vocab') {
      nonVocabBefore.push(item);
      return;
    }

    vocabCount++;
    beforeTopicsSet.add(item.topic);

    const resolved = resolveVocabTopicAndPack(item.topic);
    if (resolved.matched) {
      const nextTopic = resolved.topic;
      const nextPackId = resolved.packId;
      const itemChanged = item.topic !== nextTopic || item.packId !== nextPackId;
      if (itemChanged) updatedItems++;
      afterTopicsSet.add(nextTopic);

      vocabEntries.push({
        item: itemChanged ? { ...item, topic: nextTopic, packId: nextPackId } : item,
        order: resolved.order,
        unitItemNumber: resolved.unitItemNumber ?? Number.MAX_SAFE_INTEGER,
        originalIndex,
      });
    } else {
      afterTopicsSet.add(item.topic);
      vocabEntries.push({
        item,
        order: 9999,
        unitItemNumber: Number.MAX_SAFE_INTEGER,
        originalIndex,
      });
    }
  });

  // Sort vocab entries cleanly by canonical topic order, then textbook item number, then original order
  const sortedVocab = vocabEntries.slice().sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    if (a.unitItemNumber !== b.unitItemNumber) return a.unitItemNumber - b.unitItemNumber;
    return a.originalIndex - b.originalIndex;
  });

  const vocabOrderChanged = sortedVocab.some((entry, idx) => entry.item !== vocabEntries[idx].item);

  // Rebuild items array: keep original positions of non-vocab items, and emit sorted vocab items in-place of vocab slots
  let vocabCursor = 0;
  const nextItems = items.map((orig) => {
    if (orig.skill !== 'vocab') return orig;
    return sortedVocab[vocabCursor++].item;
  });

  // Count vocab items per packId
  const vocabPackCounts = new Map<string, number>();
  for (const entry of sortedVocab) {
    const pid = entry.item.packId;
    vocabPackCounts.set(pid, (vocabPackCounts.get(pid) ?? 0) + 1);
  }

  // Keep non-vocab packs intact
  const nonVocabPacks = packs.filter((p) => p.skill !== 'vocab');

  // Keep any custom vocab packs that still own items (and are not canonical packs)
  const existingVocabPackMap = new Map<string, StudyPackMeta>();
  for (const p of packs) {
    if (p.skill === 'vocab') {
      existingVocabPackMap.set(p.id, p);
    }
  }

  const canonicalVocabPacks: StudyPackMeta[] = [];
  for (const bp of Object.values(PACKS).sort((a, b) => a.order - b.order)) {
    const count = vocabPackCounts.get(bp.id) ?? 0;
    if (count > 0) {
      const existing = existingVocabPackMap.get(bp.id);
      canonicalVocabPacks.push({
        id: bp.id,
        name: bp.name,
        skill: 'vocab',
        topic: bp.topic,
        itemCount: count,
        createdAt: existing?.createdAt ?? nowIso,
        source: existing?.source ?? 'starter',
      });
    }
  }

  const customVocabPacks: StudyPackMeta[] = [];
  for (const p of packs) {
    if (p.skill !== 'vocab') continue;
    if (CANONICAL_PACK_BY_ID.has(p.id)) continue;
    const count = vocabPackCounts.get(p.id) ?? 0;
    if (count > 0) {
      customVocabPacks.push(
        p.itemCount === count ? p : { ...p, itemCount: count }
      );
    }
  }

  const nextPacks = [...canonicalVocabPacks, ...customVocabPacks, ...nonVocabPacks];

  // Detect whether packs actually changed
  const prevVocabPacks = packs.filter((p) => p.skill === 'vocab');
  const nextVocabPacks = [...canonicalVocabPacks, ...customVocabPacks];
  const packsChanged =
    prevVocabPacks.length !== nextVocabPacks.length ||
    prevVocabPacks.some((p, i) => {
      const np = nextVocabPacks[i];
      return !np || p.id !== np.id || p.name !== np.name || p.itemCount !== np.itemCount || p.topic !== np.topic;
    });

  const changed = updatedItems > 0 || vocabOrderChanged || packsChanged;

  return {
    items: changed ? nextItems : items,
    packs: changed ? nextPacks : packs,
    changed,
    stats: {
      beforeTopics: beforeTopicsSet.size,
      afterTopics: afterTopicsSet.size,
      updatedItems,
      vocabCount,
    },
  };
}
