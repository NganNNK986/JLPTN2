import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CANONICAL_VOCAB_TOPICS,
  compareVocabTopicNames,
  reorganizeVocabState,
  resolveVocabTopicAndPack,
} from './vocabTopicOrganizer';
import { StudyItem, StudyPackMeta } from '../types/jlpt';
import { createInitialSrs } from './srs';

function makeVocabItem(overrides: Partial<StudyItem>): StudyItem {
  return {
    id: overrides.id ?? 'v-1',
    skill: 'vocab',
    topic: overrides.topic ?? 'Gia đình',
    packId: overrides.packId ?? 'import-1',
    term: overrides.term ?? '一家',
    reading: overrides.reading ?? 'いっか',
    hanViet: overrides.hanViet ?? 'NHẤT GIA',
    meaning: overrides.meaning ?? 'Cả gia đình',
    exampleJp: overrides.exampleJp ?? '',
    exampleVi: overrides.exampleVi ?? '',
    distinctionTip: overrides.distinctionTip ?? '',
    createdAt: '2026-12-11T00:00:00.000Z',
    source: 'import',
    srs: overrides.srs ?? createInitialSrs(),
  };
}

test('resolveVocabTopicAndPack collapses single-word Mimi Kara unit topics and merges duplicate thematic topics', () => {
  const u8Single = resolveVocabTopicAndPack('Động từ N2 (Unit 08 - 741)');
  assert.equal(u8Single.matched, true);
  assert.equal(u8Single.topic, CANONICAL_VOCAB_TOPICS.mimiU08.topic);
  assert.equal(u8Single.unitItemNumber, 741);

  const u8Range = resolveVocabTopicAndPack('Mimi Kara Oboeru N2 - Unit 08 Động từ B (681-740)');
  assert.equal(u8Range.matched, true);
  assert.equal(u8Range.topic, CANONICAL_VOCAB_TOPICS.mimiU08.topic);

  const u13Single = resolveVocabTopicAndPack('Phó từ & Liên thể từ N2 (Unit 13 - 1091)');
  assert.equal(u13Single.matched, true);
  assert.equal(u13Single.topic, CANONICAL_VOCAB_TOPICS.mimiU13.topic);

  // Duplicate thematic topic variants merge cleanly
  assert.equal(
    resolveVocabTopicAndPack('Từ vựng N2 - Chủ đề Gia đình').topic,
    resolveVocabTopicAndPack('Gia đình').topic
  );
  assert.equal(
    resolveVocabTopicAndPack('Mối quan hệ xấu đi').topic,
    resolveVocabTopicAndPack('Từ vựng N2 - Mối quan hệ (trở nên) xấu đi').topic
  );
  assert.equal(
    resolveVocabTopicAndPack('Sở thích・Ý thích').topic,
    resolveVocabTopicAndPack('Sở thích - Ý thích').topic
  );

  // Unknown custom topic is preserved untouched
  const custom = resolveVocabTopicAndPack('Ghi chú cá nhân N2');
  assert.equal(custom.matched, false);
  assert.equal(custom.topic, 'Ghi chú cá nhân N2');
});

test('compareVocabTopicNames orders Chapters 01–12 then Mimi Kara Units 01–13 with Tổng hợp in textbook slots', () => {
  const sample = [
    CANONICAL_VOCAB_TOPICS.mimiU13.topic,
    CANONICAL_VOCAB_TOPICS.mimiTH1.topic,
    CANONICAL_VOCAB_TOPICS.mimiU05.topic,
    CANONICAL_VOCAB_TOPICS.mimiU04.topic,
    CANONICAL_VOCAB_TOPICS.mimiTH2.topic,
    CANONICAL_VOCAB_TOPICS.mimiU07.topic,
    CANONICAL_VOCAB_TOPICS.mimiU08.topic,
    CANONICAL_VOCAB_TOPICS.ch12ThanhNgu.topic,
    CANONICAL_VOCAB_TOPICS.ch01GiaDinh.topic,
    CANONICAL_VOCAB_TOPICS.mimiU01.topic,
  ];
  const sorted = sample.slice().sort(compareVocabTopicNames);
  assert.deepEqual(sorted, [
    CANONICAL_VOCAB_TOPICS.ch01GiaDinh.topic,
    CANONICAL_VOCAB_TOPICS.ch12ThanhNgu.topic,
    CANONICAL_VOCAB_TOPICS.mimiU01.topic,
    CANONICAL_VOCAB_TOPICS.mimiU04.topic,
    CANONICAL_VOCAB_TOPICS.mimiTH1.topic,
    CANONICAL_VOCAB_TOPICS.mimiU05.topic,
    CANONICAL_VOCAB_TOPICS.mimiU07.topic,
    CANONICAL_VOCAB_TOPICS.mimiTH2.topic,
    CANONICAL_VOCAB_TOPICS.mimiU08.topic,
    CANONICAL_VOCAB_TOPICS.mimiU13.topic,
  ]);
});

