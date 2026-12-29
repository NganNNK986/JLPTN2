import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySrsReview,
  computeDailyPaceNeeded,
  computeSkillProgress,
  computeStudyStreak,
  createInitialSrs,
  daysUntilExam,
  isItemDueForReview,
} from './srs';
import { createStarterAppState } from '../data/starterDeck';

test('applySrsReview transitions forgot, hard, and mastered intervals accurately', () => {
  const initial = createInitialSrs();

  const mastered1 = applySrsReview(initial, 'mastered', '2026-12-08');
  assert.equal(mastered1.status, 'mastered');
  assert.equal(mastered1.intervalDays, 4);
  assert.equal(mastered1.nextReviewAt, '2026-12-12');
  assert.equal(mastered1.repetitions, 1);

  const mastered2 = applySrsReview(mastered1, 'mastered', '2026-12-12');
  assert.equal(mastered2.intervalDays, 10);
  assert.equal(mastered2.nextReviewAt, '2026-12-22');

  const hard = applySrsReview(mastered1, 'hard', '2026-12-12');
  assert.equal(hard.status, 'hard');
  assert.ok(hard.intervalDays >= 2);

  const forgot = applySrsReview(mastered2, 'forgot', '2026-12-22');
  assert.equal(forgot.status, 'forgot');
  assert.equal(forgot.intervalDays, 0);
  assert.equal(forgot.repetitions, 0);
  assert.equal(forgot.lapses, 1);
  assert.equal(forgot.nextReviewAt, '2026-12-22');
});

test('computeSkillProgress tracks official JLPT N2 targets (1000 / 6000 / 200)', () => {
  const state = createStarterAppState();
  state.items[0].srs = applySrsReview(state.items[0].srs, 'mastered', '2026-12-08');

  const progress = computeSkillProgress(state.items, '2026-12-08');
  assert.equal(progress.kanji.target, 1000);
  assert.equal(progress.vocab.target, 6000);
  assert.equal(progress.grammar.target, 200);
  assert.equal(progress.kanji.mastered, 1);
  assert.equal(isItemDueForReview(state.items[0], '2026-12-08'), false);
  assert.equal(isItemDueForReview(state.items[0], '2026-12-12'), true);
});

test('daysUntilExam and daily pace calculation handle target dates', () => {
  assert.equal(daysUntilExam('2027-07-04', '2026-12-08'), 208);
  assert.equal(daysUntilExam('2026-12-01', '2026-12-08'), 0);

  const state = createStarterAppState();
  const pace = computeDailyPaceNeeded(state.items, 100);
  assert.equal(pace.kanjiPerDay, 10);
  assert.equal(pace.vocabPerDay, 60);
  assert.equal(pace.grammarPerDay, 2);
});

test('computeStudyStreak counts consecutive review days', () => {
  const streak = computeStudyStreak(
    [
      { date: '2026-12-06', reviewedCount: 10, masteredCount: 5, quizCorrect: 0, quizTotal: 0 },
      { date: '2026-12-07', reviewedCount: 15, masteredCount: 8, quizCorrect: 0, quizTotal: 0 },
      { date: '2026-12-08', reviewedCount: 4, masteredCount: 2, quizCorrect: 0, quizTotal: 0 },
    ],
    '2026-12-08'
  );
  assert.equal(streak, 3);
});
