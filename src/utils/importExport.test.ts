import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  compareTopicNames,
  exportItemsToCsv,
  exportStateToJson,
  importFromCsvText,
  importFromJsonText,
  parseBySkillDeckPayload,
  parseCsvRows,
} from './importExport';
import { createStarterAppState } from '../data/starterDeck';

test('parseCsvRows handles UTF-8 BOM, quoted commas, and escaped quotes', () => {
  const csv = '\uFEFFterm,reading,meaning\n"把握","はあく","Nắm bắt, ""hiểu rõ"" tình hình"\n"維持","いじ","Duy trì"';
  const rows = parseCsvRows(csv);
  assert.equal(rows.length, 3);
  assert.equal(rows[0][0], 'term');
  assert.equal(rows[1][2], 'Nắm bắt, "hiểu rõ" tình hình');
});

test('importFromCsvText deduplicates existing items and maps Vietnamese headers', () => {
  const state = createStarterAppState();
  const csv = [
    'Kỹ năng,Chủ đề,Từ gốc,Cách đọc,Âm Hán Việt,Nghĩa,Câu ví dụ,Dịch ví dụ,Mẹo phân biệt',
    'kanji,Kinh tế,把握,はあく,BẢ ÁC,Trùng với starter,例,Ví dụ,Mẹo',
    'vocab,Kinh tế,見積もり,みつもり,KIẾN TÍCH,Bảng báo giá,見積もりを作成する。,Lập bảng báo giá.,Hay dùng trong giao dịch B2B.',
    'vocab,Kinh tế,納期,のうき,NẠP KỲ,Thời hạn giao hàng,納期を守る。,Tuân thủ hạn giao hàng.,Phân biệt với 締め切り (hạn nộp hồ sơ).',
  ].join('\n');

  const summary = importFromCsvText(csv, state.items);
  assert.equal(summary.skippedDuplicates, 1);
  assert.equal(summary.addedItems.length, 2);
  assert.equal(summary.addedItems[0].term, '見積もり');
  assert.equal(summary.addedItems[0].hanViet, 'KIẾN TÍCH');
});

test('importFromCsvText handles 6,000-row external N2 deck smoothly', () => {
  const lines = ['skill,topic,term,reading,hanViet,meaning'];
  for (let i = 0; i < 6000; i++) {
    lines.push(`vocab,Deck6000,単語_${i},たんご_${i},ĐƠN NGỮ,Nghĩa số ${i}`);
  }
  const summary = importFromCsvText(lines.join('\n'), []);
  assert.equal(summary.addedItems.length, 6000);
  assert.equal(summary.invalidRows, 0);
});

test('JSON and CSV export round-trip cleanly', () => {
  const state = createStarterAppState();
  const csv = exportItemsToCsv(state.items.slice(0, 5));
  assert.ok(csv.startsWith('\uFEFFskill,topic,term'));

  const json = exportStateToJson(state);
  const reimported = importFromJsonText(json, [], [], []);
  assert.equal(reimported.addedItems.length, state.items.length);
  assert.equal(reimported.addedReading.length, state.readingPassages.length);
  assert.equal(reimported.addedStarQuestions.length, state.starQuestions.length);
});

test('compareTopicNames sorts Tuần X - Ngày Y chronologically before other topics', () => {
  const unsorted = [
    'Từ ghép Hán tự cốt lõi N2',
    'Tuần 2 - Ngày 1',
    'Tuần 1 - Ngày 6',
    'Tuần 1 - Ngày 1',
    'Tuần 8 - Ngày 6',
    'Tuần 1 - Ngày 2',
  ];
  const sorted = unsorted.slice().sort(compareTopicNames);
  assert.deepEqual(sorted, [
    'Tuần 1 - Ngày 1',
    'Tuần 1 - Ngày 2',
    'Tuần 1 - Ngày 6',
    'Tuần 2 - Ngày 1',
    'Tuần 8 - Ngày 6',
    'Từ ghép Hán tự cốt lõi N2',
  ]);
});

test('parseBySkillDeckPayload and importFromJsonText parse the built-in 2,029-entry N2 deck cleanly', () => {
  const deckPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/jlpt-n2-deck-sorted_c35ade56.json'
  );
  const rawText = fs.readFileSync(deckPath, 'utf-8');
  const starterState = createStarterAppState();

  const summary = importFromJsonText(rawText, starterState.items);
  assert.equal(summary.totalParsed, 2029);
  assert.equal(summary.invalidRows, 0);
  assert.ok(summary.addedItems.length >= 1900);
  assert.ok(summary.skippedDuplicates >= 16);
  assert.equal(summary.addedPacks.length, 4);
  assert.equal(summary.addedPacks[0].name, 'Kanji N2 · Phần 1: Tuần 1–2 (Đời sống & Giao thông)');
  assert.equal(summary.addedPacks[3].name, 'Kanji N2 · Phần 4: Tuần 7–8 (Công việc, Xã hội & Pháp luật)');

  // Entries without example sentences stay empty (no synthetic placeholder text)
  const firstAdded = summary.addedItems[0];
  assert.equal(firstAdded.skill, 'kanji');
  assert.equal(firstAdded.topic, 'Tuần 1 - Ngày 1');
  assert.equal(firstAdded.exampleJp, '');
  assert.equal(firstAdded.distinctionTip, '');

  // Starter items keep their rich examples when merged
  const merged = [...starterState.items, ...summary.addedItems];
  const starterKanji = merged.find((i) => i.term === '把握' && i.skill === 'kanji');
  assert.ok(starterKanji);
  assert.ok(starterKanji.exampleJp.length > 0);
  assert.ok(starterKanji.distinctionTip.length > 0);

  // Direct payload helper works identically
  const direct = parseBySkillDeckPayload(JSON.parse(rawText), [], {
    packPrefix: 'n2deck',
    source: 'starter',
  });
  assert.equal(direct.addedItems.length + direct.skippedDuplicates, 2029);
});
