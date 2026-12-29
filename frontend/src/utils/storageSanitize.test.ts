import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createStarterAppState } from '../data/starterDeck';
import { importFromJsonText } from './importExport';
import { computeSkillProgress } from './srs';
import { sanitizeUntouchedProgress } from './storage';

test('importFromJsonText with resetSrs=true guarantees 0 mastered across built-in backup JSON', () => {
  const backupPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json'
  );
  const rawText = fs.readFileSync(backupPath, 'utf-8');
  const starter = createStarterAppState();
  const summary = importFromJsonText(
    rawText,
    starter.items,
    starter.readingPassages,
    starter.starQuestions,
    { defaultSkill: 'vocab', defaultTopic: 'Kho từ N2', resetSrs: true }
  );

  const merged = [...starter.items, ...summary.addedItems];
  const progress = computeSkillProgress(merged);
  assert.equal(progress.kanji.mastered, 0);
  assert.equal(progress.vocab.mastered, 0);
  assert.equal(progress.grammar.mastered, 0);
});

test('sanitizeUntouchedProgress scrubs stale backup SRS when dailyLogs is empty and preserves real progress', () => {
  const base = createStarterAppState();
  base.items[0] = {
    ...base.items[0],
    id: 'imp-json-1796882947978-3',
    srs: {
      status: 'mastered',
      intervalDays: 4,
      easeFactor: 2.6,
      repetitions: 1,
      lapses: 0,
      lastReviewedAt: '2026-12-10',
      nextReviewAt: '2026-12-14',
    },
  };

  // Untouched user (dailyLogs empty) -> scrubbed back to new
  const cleaned = sanitizeUntouchedProgress({ ...base, dailyLogs: [] });
  assert.equal(cleaned.changed, true);
  assert.equal(cleaned.state.items[0].srs.status, 'new');
  assert.equal(cleaned.state.items[0].srs.repetitions, 0);

  // Active user (dailyLogs non-empty) -> preserved intact
  const withLogs = sanitizeUntouchedProgress({
    ...base,
    dailyLogs: [
      { date: '2026-12-29', reviewedCount: 5, masteredCount: 1, quizCorrect: 0, quizTotal: 0 },
    ],
  });
  assert.equal(withLogs.changed, false);
  assert.equal(withLogs.state.items[0].srs.status, 'mastered');
});
