import {
  DailyReviewLog,
  N2_TARGETS,
  ReviewRating,
  SrsRecord,
  StudyItem,
  StudySkillType,
} from '../types/jlpt';

export function formatDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysISO(baseDateISO: string, days: number): string {
  const [y, m, d] = baseDateISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return formatDateISO(dt);
}

/**
 * Returns the next official JLPT exam date (first Sunday of July or December)
 * strictly after the provided reference date.
 */
export function getNextDefaultJlptDate(fromDate: Date = new Date()): string {
  const getFirstSunday = (year: number, monthIndex: number): Date => {
    const first = new Date(year, monthIndex, 1);
    const dayOfWeek = first.getDay();
    const offset = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    return new Date(year, monthIndex, 1 + offset);
  };

  const year = fromDate.getFullYear();
  const candidates = [
    getFirstSunday(year, 6), // July
    getFirstSunday(year, 11), // December
    getFirstSunday(year + 1, 6), // Next July
  ];

  const todayMidnight = new Date(
    fromDate.getFullYear(),
    fromDate.getMonth(),
    fromDate.getDate()
  );

  const upcoming = candidates.find((d) => d.getTime() > todayMidnight.getTime());
  return formatDateISO(upcoming ?? candidates[candidates.length - 1]);
}

export function createInitialSrs(): SrsRecord {
  return {
    status: 'new',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
  };
}

/**
 * Pure Spaced Repetition (SM-2 inspired) state transition for JLPT N2 flashcards.
 * - forgot: resets repetitions, increments lapses, schedules immediate review today.
 * - hard: short interval (1 or 2 days), lowers ease slightly, marks as 'hard'.
 * - mastered: expands interval (4d -> 10d -> interval*ease), raises ease, marks 'mastered'.
 */
export function applySrsReview(
  current: SrsRecord,
  rating: ReviewRating,
  todayISO: string = formatDateISO(new Date())
): SrsRecord {
  const ease = current.easeFactor || 2.5;

  if (rating === 'forgot') {
    return {
      status: 'forgot',
      intervalDays: 0,
      easeFactor: Math.max(1.3, Number((ease - 0.2).toFixed(2))),
      repetitions: 0,
      lapses: (current.lapses || 0) + 1,
      lastReviewedAt: todayISO,
      nextReviewAt: todayISO,
    };
  }

  if (rating === 'hard') {
    const nextInterval = current.intervalDays <= 1 ? 1 : Math.max(2, Math.round(current.intervalDays * 1.2));
    return {
      status: 'hard',
      intervalDays: nextInterval,
      easeFactor: Math.max(1.3, Number((ease - 0.1).toFixed(2))),
      repetitions: Math.max(1, current.repetitions),
      lapses: current.lapses || 0,
      lastReviewedAt: todayISO,
      nextReviewAt: addDaysISO(todayISO, nextInterval),
    };
  }

  // rating === 'mastered'
  const nextReps = (current.repetitions || 0) + 1;
  let nextInterval: number;
  if (nextReps === 1) {
    nextInterval = 4;
  } else if (nextReps === 2) {
    nextInterval = 10;
  } else {
    nextInterval = Math.min(180, Math.round(Math.max(10, current.intervalDays) * ease));
  }

  return {
    status: 'mastered',
    intervalDays: nextInterval,
    easeFactor: Math.min(3.0, Number((ease + 0.1).toFixed(2))),
    repetitions: nextReps,
    lapses: current.lapses || 0,
    lastReviewedAt: todayISO,
    nextReviewAt: addDaysISO(todayISO, nextInterval),
  };
}

export function isItemDueForReview(
  item: StudyItem,
  todayISO: string = formatDateISO(new Date())
): boolean {
  if (item.srs.status === 'new' || item.srs.status === 'forgot') {
    return true;
  }
  if (!item.srs.nextReviewAt) {
    return true;
  }
  return item.srs.nextReviewAt <= todayISO;
}

export function daysUntilExam(
  examDateISO: string,
  todayISO: string = formatDateISO(new Date())
): number {
  const [ey, em, ed] = examDateISO.split('-').map(Number);
  const [ty, tm, td] = todayISO.split('-').map(Number);
  if (!ey || !em || !ed || !ty || !tm || !td) return 0;
  const examUtc = Date.UTC(ey, em - 1, ed);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.ceil((examUtc - todayUtc) / 86_400_000));
}

