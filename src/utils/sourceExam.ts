import {
  GeneratedSourceExam,
  ReadingPassage,
  SourceCitation,
  SourceExamFocus,
  SourceExamInputType,
  StarOrderQuestion,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from '../types/jlpt';
import { createInitialSrs } from './srs';
import {
  FillBlankQuizQuestion,
  MeaningQuizQuestion,
  QuizQuestion,
  ReadingQuizQuestion,
  StarOrderQuizQuestion,
  shuffleArray,
} from './quizEngine';

export const ALLOWED_SOURCE_FILE_MIMES = [
  'text/plain',
  'text/markdown',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const MAX_SOURCE_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

export interface SourcePreset {
  id: string;
  category: 'news' | 'past_exam';
  label: string;
  query: string;
  description: string;
  recommendedFocus: SourceExamFocus;
}

export const SOURCE_SEARCH_PRESETS: SourcePreset[] = [
  {
    id: 'news_nhk_society',
    category: 'news',
    label: 'Báo Nhật NHK: Xã hội, Dân số & Đời sống',
    query: 'NHK ニュース 社会 少子化 働き方 2025 2026',
    description: 'Trích xu hướng tin tức xã hội Nhật Bản thành bài đọc hiểu & từ vựng báo chí N2',
    recommendedFocus: 'full_n2',
  },
  {
    id: 'news_tech_work',
    category: 'news',
    label: 'Báo Kinh tế & Công nghệ: AI, Doanh nghiệp Nhật',
    query: '日本経済新聞 企業 AI 人手不足 働き方改革',
    description: 'Bài báo về chuyển đổi số, thiếu nhân lực và môi trường công sở chuẩn đề N2',
    recommendedFocus: 'reading_heavy',
  },
  {
    id: 'news_environment',
    category: 'news',
    label: 'Báo Môi trường, Khí hậu & Đô thị Nhật Bản',
    query: 'NHK ニュース 環境 再生可能エネルギー 防災',
    description: 'Chủ đề tần suất cực cao trong Mondai 10–12 Đọc hiểu JLPT N2',
    recommendedFocus: 'full_n2',
  },
  {
    id: 'past_n2_grammar_recent',
    category: 'past_exam',
    label: 'Đề thi cũ JLPT N2 (2021–2025): Mondai 7 & 8 Dấu sao ★',
    query: 'JLPT N2 過去問 2021 2022 2023 2024 2025 文法 並べ替え 問題',
    description: 'Tổng hợp mẫu câu dễ bẫy trong đề thật các năm gần đây thành bài điền khuyết & ★',
    recommendedFocus: 'grammar_star',
  },
  {
    id: 'past_n2_vocab_kanji',
    category: 'past_exam',
    label: 'Đề thi cũ JLPT N2: Từ vựng, Phó từ & Kanji hay nhầm',
    query: 'JLPT N2 過去問 文字 語彙 漢字 読み 類義語 用法',
    description: 'Tái hiện dạng bài đọc Kanji, từ đồng nghĩa và cách dùng từ (用法) như đề thật',
    recommendedFocus: 'vocab_kanji',
  },
  {
    id: 'past_n2_dokkai',
    category: 'past_exam',
    label: 'Đề thi cũ JLPT N2: Đọc hiểu Thông báo & Nghị luận (Mondai 10–11)',
    query: 'JLPT N2 過去問 読解 短文 中文 筆者の主張 知らせ',
    description: 'Luyện kỹ năng xác định ý tác giả và thông báo công sở theo cấu trúc đề thi cũ',
    recommendedFocus: 'reading_heavy',
  },
];

export interface SampleSourceMaterial {
  id: string;
  label: string;
  sourceLabel: string;
  focus: SourceExamFocus;
  text: string;
}

export const SAMPLE_SOURCE_TEXTS: SampleSourceMaterial[] = [
  {
    id: 'sample_news_remote',
    label: 'Mẫu báo Nhật: Làm việc từ xa & Gắn kết nhân sự',
    sourceLabel: 'Bài báo mẫu: リモートワークと職場のコミュニケーション',
    focus: 'full_n2',
    text: `近年、多くの企業でリモートワークが定着する一方で、社員同士の雑談が減少し、業務上の相談がしにくくなったという課題が指摘されている。調査によると、在宅勤務を週3日以上行う社員の約6割が「同僚との連携に不安を感じることがある」と回答した。これを受け、一部の企業では出社日を設けて対面での会議を増やすほか、オンライン上でも気軽に意見交換ができる仕組みを導入し始めている。柔軟な働き方を維持しつつ、組織としての一体感をいかに保つかが今後の鍵となりそうだ。`,
  },
  {
    id: 'sample_past_exam_notice',
    label: 'Mẫu đề thi cũ N2: Thông báo đổi lịch & Ngữ pháp',
    sourceLabel: 'Đề thi cũ mẫu JLPT N2: 社内研修および文法問題',
    focus: 'grammar_star',
    text: `【社内通知】来月15日に予定されていた新入社員向け情報セキュリティ研修は、講師の急病に伴い、日程を22日（木）午後2時に変更することとなりました。すでに参加登録を済ませた方は、改めて申し込む必要はありませんが、変更後の日程で都合がつかない場合に限り、今週金曜日までに人事部へご連絡ください。なお、当日の配布資料につきましては、研修開始の1時間前までに社内ポータルに掲載いたしますので、各自ダウンロードのうえご出席願います。`,
  },
];

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv6 unique-local (fc00::/7) or link-local (fe80::/10)
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(host) && host.includes(':')) {
    return true;
  }

  // IPv4 numeric check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  return false;
}

