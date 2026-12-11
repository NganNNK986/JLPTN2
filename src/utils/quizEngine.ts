import {
  QuizMode,
  ReadingPassage,
  StarOrderQuestion,
  StudyItem,
} from '../types/jlpt';

export interface MeaningQuizQuestion {
  kind: 'meaning';
  id: string;
  item: StudyItem;
  promptMode: 'term_to_meaning' | 'term_to_reading';
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface FillBlankQuizQuestion {
  kind: 'fill_blank';
  id: string;
  item: StudyItem;
  sentenceWithBlank: string;
  translationVi: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StarOrderQuizQuestion {
  kind: 'star_order';
  id: string;
  source: StarOrderQuestion;
  /** Scrambled option labels [A, B, C, D] */
  shuffledOptions: string[];
}

export interface ReadingQuizQuestion {
  kind: 'reading';
  id: string;
  passage: ReadingPassage;
}

export type QuizQuestion =
  | MeaningQuizQuestion
  | FillBlankQuizQuestion
  | StarOrderQuizQuestion
  | ReadingQuizQuestion;

/**
 * Deterministic Fisher-Yates shuffle when seed is supplied, or Math.random otherwise.
 */
export function shuffleArray<T>(list: readonly T[], seed?: number): T[] {
  const arr = list.slice();
  let state = seed ?? Math.floor(Math.random() * 2_147_483_647);
  const nextRand = () => {
    if (seed === undefined) return Math.random();
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildMeaningQuestion(
  target: StudyItem,
  pool: StudyItem[],
  seed?: number
): MeaningQuizQuestion {
  const askReading =
    target.skill === 'kanji' &&
    target.reading &&
    target.reading !== target.term &&
    ((seed ?? target.id.length) % 2 === 1);

  const sameSkillPool = pool.filter(
    (it) => it.id !== target.id && it.skill === target.skill
  );
  const fallbackPool = pool.filter((it) => it.id !== target.id);
  const sourcePool = sameSkillPool.length >= 3 ? sameSkillPool : fallbackPool;

  const correctValue = askReading ? target.reading : target.meaning;
  const distractorCandidates = shuffleArray(sourcePool, seed)
    .map((it) => (askReading ? it.reading : it.meaning))
    .filter((v) => v && v !== correctValue);

  const uniqueDistractors: string[] = [];
  for (const cand of distractorCandidates) {
    if (!uniqueDistractors.includes(cand)) {
      uniqueDistractors.push(cand);
    }
    if (uniqueDistractors.length === 3) break;
  }

  while (uniqueDistractors.length < 3) {
    uniqueDistractors.push(
      askReading ? `よみかた${uniqueDistractors.length + 1}` : `Nghĩa khác ${uniqueDistractors.length + 1}`
    );
  }

  const options = shuffleArray([correctValue, ...uniqueDistractors], seed);
  const correctIndex = options.indexOf(correctValue);

  const hanVietPart =
    target.hanViet && target.hanViet !== '—' ? ` · Hán Việt: ${target.hanViet}` : '';
  const tipPart = target.distinctionTip?.trim() ? ` ${target.distinctionTip.trim()}` : '';

  return {
    kind: 'meaning',
    id: `q-mean-${target.id}`,
    item: target,
    promptMode: askReading ? 'term_to_reading' : 'term_to_meaning',
    options,
    correctIndex,
    explanation: `${target.term}（${target.reading}${hanVietPart}）nghĩa là "${target.meaning}".${tipPart}`,
  };
}

function buildFillBlankQuestion(
  target: StudyItem,
  pool: StudyItem[],
  seed?: number
): FillBlankQuizQuestion | null {
  let sentenceWithBlank = target.blankSentence ?? '';
  let answer = target.blankAnswer ?? '';

  if (!sentenceWithBlank) {
    const cleanTerm = target.term.replace(/^[〜～]/, '').trim();
    if (cleanTerm && target.exampleJp && target.exampleJp.includes(cleanTerm)) {
      sentenceWithBlank = target.exampleJp.replace(cleanTerm, '（　　）');
      answer = cleanTerm;
    } else {
      return null;
    }
  }

  if (!answer) {
    answer = target.term.replace(/^[〜～]/, '').trim();
  }

  const distractors: string[] = [];
  if (target.blankDistractors && target.blankDistractors.length >= 3) {
    for (const d of target.blankDistractors) {
      if (d && d !== answer && !distractors.includes(d)) {
        distractors.push(d);
      }
      if (distractors.length === 3) break;
    }
  }

  if (distractors.length < 3) {
    const sameSkill = shuffleArray(
      pool.filter((it) => it.id !== target.id && it.skill === target.skill),
      seed
    );
    for (const cand of sameSkill) {
      const val = (cand.blankAnswer || cand.term).replace(/^[〜～]/, '').trim();
      if (val && val !== answer && !distractors.includes(val)) {
        distractors.push(val);
      }
      if (distractors.length === 3) break;
    }
  }

  if (distractors.length < 3) return null;

  const options = shuffleArray([answer, ...distractors], seed);
  const tipPart = target.distinctionTip?.trim() ? ` ${target.distinctionTip.trim()}` : '';
  return {
    kind: 'fill_blank',
    id: `q-blank-${target.id}`,
    item: target,
    sentenceWithBlank,
    translationVi: target.exampleVi,
    options,
    correctIndex: options.indexOf(answer),
    explanation: `Đáp án đúng là 「${answer}」 (${target.reading} — ${target.meaning}).${tipPart}`,
  };
}

export function evaluateStarOrderAnswer(
  question: StarOrderQuestion,
  placedSegments: (string | null)[]
): {
  isComplete: boolean;
  isStarCorrect: boolean;
  isFullOrderCorrect: boolean;
  expectedStarSegment: string;
  userStarSegment: string | null;
} {
  const isComplete =
    placedSegments.length === 4 && placedSegments.every((seg) => seg !== null && seg !== '');
  const expectedStarSegment = question.correctSegments[question.starIndex];
  const userStarSegment = placedSegments[question.starIndex] ?? null;
  const isStarCorrect = isComplete && userStarSegment === expectedStarSegment;
  const isFullOrderCorrect =
    isComplete &&
    question.correctSegments.every((seg, idx) => placedSegments[idx] === seg);

  return {
    isComplete,
    isStarCorrect,
    isFullOrderCorrect,
    expectedStarSegment,
    userStarSegment,
  };
}

export function generateQuizSession(params: {
  mode: QuizMode;
  items: StudyItem[];
  starQuestions: StarOrderQuestion[];
  readingPassages: ReadingPassage[];
  count?: number;
  seed?: number;
  topic?: string;
}): QuizQuestion[] {
  const { mode, items, starQuestions, readingPassages, count = 8, seed, topic } = params;
  const scopedItems =
    topic && topic !== 'all' ? items.filter((it) => it.topic === topic) : items;

  if (mode === 'meaning') {
    const selected = shuffleArray(scopedItems, seed).slice(0, count);
    return selected.map((it, i) =>
      buildMeaningQuestion(it, items, seed !== undefined ? seed + i : undefined)
    );
  }

  if (mode === 'fill_blank') {
    const candidates = shuffleArray(scopedItems, seed);
    const out: FillBlankQuizQuestion[] = [];
    for (let i = 0; i < candidates.length && out.length < count; i++) {
      const q = buildFillBlankQuestion(
        candidates[i],
        items,
        seed !== undefined ? seed + i : undefined
      );
      if (q) out.push(q);
    }
    return out;
  }

  if (mode === 'star_order') {
    return shuffleArray(starQuestions, seed)
      .slice(0, count)
      .map((sq, i) => {
        let shuffled = shuffleArray(sq.correctSegments, seed !== undefined ? seed + i + 7 : undefined);
        // Ensure shuffled order differs from exact correct order when possible
        if (shuffled.every((s, idx) => s === sq.correctSegments[idx])) {
          shuffled = [shuffled[1], shuffled[3], shuffled[0], shuffled[2]];
        }
        return {
          kind: 'star_order',
          id: `q-star-${sq.id}`,
          source: sq,
          shuffledOptions: shuffled,
        };
      });
  }

  if (mode === 'reading') {
    return shuffleArray(readingPassages, seed)
      .slice(0, Math.min(count, readingPassages.length))
      .map((passage) => ({
        kind: 'reading',
        id: `q-read-${passage.id}`,
        passage,
      }));
  }

  // mode === 'mixed': Authentic JLPT N2 mini-mock combining all 4 formats
  const meaningPart = generateQuizSession({
    mode: 'meaning',
    items,
    starQuestions,
    readingPassages,
    count: 3,
    seed: seed !== undefined ? seed + 1 : undefined,
  });
  const blankPart = generateQuizSession({
    mode: 'fill_blank',
    items,
    starQuestions,
    readingPassages,
    count: 2,
    seed: seed !== undefined ? seed + 11 : undefined,
  });
  const starPart = generateQuizSession({
    mode: 'star_order',
    items,
    starQuestions,
    readingPassages,
    count: 2,
    seed: seed !== undefined ? seed + 21 : undefined,
  });
  const readingPart = generateQuizSession({
    mode: 'reading',
    items,
    starQuestions,
    readingPassages,
    count: 1,
    seed: seed !== undefined ? seed + 31 : undefined,
  });

  return [...meaningPart, ...blankPart, ...starPart, ...readingPart];
}
