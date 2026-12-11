import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CANONICAL_GRAMMAR_TOPICS,
  compareGrammarTopicNames,
  reorganizeGrammarState,
  resolveGrammarTopicAndPack,
} from './grammarTopicOrganizer';
import { StudyItem, StudyPackMeta } from '../types/jlpt';
import { createInitialSrs } from './srs';

function makeGrammarItem(overrides: Partial<StudyItem>): StudyItem {
  return {
    id: overrides.id ?? 'g-1',
    skill: 'grammar',
    topic: overrides.topic ?? '1課 〜とき・〜直後に (Khi ~ / Ngay sau khi ~)',
    packId: overrides.packId ?? 'import-g-1',
    term: overrides.term ?? '〜際（に）',
    reading: overrides.reading ?? '〜さいに',
    hanViet: overrides.hanViet ?? 'TẾ',
    meaning: overrides.meaning ?? 'Nhân dịp, khi',
    exampleJp: overrides.exampleJp ?? '',
    exampleVi: overrides.exampleVi ?? '',
    distinctionTip: overrides.distinctionTip ?? '',
    createdAt: '2026-12-11T00:00:00.000Z',
    source: 'import',
    srs: overrides.srs ?? createInitialSrs(),
  };
}

test('resolveGrammarTopicAndPack merges Mimi Kara single-item topics, unnumbered duplicates, and Shinkanzen lessons', () => {
  const mimi30 = resolveGrammarTopicAndPack('Mimi Kara Oboeru N2 (Bổ sung - Mục 30)');
  assert.equal(mimi30.matched, true);
  assert.equal(mimi30.topic, CANONICAL_GRAMMAR_TOPICS.g14MimiKaraBoSung.topic);
  assert.equal(mimi30.subOrder, 30);

  const l7Numbered = resolveGrammarTopicAndPack('7課 〜について・〜を相手にして (Về ~ / Hướng tới đối tượng ~)');
  const l7Unnumbered = resolveGrammarTopicAndPack('〜について・〜を相手にして');
  assert.equal(l7Numbered.matched, true);
  assert.equal(l7Numbered.topic, l7Unnumbered.topic);

  const l12Numbered = resolveGrammarTopicAndPack('12課 強く否定する・強く否定しない (Phủ định mạnh / Phủ định nhẹ, không hoàn toàn)');
  const l12Unnumbered = resolveGrammarTopicAndPack('強く否定する・強く否定しない');
  assert.equal(l12Numbered.topic, l12Unnumbered.topic);

  const part2 = resolveGrammarTopicAndPack('第2部 1課 文の組み立て-1 決まった形 (Cấu trúc câu - 1: Các dạng cố định)');
  const part3 = resolveGrammarTopicAndPack('第3部 5課 視点を動かさない手段-2 「〜てくる・〜ていく」の使い分け (Giữ cố định điểm nhìn - 2: Cách dùng 「〜てくる・〜ていく」)');
  assert.equal(part2.topic, CANONICAL_GRAMMAR_TOPICS.g12CauTrucVanBan.topic);
  assert.equal(part3.topic, CANONICAL_GRAMMAR_TOPICS.g12CauTrucVanBan.topic);
  assert.ok((part2.subOrder ?? 0) < (part3.subOrder ?? 0));

  const partIV = resolveGrammarTopicAndPack('IV 文法形式の整理 D 「もの・こと」を使った言い方 (Cách nói dùng 「もの・こと」)');
  assert.equal(partIV.topic, CANONICAL_GRAMMAR_TOPICS.g13HeThongHinhThuc.topic);

  // Unknown custom grammar topic is untouched
  const custom = resolveGrammarTopicAndPack('Ghi chú ngữ pháp cá nhân');
  assert.equal(custom.matched, false);
  assert.equal(custom.topic, 'Ghi chú ngữ pháp cá nhân');
});

test('compareGrammarTopicNames sorts Ngữ pháp 01 through 14 sequentially', () => {
  const unsorted = [
    CANONICAL_GRAMMAR_TOPICS.g14MimiKaraBoSung.topic,
    CANONICAL_GRAMMAR_TOPICS.g05PhuDinhChuDe.topic,
    CANONICAL_GRAMMAR_TOPICS.g01ThoiGian.topic,
    CANONICAL_GRAMMAR_TOPICS.g12CauTrucVanBan.topic,
    CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan.topic,
  ];
  assert.deepEqual(unsorted.slice().sort(compareGrammarTopicNames), [
    CANONICAL_GRAMMAR_TOPICS.g01ThoiGian.topic,
    CANONICAL_GRAMMAR_TOPICS.g05PhuDinhChuDe.topic,
    CANONICAL_GRAMMAR_TOPICS.g09NhanManhSuyDoan.topic,
    CANONICAL_GRAMMAR_TOPICS.g12CauTrucVanBan.topic,
    CANONICAL_GRAMMAR_TOPICS.g14MimiKaraBoSung.topic,
  ]);
});

