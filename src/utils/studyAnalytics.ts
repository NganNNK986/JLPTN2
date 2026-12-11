import {
  DailyReviewLog,
  ReadingPassage,
  StudyItem,
  StudyPackMeta,
} from '../types/jlpt';
import { addDaysISO, applySrsReview, formatDateISO, isItemDueForReview } from './srs';

export interface PackProgressStats {
  packId: string;
  total: number;
  mastered: number;
  weak: number;
  due: number;
  percent: number;
}

export interface ActivityDayPoint {
  date: string;
  label: string;
  reviewed: number;
  mastered: number;
  quizTotal: number;
  quizCorrect: number;
  totalActivity: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

export interface RecentActivitySummary {
  days: ActivityDayPoint[];
  totalReviewed: number;
  totalQuiz: number;
  quizAccuracy: number | null;
  activeDays: number;
}

/**
 * Computes mastery, weak-card, and due counts for every study pack in a single linear pass.
 */
export function computePackProgress(
  packs: StudyPackMeta[],
  items: StudyItem[],
  readingPassages: ReadingPassage[],
  todayISO: string = formatDateISO(new Date())
): Map<string, PackProgressStats> {
  const map = new Map<string, PackProgressStats>();
  for (const p of packs) {
    map.set(p.id, {
      packId: p.id,
      total: 0,
      mastered: 0,
      weak: 0,
      due: 0,
      percent: 0,
    });
  }

  for (const item of items) {
    const entry = map.get(item.packId);
    if (!entry) continue;
    entry.total++;
    if (item.srs.status === 'mastered') entry.mastered++;
    if (item.srs.status === 'forgot' || item.srs.status === 'hard') entry.weak++;
    if (isItemDueForReview(item, todayISO)) entry.due++;
  }

  for (const reading of readingPassages) {
    const entry = map.get(reading.packId);
    if (!entry) continue;
    entry.total++;
    if (reading.completed) {
      entry.mastered++;
    } else {
      entry.due++;
    }
    if (reading.completed && reading.lastCorrect === false) {
      entry.weak++;
    }
  }

  for (const entry of map.values()) {
    entry.percent =
      entry.total > 0 ? Math.min(100, Math.round((entry.mastered / entry.total) * 100)) : 0;
  }

  return map;
}

/**
 * Builds a contiguous N-day study activity timeline ending at `todayISO`.
 */
export function computeRecentActivity(
  logs: DailyReviewLog[],
  daysCount: number = 14,
  todayISO: string = formatDateISO(new Date())
): RecentActivitySummary {
  const safeDays = Math.max(1, Math.min(60, daysCount));
  const byDate = new Map<string, DailyReviewLog>();
  for (const log of logs) {
    byDate.set(log.date, log);
  }

  const days: ActivityDayPoint[] = [];
  let totalReviewed = 0;
  let totalQuiz = 0;
  let totalQuizCorrect = 0;
  let activeDays = 0;

  for (let offset = safeDays - 1; offset >= 0; offset--) {
    const date = addDaysISO(todayISO, -offset);
    const log = byDate.get(date);
    const reviewed = log?.reviewedCount ?? 0;
    const mastered = log?.masteredCount ?? 0;
    const quizTotal = log?.quizTotal ?? 0;
    const quizCorrect = log?.quizCorrect ?? 0;
    const totalActivity = reviewed + quizTotal;

    totalReviewed += reviewed;
    totalQuiz += quizTotal;
    totalQuizCorrect += quizCorrect;
    if (totalActivity > 0) activeDays++;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (totalActivity >= 40) level = 4;
    else if (totalActivity >= 20) level = 3;
    else if (totalActivity >= 8) level = 2;
    else if (totalActivity > 0) level = 1;

    const [, m, d] = date.split('-');
    days.push({
      date,
      label: `${d}/${m}`,
      reviewed,
      mastered,
      quizTotal,
      quizCorrect,
      totalActivity,
      level,
      isToday: date === todayISO,
    });
  }

  return {
    days,
    totalReviewed,
    totalQuiz,
    quizAccuracy: totalQuiz > 0 ? Math.round((totalQuizCorrect / totalQuiz) * 100) : null,
    activeDays,
  };
}

/**
 * Computes human-readable next review intervals for the 3 SRS grading actions on a given card.
 */
export function previewNextIntervals(
  item: StudyItem,
  todayISO: string = formatDateISO(new Date())
): { forgot: string; hard: string; mastered: string } {
  const hardNext = applySrsReview(item.srs, 'hard', todayISO);
  const masteredNext = applySrsReview(item.srs, 'mastered', todayISO);
  return {
    forgot: 'Ôn lại ngay',
    hard: `Sau ${hardNext.intervalDays} ngày`,
    mastered: `Sau ${masteredNext.intervalDays} ngày`,
  };
}

/**
 * Returns balanced Japanese typography classes so short Kanji appear large & iconic
 * while long multi-clause N2 grammar patterns wrap cleanly without overwhelming the card.
 */
export function getAdaptiveTermSizeClass(term: string): string {
  const len = term.trim().length;
  if (len <= 4) return 'text-5xl sm:text-6xl leading-tight';
  if (len <= 10) return 'text-3xl sm:text-5xl leading-tight';
  if (len <= 20) return 'text-2xl sm:text-3xl leading-snug';
  return 'text-xl sm:text-2xl leading-relaxed';
}

/**
 * Deterministic Fisher-Yates shuffle returning a new array.
 */
export function shuffleIds<T>(list: readonly T[], seed?: number): T[] {
  const arr = list.slice();
  let state = seed ?? Date.now();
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
