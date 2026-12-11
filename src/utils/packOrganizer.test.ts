import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  KANJI_PACKS,
  organizeAllStudyPacks,
  reorganizeKanjiState,
  resolveKanjiTopicAndPack,
} from './packOrganizer';
import { ReadingPassage, StudyItem, StudyPackMeta } from '../types/jlpt';
import { createInitialSrs } from './srs';

function makeItem(overrides: Partial<StudyItem>): StudyItem {
  return {
    id: overrides.id ?? 'k-1',
    skill: overrides.skill ?? 'kanji',
    topic: overrides.topic ?? 'Tuần 1 - Ngày 1',
    packId: overrides.packId ?? 'import-json-1',
    term: overrides.term ?? '禁止',
    reading: overrides.reading ?? 'きんし',
    hanViet: overrides.hanViet ?? 'CẤM CHỈ',
    meaning: overrides.meaning ?? 'Cấm',
    exampleJp: overrides.exampleJp ?? '',
    exampleVi: overrides.exampleVi ?? '',
    distinctionTip: overrides.distinctionTip ?? '',
    createdAt: '2026-12-11T00:00:00.000Z',
    source: 'import',
    srs: overrides.srs ?? createInitialSrs(),
  };
}

test('resolveKanjiTopicAndPack maps Tuần 1–8 and core kanji to 5 canonical packs and keeps custom topics untouched', () => {
  const w1 = resolveKanjiTopicAndPack('Tuần 1 - Ngày 1');
  assert.equal(w1.matched, true);
  assert.equal(w1.packId, KANJI_PACKS.phan1.id);
  assert.equal(w1.order, 11);

  const w4 = resolveKanjiTopicAndPack('Tuần 4 – Ngày 6');
  assert.equal(w4.matched, true);
  assert.equal(w4.topic, 'Tuần 4 - Ngày 6');
  assert.equal(w4.packId, KANJI_PACKS.phan2.id);

  const w6 = resolveKanjiTopicAndPack('Tuần 6 - Ngày 2');
  assert.equal(w6.matched, true);
  assert.equal(w6.packId, KANJI_PACKS.phan3.id);

  const w8 = resolveKanjiTopicAndPack('Tuần 8 - Ngày 6');
  assert.equal(w8.matched, true);
  assert.equal(w8.packId, KANJI_PACKS.phan4.id);

  const core = resolveKanjiTopicAndPack('Từ ghép Hán tự cốt lõi N2');
  assert.equal(core.matched, true);
  assert.equal(core.packId, KANJI_PACKS.core.id);

  const custom = resolveKanjiTopicAndPack('Kanji chuyên ngành IT');
  assert.equal(custom.matched, false);
  assert.equal(custom.topic, 'Kanji chuyên ngành IT');
});

test('reorganizeKanjiState sorts reversed Kanji weeks chronologically, drops duplicate imported packs, and preserves SRS & custom packs', () => {
  const masteredSrs = { ...createInitialSrs(), status: 'mastered' as const, intervalDays: 14, repetitions: 3 };
  const items: StudyItem[] = [
    makeItem({ id: 'k8', topic: 'Tuần 8 - Ngày 1', packId: 'import-json-rev-1', term: '本州', srs: masteredSrs }),
    makeItem({ id: 'k1', topic: 'Tuần 1 - Ngày 1', packId: 'import-json-rev-4', term: '禁止' }),
    makeItem({ id: 'k3', topic: 'Tuần 3 - Ngày 2', packId: 'n2deck-kanji-tuan-3', term: '関連' }),
    makeItem({ id: 'kCustom', topic: 'Kanji tự thêm', packId: 'custom-k', term: '独自' }),
  ];
  const packs: StudyPackMeta[] = [
    { id: 'import-json-rev-1', name: 'Bộ deck N2 nhập ngoài', skill: 'kanji', topic: 'Bộ deck N2 nhập ngoài', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'import-json-rev-4', name: 'Bộ deck N2 nhập ngoài', skill: 'kanji', topic: 'Bộ deck N2 nhập ngoài', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'n2deck-kanji-tuan-3', name: 'Kanji N2 — Tuần 3 (Ngày 1–6)', skill: 'kanji', topic: 'Tuần 3', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'starter' },
    { id: 'custom-k', name: 'Gói Kanji tự tạo', skill: 'kanji', topic: 'Kanji tự thêm', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'gemini' },
  ];

  const first = reorganizeKanjiState(items, packs, '2026-12-11T00:00:00.000Z');
  assert.equal(first.changed, true);
  assert.deepEqual(
    first.items.map((i) => i.id),
    ['k1', 'k3', 'k8', 'kCustom']
  );

  // SRS preserved
  const k8After = first.items.find((i) => i.id === 'k8');
  assert.equal(k8After?.srs.status, 'mastered');
  assert.equal(k8After?.srs.intervalDays, 14);

  // Legacy unnamed packs removed, custom pack preserved
  assert.ok(!first.packs.some((p) => p.name === 'Bộ deck N2 nhập ngoài'));
  assert.ok(!first.packs.some((p) => p.id === 'n2deck-kanji-tuan-3'));
  assert.ok(first.packs.some((p) => p.id === 'custom-k' && p.itemCount === 1));

  // Idempotent
  const second = reorganizeKanjiState(first.items, first.packs, '2026-12-11T00:00:00.000Z');
  assert.equal(second.changed, false);
});

test('organizeAllStudyPacks orders all 17 canonical packs cleanly in backup JSON (Kanji -> Vocab -> Grammar -> Reading) with 100% item preservation', () => {
  const backupPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json'
  );
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf-8')) as {
    items: StudyItem[];
    packs: StudyPackMeta[];
    readingPassages: ReadingPassage[];
  };

  const result = organizeAllStudyPacks(raw.items, raw.packs, raw.readingPassages);
  assert.equal(result.items.length, 5006);
  assert.equal(result.packs.length, 17);

  // Verify zero unnamed/imported fallback packs
  assert.ok(!result.packs.some((p) => p.name === 'Bộ deck N2 nhập ngoài'));

  // Verify exact skill breakdown and order: 5 Kanji, 7 Vocab, 4 Grammar, 1 Reading
  const skills = result.packs.map((p) => p.skill);
  assert.deepEqual(skills, [
    'kanji', 'kanji', 'kanji', 'kanji', 'kanji',
    'vocab', 'vocab', 'vocab', 'vocab', 'vocab', 'vocab', 'vocab',
    'grammar', 'grammar', 'grammar', 'grammar',
    'reading',
  ]);

  const kanjiSum = result.packs.filter((p) => p.skill === 'kanji').reduce((s, p) => s + p.itemCount, 0);
  const vocabSum = result.packs.filter((p) => p.skill === 'vocab').reduce((s, p) => s + p.itemCount, 0);
  const grammarSum = result.packs.filter((p) => p.skill === 'grammar').reduce((s, p) => s + p.itemCount, 0);
  const readingSum = result.packs.filter((p) => p.skill === 'reading').reduce((s, p) => s + p.itemCount, 0);

  assert.equal(kanjiSum, 2029);
  assert.equal(vocabSum, 2766);
  assert.equal(grammarSum, 211);
  assert.equal(readingSum, 4);

  // Verify idempotency on already-clean backup
  const again = organizeAllStudyPacks(result.items, result.packs, raw.readingPassages);
  assert.equal(again.changed, false);
});