export interface SkillProgressSummary {
  skill: StudySkillType;
  target: number;
  inLibrary: number;
  mastered: number;
  hard: number;
  forgot: number;
  newCount: number;
  dueToday: number;
  percentOfTarget: number;
  percentOfLibrary: number;
}

export function computeSkillProgress(
  items: StudyItem[],
  todayISO: string = formatDateISO(new Date())
): Record<StudySkillType, SkillProgressSummary> {
  const skills: StudySkillType[] = ['kanji', 'vocab', 'grammar'];
  const result = {} as Record<StudySkillType, SkillProgressSummary>;

  for (const skill of skills) {
    const subset = items.filter((item) => item.skill === skill);
    const target = N2_TARGETS[skill];
    let mastered = 0;
    let hard = 0;
    let forgot = 0;
    let newCount = 0;
    let dueToday = 0;

    for (const item of subset) {
      if (item.srs.status === 'mastered') mastered++;
      else if (item.srs.status === 'hard') hard++;
      else if (item.srs.status === 'forgot') forgot++;
      else newCount++;

      if (isItemDueForReview(item, todayISO)) {
        dueToday++;
      }
    }

    result[skill] = {
      skill,
      target,
      inLibrary: subset.length,
      mastered,
      hard,
      forgot,
      newCount,
      dueToday,
      percentOfTarget: Math.min(100, Number(((mastered / target) * 100).toFixed(1))),
      percentOfLibrary:
        subset.length > 0 ? Math.min(100, Math.round((mastered / subset.length) * 100)) : 0,
    };
  }

  return result;
}

export function computeDailyPaceNeeded(
  items: StudyItem[],
  daysLeft: number
): {
  kanjiPerDay: number;
  vocabPerDay: number;
  grammarPerDay: number;
  totalRemaining: number;
} {
  const safeDays = Math.max(1, daysLeft);
  const progress = computeSkillProgress(items);
  const remKanji = Math.max(0, N2_TARGETS.kanji - progress.kanji.mastered);
  const remVocab = Math.max(0, N2_TARGETS.vocab - progress.vocab.mastered);
  const remGrammar = Math.max(0, N2_TARGETS.grammar - progress.grammar.mastered);

  return {
    kanjiPerDay: Math.ceil(remKanji / safeDays),
    vocabPerDay: Math.ceil(remVocab / safeDays),
    grammarPerDay: Math.ceil(remGrammar / safeDays),
    totalRemaining: remKanji + remVocab + remGrammar,
  };
}

export function computeStudyStreak(
  logs: DailyReviewLog[],
  todayISO: string = formatDateISO(new Date())
): number {
  const activeDates = new Set(
    logs.filter((l) => l.reviewedCount > 0 || l.quizTotal > 0).map((l) => l.date)
  );
  if (activeDates.size === 0) return 0;

  let streak = 0;
  let cursor = todayISO;

  // Allow streak to continue if user hasn't reviewed today yet but reviewed yesterday
  if (!activeDates.has(cursor)) {
    cursor = addDaysISO(todayISO, -1);
  }

  while (activeDates.has(cursor)) {
    streak++;
    cursor = addDaysISO(cursor, -1);
  }

  return streak;
}

export function upsertDailyLog(
  logs: DailyReviewLog[],
  todayISO: string,
  delta: Partial<Omit<DailyReviewLog, 'date'>>
): DailyReviewLog[] {
  const idx = logs.findIndex((l) => l.date === todayISO);
  if (idx === -1) {
    return [
      ...logs,
      {
        date: todayISO,
        reviewedCount: delta.reviewedCount ?? 0,
        masteredCount: delta.masteredCount ?? 0,
        quizCorrect: delta.quizCorrect ?? 0,
        quizTotal: delta.quizTotal ?? 0,
      },
    ];
  }
  const existing = logs[idx];
  const updated: DailyReviewLog = {
    date: todayISO,
    reviewedCount: existing.reviewedCount + (delta.reviewedCount ?? 0),
    masteredCount: existing.masteredCount + (delta.masteredCount ?? 0),
    quizCorrect: existing.quizCorrect + (delta.quizCorrect ?? 0),
    quizTotal: existing.quizTotal + (delta.quizTotal ?? 0),
  };
  const next = logs.slice();
  next[idx] = updated;
  return next;
}