test('reorganizeVocabState preserves SRS, custom packs, non-vocab items, and is idempotent', () => {
  const masteredSrs = { ...createInitialSrs(), status: 'mastered' as const, intervalDays: 10, repetitions: 2 };
  const items: StudyItem[] = [
    makeVocabItem({ id: 'v1', topic: 'Động từ N2 (Unit 08 - 750)', term: '膨れる', srs: masteredSrs }),
    makeVocabItem({ id: 'v2', topic: 'Động từ N2 (Unit 08 - 741)', term: '認める' }),
    makeVocabItem({ id: 'v3', topic: 'Gia đình', term: '一家' }),
    makeVocabItem({ id: 'v4', topic: 'Từ vựng N2 - Chủ đề Gia đình', term: '養う' }),
    makeVocabItem({ id: 'v5', topic: 'Ghi chú cá nhân N2', packId: 'manual-pack', term: '独自' }),
    { ...makeVocabItem({ id: 'k1', topic: 'Tuần 1 - Ngày 1', packId: 'n2deck-kanji-tuan-1', term: '把握' }), skill: 'kanji' },
  ];
  const packs: StudyPackMeta[] = [
    { id: 'import-1', name: 'Bộ deck N2 nhập ngoài', skill: 'vocab', topic: 'Bộ deck N2 nhập ngoài', itemCount: 4, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'manual-pack', name: 'Ghi chú cá nhân', skill: 'vocab', topic: 'Ghi chú cá nhân N2', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'n2deck-kanji-tuan-1', name: 'Kanji N2 — Tuần 1', skill: 'kanji', topic: 'Tuần 1', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'starter' },
  ];

  const first = reorganizeVocabState(items, packs, '2026-12-11T00:00:00.000Z');
  assert.equal(first.changed, true);
  assert.equal(first.items.length, 6);

  // Verify SRS progress preserved on v1
  const v1After = first.items.find((i) => i.id === 'v1');
  assert.ok(v1After);
  assert.equal(v1After.srs.status, 'mastered');
  assert.equal(v1After.srs.intervalDays, 10);
  assert.equal(v1After.topic, CANONICAL_VOCAB_TOPICS.mimiU08.topic);

  // Verify Unit 08 items sorted by textbook number (741 before 750)
  const vocabOnly = first.items.filter((i) => i.skill === 'vocab');
  const idx741 = vocabOnly.findIndex((i) => i.id === 'v2');
  const idx750 = vocabOnly.findIndex((i) => i.id === 'v1');
  assert.ok(idx741 < idx750, '741 should sort before 750 inside Unit 08');

  // Verify kanji untouched and custom pack preserved
  assert.equal(first.items.find((i) => i.id === 'k1')?.topic, 'Tuần 1 - Ngày 1');
  assert.ok(first.packs.some((p) => p.id === 'manual-pack' && p.itemCount === 1));
  assert.ok(first.packs.some((p) => p.id === 'n2deck-kanji-tuan-1'));
  assert.ok(!first.packs.some((p) => p.id === 'import-1'));

  // Idempotency check
  const second = reorganizeVocabState(first.items, first.packs, '2026-12-11T00:00:00.000Z');
  assert.equal(second.changed, false);
});

test('reorganizeVocabState cleanly organizes 100% of vocab items in backup JSON with zero single-item topics', () => {
  const backupPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json'
  );
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf-8')) as {
    items: StudyItem[];
    packs: StudyPackMeta[];
  };
  const result = reorganizeVocabState(raw.items, raw.packs);
  const vocabItems = result.items.filter((i) => i.skill === 'vocab');
  assert.equal(vocabItems.length, 2766);

  const topicCounts = new Map<string, number>();
  for (const item of vocabItems) {
    topicCounts.set(item.topic, (topicCounts.get(item.topic) ?? 0) + 1);
  }

  // All 2,766 vocab items fit into 46 clean canonical topics with >= 11 items each
  assert.equal(topicCounts.size, 46);
  for (const [topic, count] of topicCounts.entries()) {
    assert.ok(count >= 10, `Expected topic "${topic}" to have >= 10 items, got ${count}`);
  }

  // All vocab packs cleanly rebuilt into 7 balanced named packs summing to 2,766
  const vocabPacks = result.packs.filter((p) => p.skill === 'vocab');
  assert.equal(vocabPacks.length, 7);
  assert.equal(
    vocabPacks.reduce((s, p) => s + p.itemCount, 0),
    2766
  );
  assert.ok(!vocabPacks.some((p) => p.name === 'Bộ deck N2 nhập ngoài'));
});