/**
 * Validates that a user-provided article URL is a safe, public HTTP(S) URL.
 */
export function validatePublicArticleUrl(raw: string): {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Vui lòng nhập đường link (URL) bài báo hoặc đề thi.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'Đường link quá dài. Vui lòng kiểm tra lại URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Đường link không hợp lệ. Vui lòng nhập URL đầy đủ bắt đầu bằng https://',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Chỉ hỗ trợ liên kết web http:// hoặc https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Không hỗ trợ URL chứa thông tin đăng nhập.',
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.') || isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Vui lòng nhập đường link bài báo công khai (không hỗ trợ địa chỉ nội bộ/localhost).',
    };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function validateUploadedSourceFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: boolean; normalizedMime?: string; error?: string } {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  let mime = file.type;
  if (!mime) {
    if (ext === 'txt') mime = 'text/plain';
    else if (ext === 'md') mime = 'text/markdown';
    else if (ext === 'pdf') mime = 'application/pdf';
    else if (ext === 'png') mime = 'image/png';
    else if (ext === 'jpg' || ext === 'jpeg') mime = 'image/jpeg';
    else if (ext === 'webp') mime = 'image/webp';
  }

  if (!(ALLOWED_SOURCE_FILE_MIMES as readonly string[]).includes(mime)) {
    return {
      ok: false,
      error: 'Định dạng tệp chưa hỗ trợ. Vui lòng chọn tệp .TXT, .MD, .PDF hoặc ảnh PNG/JPG/WEBP.',
    };
  }

  if (file.size <= 0) {
    return { ok: false, error: 'Tệp tải lên đang bị trống.' };
  }

  if (file.size > MAX_SOURCE_FILE_BYTES) {
    return {
      ok: false,
      error: 'Tệp vượt quá giới hạn 4 MB. Vui lòng nén nhỏ hơn hoặc dán văn bản trực tiếp.',
    };
  }

  return { ok: true, normalizedMime: mime };
}

export function sanitizeCitations(raw: unknown): SourceCitation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SourceCitation[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawUri = typeof rec.uri === 'string' ? rec.uri.trim() : '';
    const check = validatePublicArticleUrl(rawUri);
    if (!check.ok || !check.normalizedUrl) continue;
    if (seen.has(check.normalizedUrl)) continue;
    seen.add(check.normalizedUrl);

    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 140)
        : new URL(check.normalizedUrl).hostname;
    out.push({ title, uri: check.normalizedUrl });
  }

  return out;
}

export interface NormalizedSourceExamResult {
  exam: GeneratedSourceExam;
  items: StudyItem[];
  starQuestions: StarOrderQuestion[];
  passages: ReadingPassage[];
  packs: StudyPackMeta[];
}