test('reorganizeGrammarState preserves SRS, custom packs, non-grammar items, and is idempotent', () => {
  const hardSrs = { ...createInitialSrs(), status: 'hard' as const, intervalDays: 2, repetitions: 1 };
  const items: StudyItem[] = [
    makeGrammarItem({ id: 'g1', topic: 'Mimi Kara Oboeru N2 (Bổ sung - Mục 109)', term: '〜（よ）うとする', srs: hardSrs }),
    makeGrammarItem({ id: 'g2', topic: 'Mimi Kara Oboeru N2 (Bổ sung - Mục 30)', term: '〜の／ものやら' }),
    makeGrammarItem({ id: 'g3', topic: '7課 〜について・〜を相手にして (Về ~)', term: '〜に関して' }),
    makeGrammarItem({ id: 'g4', topic: '〜について・〜を相手にして', term: '〜をめぐって' }),
    makeGrammarItem({ id: 'g5', topic: 'Ghi chú ngữ pháp cá nhân', packId: 'manual-g', term: '〜独自' }),
    { ...makeGrammarItem({ id: 'v1', topic: 'Chủ đề 01 · Gia đình', packId: 'vocab-ch01-quan-he', term: '一家' }), skill: 'vocab' },
  ];
  const packs: StudyPackMeta[] = [
    { id: 'import-g-1', name: 'Bộ deck N2 nhập ngoài', skill: 'grammar', topic: 'Bộ deck N2 nhập ngoài', itemCount: 4, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'manual-g', name: 'Ghi chú cá nhân', skill: 'grammar', topic: 'Ghi chú ngữ pháp cá nhân', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'import' },
    { id: 'vocab-ch01-quan-he', name: 'Từ vựng N2 · Chương 01', skill: 'vocab', topic: 'Gia đình', itemCount: 1, createdAt: '2026-12-11T00:00:00.000Z', source: 'starter' },
  ];

  const first = reorganizeGrammarState(items, packs, '2026-12-11T00:00:00.000Z');
  assert.equal(first.changed, true);
  assert.equal(first.items.length, 6);

  // SRS preserved
  const g1After = first.items.find((i) => i.id === 'g1');
  assert.equal(g1After?.srs.status, 'hard');
  assert.equal(g1After?.srs.intervalDays, 2);

  // Mục 30 sorts before Mục 109
  const grammarOnly = first.items.filter((i) => i.skill === 'grammar');
  assert.ok(grammarOnly.findIndex((i) => i.id === 'g2') < grammarOnly.findIndex((i) => i.id === 'g1'));

  // Non-grammar untouched and custom grammar pack kept
  assert.equal(first.items.find((i) => i.id === 'v1')?.topic, 'Chủ đề 01 · Gia đình');
  assert.ok(first.packs.some((p) => p.id === 'manual-g' && p.itemCount === 1));
  assert.ok(first.packs.some((p) => p.id === 'vocab-ch01-quan-he'));
  assert.ok(!first.packs.some((p) => p.id === 'import-g-1'));

  // Idempotent
  const second = reorganizeGrammarState(first.items, first.packs, '2026-12-11T00:00:00.000Z');
  assert.equal(second.changed, false);
});

test('reorganizeGrammarState cleanly organizes 100% of 211 grammar items in backup JSON into 14 topics and 4 packs', () => {
  const backupPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json'
  );
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf-8')) as {
    items: StudyItem[];
    packs: StudyPackMeta[];
  };
  const result = reorganizeGrammarState(raw.items, raw.packs);
  const grammarItems = result.items.filter((i) => i.skill === 'grammar');
  assert.equal(grammarItems.length, 211);

  const topicCounts = new Map<string, number>();
  for (const item of grammarItems) {
    topicCounts.set(item.topic, (topicCounts.get(item.topic) ?? 0) + 1);
  }

  assert.equal(topicCounts.size, 14);
  for (const [topic, count] of topicCounts.entries()) {
    assert.ok(count >= 8, `Expected grammar topic "${topic}" to have >= 8 items, got ${count}`);
  }

  const grammarPacks = result.packs.filter((p) => p.skill === 'grammar');
  assert.equal(grammarPacks.length, 4);
  assert.equal(
    grammarPacks.reduce((s, p) => s + p.itemCount, 0),
    211
  );
  assert.ok(!grammarPacks.some((p) => p.name === 'Bộ deck N2 nhập ngoài'));
});
