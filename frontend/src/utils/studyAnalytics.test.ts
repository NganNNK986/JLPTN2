import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePackProgress,
  computeRecentActivity,
  getAdaptiveTermSizeClass,
  previewNextIntervals,
  shuffleIds,
} from './studyAnalytics';
import { createInitialSrs } from './srs';
import { DailyReviewLog, ReadingPassage, StudyItem, StudyPackMeta } from '../types/jlpt';

function makeStudyItem(overrides: Partial<StudyItem>): StudyItem {
  return {
    id: overrides.id ?? 'it-1',
    skill: overrides.skill ?? 'vocab',
    topic: overrides.topic ?? 'Chủ đề 01 · Gia đình',
    packId: overrides.packId ?? 'p-vocab',
    term: overrides.term ?? '一家',
    reading: overrides.reading ?? 'いっか',
    hanViet: overrides.hanViet ?? 'NHẤT GIA',
    meaning: overrides.meaning ?? 'Cả gia đình',
    exampleJp: '',
    exampleVi: '',
    distinctionTip: '',
    createdAt: '2026-12-11T00:00:00.000Z',
    source: 'starter',
    srs: overrides.srs ?? createInitialSrs(),
  };
}

test('computePackProgress computes mastered, weak, due, and percent across study and reading packs', () => {
  const packs: StudyPackMeta[] = [
    { id: 'p-vocab', name: 'Vocab', skill: 'vocab', topic: 'T', itemCount: 3, createdAt: '2026-12-11', source: 'starter' },
    { id: 'p-read', name: 'Read', skill: 'reading', topic: 'R', itemCount: 2, createdAt: '2026-12-11', source: 'starter' },
  ];
  const items: StudyItem[] = [
    makeStudyItem({ id: '1', packId: 'p-vocab', srs: { ...createInitialSrs(), status: 'mastered', nextReviewAt: '2026-12-20' } }),
    makeStudyItem({ id: '2', packId: 'p-vocab', srs: { ...createInitialSrs(), status: 'hard', nextReviewAt: '2026-12-11' } }),
    makeStudyItem({ id: '3', packId: 'p-vocab', srs: { ...createInitialSrs(), status: 'new' } }),
  ];
  const readings: ReadingPassage[] = [
    {
      id: 'r1', topic: 'R', packId: 'p-read', titleJp: 'T1', titleVi: 'V1', passageJp: 'P', passageVi: 'PV',
      questionJp: 'Q', questionVi: 'QV', options: ['a', 'b', 'c', 'd'], correctIndex: 0, explanation: 'E',
      keyVocab: [], completed: true, lastCorrect: true, createdAt: '2026-12-11', source: 'starter',
    },
    {
      id: 'r2', topic: 'R', packId: 'p-read', titleJp: 'T2', titleVi: 'V2', passageJp: 'P', passageVi: 'PV',
      questionJp: 'Q', questionVi: 'QV', options: ['a', 'b', 'c', 'd'], correctIndex: 1, explanation: 'E',
      keyVocab: [], completed: false, createdAt: '2026-12-11', source: 'starter',
    },
  ];

  const stats = computePackProgress(packs, items, readings, '2026-12-11');
  const vocabStat = stats.get('p-vocab');
  assert.ok(vocabStat);
  assert.equal(vocabStat.total, 3);
  assert.equal(vocabStat.mastered, 1);
  assert.equal(vocabStat.weak, 1);
  assert.equal(vocabStat.due, 2);
  assert.equal(vocabStat.percent, 33);

  const readStat = stats.get('p-read');
  assert.ok(readStat);
  assert.equal(readStat.total, 2);
  assert.equal(readStat.mastered, 1);
  assert.equal(readStat.due, 1);
  assert.equal(readStat.percent, 50);
});

test('computeRecentActivity generates exact 14-day series with intensity levels and quiz accuracy', () => {
  const logs: DailyReviewLog[] = [
    { date: '2026-12-11', reviewedCount: 45, masteredCount: 20, quizCorrect: 6, quizTotal: 8 },
    { date: '2026-12-09', reviewedCount: 12, masteredCount: 5, quizCorrect: 2, quizTotal: 2 },
  ];
  const summary = computeRecentActivity(logs, 14, '2026-12-11');
  assert.equal(summary.days.length, 14);
  assert.equal(summary.activeDays, 2);
  assert.equal(summary.totalReviewed, 57);
  assert.equal(summary.totalQuiz, 10);
  assert.equal(summary.quizAccuracy, 80);

  const todayPoint = summary.days[summary.days.length - 1];
  assert.equal(todayPoint.isToday, true);
  assert.equal(todayPoint.level, 4);
  assert.equal(todayPoint.label, '11/12');
});

test('previewNextIntervals and getAdaptiveTermSizeClass return accurate dynamic labels and tiers', () => {
  const fresh = makeStudyItem({ term: '把握' });
  const freshIntervals = previewNextIntervals(fresh, '2026-12-11');
  assert.equal(freshIntervals.forgot, 'Ôn lại ngay');
  assert.equal(freshIntervals.hard, 'Sau 1 ngày');
  assert.equal(freshIntervals.mastered, 'Sau 4 ngày');

  const experienced = makeStudyItem({
    srs: { ...createInitialSrs(), status: 'mastered', repetitions: 1, intervalDays: 4 },
  });
  assert.equal(previewNextIntervals(experienced, '2026-12-11').mastered, 'Sau 10 ngày');

  assert.ok(getAdaptiveTermSizeClass('把握').includes('text-5xl'));
  assert.ok(getAdaptiveTermSizeClass('〜てからでないと・〜に限って・〜からといって').includes('text-xl'));

  const shuffled = shuffleIds(['a', 'b', 'c', 'd', 'e'], 42);
  assert.equal(shuffled.length, 5);
  assert.deepEqual(shuffled.slice().sort(), ['a', 'b', 'c', 'd', 'e']);
});