export function normalizeSourceExamPayload(
  payload: Record<string, unknown>,
  meta: {
    sourceType: SourceExamInputType;
    sourceLabel: string;
    focus: SourceExamFocus;
    nowIso?: string;
    idPrefix?: string;
  }
): NormalizedSourceExamResult {
  const nowIso = meta.nowIso ?? new Date().toISOString();
  const examId = meta.idPrefix ?? `src-exam-${Date.now()}`;
  const title =
    typeof payload.examTitle === 'string' && payload.examTitle.trim()
      ? payload.examTitle.trim()
      : `Đề luyện tập N2 — ${meta.sourceLabel}`;
  const sourceSummaryVi =
    typeof payload.sourceSummaryVi === 'string' ? payload.sourceSummaryVi.trim() : '';
  const topicLabel = title.slice(0, 80);

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: StudyItem[] = rawItems
    .filter(
      (it): it is Record<string, unknown> =>
        Boolean(it && typeof it === 'object' && (it as Record<string, unknown>).term && (it as Record<string, unknown>).meaning)
    )
    .map((it, idx) => {
      const rawSkill = String(it.skill ?? 'vocab').toLowerCase();
      const skill: StudySkillType =
        rawSkill === 'kanji' || rawSkill === 'grammar' ? rawSkill : 'vocab';
      const term = String(it.term).trim();
      const blankDistractors = Array.isArray(it.blankDistractors)
        ? (it.blankDistractors as unknown[]).map((d) => String(d).trim()).filter(Boolean)
        : undefined;

      return {
        id: `${examId}-i-${idx}`,
        skill,
        topic: topicLabel,
        packId: `${examId}-pack`,
        term,
        reading: String(it.reading || term).trim(),
        hanViet: String(it.hanViet || '—').trim(),
        meaning: String(it.meaning).trim(),
        exampleJp: String(it.exampleJp || '').trim(),
        exampleReading: it.exampleReading ? String(it.exampleReading).trim() : undefined,
        exampleVi: String(it.exampleVi || '').trim(),
        distinctionTip: String(it.distinctionTip || '').trim(),
        blankSentence: it.blankSentence ? String(it.blankSentence).trim() : undefined,
        blankAnswer: it.blankAnswer ? String(it.blankAnswer).trim() : undefined,
        blankDistractors: blankDistractors && blankDistractors.length > 0 ? blankDistractors : undefined,
        createdAt: nowIso,
        source: 'gemini',
        srs: createInitialSrs(),
      };
    });

  const rawStars = Array.isArray(payload.starQuestions) ? payload.starQuestions : [];
  const starQuestions: StarOrderQuestion[] = rawStars
    .filter(
      (sq): sq is Record<string, unknown> =>
        Boolean(
          sq &&
            typeof sq === 'object' &&
            Array.isArray((sq as Record<string, unknown>).correctSegments) &&
            ((sq as Record<string, unknown>).correctSegments as unknown[]).length === 4
        )
    )
    .map((sq, idx) => {
      const segs = sq.correctSegments as unknown[];
      return {
        id: `${examId}-s-${idx}`,
        topic: topicLabel,
        packId: `${examId}-pack`,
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
        grammarPoint: String(sq.grammarPoint || topicLabel),
        source: 'gemini',
      };
    });

  const rawPassages = Array.isArray(payload.passages) ? payload.passages : [];
  const passages: ReadingPassage[] = rawPassages
    .filter(
      (p): p is Record<string, unknown> =>
        Boolean(
          p &&
            typeof p === 'object' &&
            (p as Record<string, unknown>).passageJp &&
            Array.isArray((p as Record<string, unknown>).options) &&
            ((p as Record<string, unknown>).options as unknown[]).length >= 4
        )
    )
    .map((p, idx) => ({
      id: `${examId}-r-${idx}`,
      topic: topicLabel,
      packId: `${examId}-reading`,
      titleJp: String(p.titleJp || `読解問題 ${idx + 1}`),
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

  const citations = sanitizeCitations(payload.citations);

  const packs: StudyPackMeta[] = [];
  if (items.length > 0) {
    const dominantSkill: StudySkillType =
      meta.focus === 'grammar_star'
        ? 'grammar'
        : items[0].skill;
    packs.push({
      id: `${examId}-pack`,
      name: title,
      skill: dominantSkill,
      topic: sourceSummaryVi || meta.sourceLabel,
      itemCount: items.length,
      createdAt: nowIso,
      source: 'gemini',
    });
  }
  if (passages.length > 0) {
    packs.push({
      id: `${examId}-reading`,
      name: `Đọc hiểu · ${title}`,
      skill: 'reading',
      topic: sourceSummaryVi || meta.sourceLabel,
      itemCount: passages.length,
      createdAt: nowIso,
      source: 'gemini',
    });
  }

  const exam: GeneratedSourceExam = {
    id: examId,
    title,
    sourceType: meta.sourceType,
    sourceLabel: meta.sourceLabel,
    sourceSummaryVi,
    focus: meta.focus,
    citations,
    itemIds: items.map((i) => i.id),
    starQuestionIds: starQuestions.map((s) => s.id),
    readingPassageIds: passages.map((p) => p.id),
    createdAt: nowIso,
  };

  return { exam, items, starQuestions, passages, packs };
}

/**
 * Builds a complete, playable JLPT N2 quiz session exclusively from a GeneratedSourceExam's
 * extracted items (fill-in-the-blank + meaning), star-order questions, and reading passages.
 */
export function buildQuestionsFromSourceExam(
  exam: GeneratedSourceExam,
  allItems: StudyItem[],
  allStarQuestions: StarOrderQuestion[],
  allPassages: ReadingPassage[],
  seed?: number
): QuizQuestion[] {
  const itemById = new Map(allItems.map((it) => [it.id, it]));
  const starById = new Map(allStarQuestions.map((sq) => [sq.id, sq]));
  const passageById = new Map(allPassages.map((p) => [p.id, p]));

  const examItems = exam.itemIds
    .map((id) => itemById.get(id))
    .filter((x): x is StudyItem => Boolean(x));
  const examStars = exam.starQuestionIds
    .map((id) => starById.get(id))
    .filter((x): x is StarOrderQuestion => Boolean(x));
  const examPassages = exam.readingPassageIds
    .map((id) => passageById.get(id))
    .filter((x): x is ReadingPassage => Boolean(x));

  const out: QuizQuestion[] = [];

  // 1. Fill-in-the-blank questions for items that have blankSentence + distractors,
  //    or Meaning MCQ for items without blanks.
  examItems.forEach((item, idx) => {
    const qSeed = seed !== undefined ? seed + idx * 13 : undefined;
    const hasBlank = Boolean(
      item.blankSentence &&
        item.blankAnswer &&
        item.blankDistractors &&
        item.blankDistractors.length >= 3
    );

    if (hasBlank) {
      const answer = item.blankAnswer!;
      const distractors = item.blankDistractors!.filter((d) => d !== answer).slice(0, 3);
      if (distractors.length === 3) {
        const options = shuffleArray([answer, ...distractors], qSeed);
        const q: FillBlankQuizQuestion = {
          kind: 'fill_blank',
          id: `src-blank-${item.id}`,
          item,
          sentenceWithBlank: item.blankSentence!,
          translationVi: item.exampleVi,
          options,
          correctIndex: options.indexOf(answer),
          explanation: `Đáp án đúng là 「${answer}」 (${item.reading} — ${item.meaning}). ${item.distinctionTip}`,
        };
        out.push(q);
        return;
      }
    }

    // Fallback to Meaning MCQ using distractor meanings from examItems or allItems
    const pool = allItems.filter((other) => other.id !== item.id && other.meaning !== item.meaning);
    const distractors = shuffleArray(pool, qSeed)
      .map((p) => p.meaning)
      .filter((m, i, arr) => m && arr.indexOf(m) === i)
      .slice(0, 3);
    while (distractors.length < 3) {
      distractors.push(`Nghĩa khác ${distractors.length + 1}`);
    }
    const options = shuffleArray([item.meaning, ...distractors], qSeed);
    const mq: MeaningQuizQuestion = {
      kind: 'meaning',
      id: `src-mean-${item.id}`,
      item,
      promptMode: 'term_to_meaning',
      options,
      correctIndex: options.indexOf(item.meaning),
      explanation: `${item.term}（${item.reading}）nghĩa là "${item.meaning}". ${item.distinctionTip}`,
    };
    out.push(mq);
  });

  // 2. Star-order questions (Mondai 8)
  examStars.forEach((sq, idx) => {
    const qSeed = seed !== undefined ? seed + 101 + idx * 7 : undefined;
    let shuffled = shuffleArray(sq.correctSegments, qSeed);
    if (shuffled.every((seg, i) => seg === sq.correctSegments[i])) {
      shuffled = [shuffled[1], shuffled[3], shuffled[0], shuffled[2]];
    }
    const stq: StarOrderQuizQuestion = {
      kind: 'star_order',
      id: `src-star-${sq.id}`,
      source: sq,
      shuffledOptions: shuffled,
    };
    out.push(stq);
  });

  // 3. Reading comprehension passages (Dokkai)
  examPassages.forEach((passage) => {
    const rq: ReadingQuizQuestion = {
      kind: 'reading',
      id: `src-read-${passage.id}`,
      passage,
    };
    out.push(rq);
  });

  return out;
}
