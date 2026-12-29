import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuestionsFromSourceExam,
  normalizeSourceExamPayload,
  sanitizeCitations,
  validatePublicArticleUrl,
  validateUploadedSourceFile,
} from './sourceExam';

test('validatePublicArticleUrl accepts public HTTP/HTTPS article URLs and blocks private/unsafe URLs', () => {
  const valid = validatePublicArticleUrl('https://www3.nhk.or.jp/news/html/20260501/k1001.html');
  assert.equal(valid.ok, true);
  assert.equal(valid.normalizedUrl, 'https://www3.nhk.or.jp/news/html/20260501/k1001.html');

  const blockedCases = [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'http://localhost:3000/api/health',
    'http://127.0.0.1:8080/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.10/internal',
    'http://10.0.0.5/secret',
    'http://172.16.0.1/secret',
    'https://user:pass@example.com/article',
  ];

  for (const url of blockedCases) {
    const res = validatePublicArticleUrl(url);
    assert.equal(res.ok, false, `Expected URL to be blocked: ${url}`);
  }
});

test('validateUploadedSourceFile enforces MIME allowlist and 4MB cap', () => {
  assert.equal(
    validateUploadedSourceFile({ name: 'jlpt-2024.pdf', type: 'application/pdf', size: 120_000 }).ok,
    true
  );
  assert.equal(
    validateUploadedSourceFile({ name: 'article.txt', type: '', size: 4000 }).ok,
    true
  );
  assert.equal(
    validateUploadedSourceFile({ name: 'scan.png', type: 'image/png', size: 500_000 }).ok,
    true
  );
  assert.equal(
    validateUploadedSourceFile({ name: 'script.exe', type: 'application/x-msdownload', size: 1000 }).ok,
    false
  );
  assert.equal(
    validateUploadedSourceFile({ name: 'huge.pdf', type: 'application/pdf', size: 6 * 1024 * 1024 }).ok,
    false
  );
});

test('sanitizeCitations removes unsafe schemes and duplicates', () => {
  const clean = sanitizeCitations([
    { title: 'NHK News', uri: 'https://www3.nhk.or.jp/news/' },
    { title: 'Duplicate NHK', uri: 'https://www3.nhk.or.jp/news/' },
    { title: 'XSS', uri: 'javascript:alert(1)' },
    { title: 'Metadata', uri: 'http://169.254.169.254/' },
  ]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].title, 'NHK News');
});

test('normalizeSourceExamPayload and buildQuestionsFromSourceExam produce playable N2 exam questions', () => {
  const normalized = normalizeSourceExamPayload(
    {
      examTitle: 'Đề luyện tập N2 từ bài báo NHK: Làm việc từ xa',
      sourceSummaryVi: 'Bài báo phân tích xu hướng làm việc từ xa tại doanh nghiệp Nhật.',
      citations: [{ title: 'NHK Web', uri: 'https://www3.nhk.or.jp/news/' }],
      items: [
        {
          skill: 'vocab',
          term: '定着',
          reading: 'ていちゃく',
          hanViet: 'ĐỊNH TRƯỚC',
          meaning: 'Bám rễ, trở nên phổ biến ổn định',
          exampleJp: 'リモートワークが定着しつつある。',
          exampleVi: 'Làm việc từ xa đang dần trở nên phổ biến.',
          distinctionTip: 'Dùng cho thói quen, chế độ ăn sâu vào đời sống.',
          blankSentence: '新しい働き方が社会に（　　）してきた。',
          blankAnswer: '定着',
          blankDistractors: ['到着', '接着', '密着'],
        },
        {
          skill: 'grammar',
          term: '〜つつ',
          reading: 'つつ',
          hanViet: '—',
          meaning: 'Vừa ... vừa ... / Tuy ... nhưng ...',
          exampleJp: '柔軟な働き方を維持しつつ、一体感を保つ。',
          exampleVi: 'Vừa duy trì cách làm việc linh hoạt vừa giữ sự gắn kết.',
          distinctionTip: 'Trang trọng hơn ながら, thường gặp trong báo chí N2.',
        },
      ],
      starQuestions: [
        {
          promptBefore: '柔軟な働き方を',
          promptAfter: 'が重要だ。',
          correctSegments: ['維持しつつ、', '組織としての', '一体感を', '保つこと'],
          starIndex: 2,
          fullSentenceJp: '柔軟な働き方を維持しつつ、組織としての一体感を保つことが重要だ。',
          translationVi: 'Điều quan trọng là vừa duy trì cách làm việc linh hoạt vừa giữ sự gắn kết tổ chức.',
          explanation: 'つつ nối hai vế song song trong văn viết trang trọng.',
          grammarPoint: '〜つつ',
        },
      ],
      passages: [
        {
          titleJp: 'リモートワークの課題',
          titleVi: 'Thách thức của làm việc từ xa',
          passageJp: '在宅勤務が増える一方で、社員同士の雑談が減少し、連携への不安が高まっている。',
          passageVi: 'Trong khi làm việc tại nhà tăng, trò chuyện giảm làm tăng lo ngại phối hợp.',
          questionJp: 'この文章によると、リモートワークの課題は何か。',
          questionVi: 'Theo đoạn văn, thách thức của làm việc từ xa là gì?',
          options: [
            '通信費が高くなること',
            '社員同士の連携に不安が出ていること',
            '残業時間が急増したこと',
            '会議が長すぎること',
          ],
          correctIndex: 1,
          explanation: 'Bài báo nêu rõ 雑談が減少し、連携への不安が高まっている.',
          keyVocab: [{ term: '連携', reading: 'れんけい', meaning: 'Phối hợp, liên kết' }],
        },
      ],
    },
    {
      sourceType: 'search',
      sourceLabel: 'NHK News',
      focus: 'full_n2',
      nowIso: '2026-12-11T00:00:00.000Z',
      idPrefix: 'test-src-1',
    }
  );

  assert.equal(normalized.items.length, 2);
  assert.equal(normalized.starQuestions.length, 1);
  assert.equal(normalized.passages.length, 1);
  assert.equal(normalized.packs.length, 2);
  assert.equal(normalized.exam.citations.length, 1);

  const questions = buildQuestionsFromSourceExam(
    normalized.exam,
    normalized.items,
    normalized.starQuestions,
    normalized.passages,
    42
  );
  assert.equal(questions.length, 4);
  assert.equal(questions[0].kind, 'fill_blank');
  assert.equal(questions[1].kind, 'meaning');
  assert.equal(questions[2].kind, 'star_order');
  assert.equal(questions[3].kind, 'reading');
});
