import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStarOrderAnswer, generateQuizSession } from './quizEngine';
import { createStarterAppState } from '../data/starterDeck';

test('generateQuizSession builds all 4 JLPT N2 quiz formats deterministically', () => {
  const state = createStarterAppState();

  const meaningQs = generateQuizSession({
    mode: 'meaning',
    items: state.items,
    starQuestions: state.starQuestions,
    readingPassages: state.readingPassages,
    count: 5,
    seed: 42,
  });
  assert.equal(meaningQs.length, 5);
  assert.equal(meaningQs[0].kind, 'meaning');
  if (meaningQs[0].kind === 'meaning') {
    assert.equal(meaningQs[0].options.length, 4);
  }

  const blankQs = generateQuizSession({
    mode: 'fill_blank',
    items: state.items,
    starQuestions: state.starQuestions,
    readingPassages: state.readingPassages,
    count: 5,
    seed: 42,
  });
  assert.equal(blankQs.length, 5);
  assert.equal(blankQs[0].kind, 'fill_blank');

  const mixedQs = generateQuizSession({
    mode: 'mixed',
    items: state.items,
    starQuestions: state.starQuestions,
    readingPassages: state.readingPassages,
    seed: 42,
  });
  assert.ok(mixedQs.some((q) => q.kind === 'meaning'));
  assert.ok(mixedQs.some((q) => q.kind === 'fill_blank'));
  assert.ok(mixedQs.some((q) => q.kind === 'star_order'));
  assert.ok(mixedQs.some((q) => q.kind === 'reading'));
});

test('evaluateStarOrderAnswer validates ★ position and full sentence order', () => {
  const state = createStarterAppState();
  const starQ = state.starQuestions[0];

  const exact = evaluateStarOrderAnswer(starQ, [...starQ.correctSegments]);
  assert.equal(exact.isComplete, true);
  assert.equal(exact.isStarCorrect, true);
  assert.equal(exact.isFullOrderCorrect, true);

  const partial = evaluateStarOrderAnswer(starQ, [
    starQ.correctSegments[1],
    starQ.correctSegments[0],
    starQ.correctSegments[2],
    starQ.correctSegments[3],
  ]);
  assert.equal(partial.isStarCorrect, true);
  assert.equal(partial.isFullOrderCorrect, false);

  const incomplete = evaluateStarOrderAnswer(starQ, [starQ.correctSegments[0], null, null, null]);
  assert.equal(incomplete.isComplete, false);
  assert.equal(incomplete.isStarCorrect, false);
});

test('generateQuizSession handles topic filtering and compact items without example sentences', () => {
  const state = createStarterAppState();
  const compactItems = [1, 2, 3, 4, 5].map((n) => ({
    ...state.items[0],
    id: `compact-${n}`,
    skill: 'kanji' as const,
    topic: 'Tuần 1 - Ngày 1',
    term: `漢字${n}`,
    reading: `かんじ${n}`,
    hanViet: `HÁN TỰ ${n}`,
    meaning: `Nghĩa số ${n}`,
    exampleJp: '',
    exampleVi: '',
    distinctionTip: '',
    blankSentence: undefined,
  }));

  const combined = [...state.items, ...compactItems];
  const qs = generateQuizSession({
    mode: 'meaning',
    items: combined,
    starQuestions: state.starQuestions,
    readingPassages: state.readingPassages,
    count: 4,
    seed: 10,
    topic: 'Tuần 1 - Ngày 1',
  });
  assert.equal(qs.length, 4);
  for (const q of qs) {
    assert.equal(q.kind, 'meaning');
    if (q.kind === 'meaning') {
      assert.equal(q.item.topic, 'Tuần 1 - Ngày 1');
      assert.equal(q.options.length, 4);
      assert.ok(!q.explanation.endsWith(' '));
    }
  }

  // Fill blank safely skips compact items without examples
  const blankQs = generateQuizSession({
    mode: 'fill_blank',
    items: compactItems,
    starQuestions: [],
    readingPassages: [],
    count: 4,
    seed: 10,
  });
  assert.equal(blankQs.length, 0);
});
