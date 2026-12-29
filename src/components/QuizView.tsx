import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Languages,
  Newspaper,
  RotateCcw,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  GeneratedSourceExam,
  QuizMode,
  ReadingPassage,
  SKILL_LABELS,
  StarOrderQuestion,
  StudyItem,
  StudyPackMeta,
} from '../types/jlpt';
import {
  QuizQuestion,
  evaluateStarOrderAnswer,
  generateQuizSession,
} from '../utils/quizEngine';
import { buildQuestionsFromSourceExam } from '../utils/sourceExam';
import { speakJapanese, stopJapaneseSpeech } from '../utils/speech';
import { compareTopicNames } from '../utils/importExport';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface QuizViewProps {
  items: StudyItem[];
  packs: StudyPackMeta[];
  starQuestions: StarOrderQuestion[];
  readingPassages: ReadingPassage[];
  initialMode?: QuizMode;
  activeSourceExam?: GeneratedSourceExam | null;
  speechRate: number;
  watermark?: WatermarkIdentity;
  onRecordQuizResult: (correct: boolean, readingId?: string) => void;
  onClearSourceExam?: () => void;
  onOpenGenerator: () => void;
}

interface MistakeEntry {
  id: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  explanation: string;
}

const MODE_OPTIONS: { id: QuizMode; label: string; subtitle: string }[] = [
  { id: 'mixed', label: 'Đề tổng hợp N2', subtitle: '4 dạng bài chuẩn JLPT' },
  { id: 'meaning', label: 'Chọn nghĩa / Đọc', subtitle: 'Trắc nghiệm 4 đáp án' },
  { id: 'fill_blank', label: 'Điền chỗ trống', subtitle: 'Ngữ cảnh câu thực tế' },
  { id: 'star_order', label: 'Sắp xếp câu ★', subtitle: 'Mondai 8 đặc trưng JLPT' },
  { id: 'reading', label: 'Đọc hiểu ngắn', subtitle: 'Mondai 10 kèm giải thích' },
];

export function QuizView({
  items,
  packs,
  starQuestions,
  readingPassages,
  initialMode = 'mixed',
  activeSourceExam = null,
  speechRate,
  watermark,
  onRecordQuizResult,
  onClearSourceExam,
  onOpenGenerator,
}: QuizViewProps) {
  const [mode, setMode] = useState<QuizMode>(initialMode);
  const [packFilter, setPackFilter] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [placedSlots, setPlacedSlots] = useState<(string | null)[]>([null, null, null, null]);
  const [submitted, setSubmitted] = useState(false);
  const [showReadingVi, setShowReadingVi] = useState(false);
  const [score, setScore] = useState({ correct: 0, total: 0 });
  const [mistakes, setMistakes] = useState<MistakeEntry[]>([]);
  const [isFinished, setIsFinished] = useState(false);
  const [sessionNonce, setSessionNonce] = useState(0);

  const studyPacks = useMemo(
    () => packs.filter((p) => p.skill !== 'reading'),
    [packs]
  );

  const scopedItems = useMemo(() => {
    if (packFilter === 'all') return items;
    return items.filter((it) => it.packId === packFilter);
  }, [items, packFilter]);

  const availableTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of scopedItems) {
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => compareTopicNames(a, b))
      .map(([topic, count]) => ({ topic, count }));
  }, [scopedItems]);

  useEffect(() => {
    if (topicFilter !== 'all' && !availableTopics.some((t) => t.topic === topicFilter)) {
      setTopicFilter('all');
    }
  }, [availableTopics, topicFilter]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const supportsPackAndTopicFilter =
    mode === 'mixed' || mode === 'meaning' || mode === 'fill_blank';

  const activeSourceExamId = activeSourceExam?.id ?? null;

  useEffect(() => {
    stopJapaneseSpeech();
    const qs = activeSourceExam
      ? buildQuestionsFromSourceExam(activeSourceExam, items, starQuestions, readingPassages)
      : generateQuizSession({
          mode,
          items: supportsPackAndTopicFilter ? scopedItems : items,
          starQuestions,
          readingPassages,
          count: mode === 'reading' ? Math.min(4, readingPassages.length) : 8,
          topic: supportsPackAndTopicFilter ? topicFilter : 'all',
        });
    setQuestions(qs);
    setCurrentIdx(0);
    setSelectedOption(null);
    setPlacedSlots([null, null, null, null]);
    setSubmitted(false);
    setShowReadingVi(false);
    setScore({ correct: 0, total: 0 });
    setMistakes([]);
    setIsFinished(false);
    // Intentionally keyed by activeSourceExamId and collection lengths so answering a reading
    // question (which marks completed=true on readingPassages) does not reset the active quiz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeSourceExamId,
    mode,
    packFilter,
    topicFilter,
    sessionNonce,
    items.length,
    scopedItems.length,
    starQuestions.length,
    readingPassages.length,
    supportsPackAndTopicFilter,
  ]);

  const currentQuestion = questions[currentIdx];

  const handleSelectMode = (nextMode: QuizMode) => {
    if (activeSourceExam && onClearSourceExam) {
      onClearSourceExam();
    }
    setMode(nextMode);
  };

  const handleSubmitChoice = useCallback(
    (optionIdx: number) => {
      if (submitted || !currentQuestion) return;
      setSelectedOption(optionIdx);
      setSubmitted(true);

      let isCorrect = false;
      let readingId: string | undefined;

      if (currentQuestion.kind === 'meaning' || currentQuestion.kind === 'fill_blank') {
        isCorrect = optionIdx === currentQuestion.correctIndex;
        if (!isCorrect) {
          setMistakes((prev) => [
            ...prev,
            {
              id: `${currentQuestion.id}-${prev.length}`,
              prompt:
                currentQuestion.kind === 'meaning'
                  ? currentQuestion.item.term
                  : currentQuestion.sentenceWithBlank,
              userAnswer: currentQuestion.options[optionIdx] ?? '—',
              correctAnswer: currentQuestion.options[currentQuestion.correctIndex] ?? '—',
              explanation: currentQuestion.explanation,
            },
          ]);
        }
      } else if (currentQuestion.kind === 'reading') {
        isCorrect = optionIdx === currentQuestion.passage.correctIndex;
        readingId = currentQuestion.passage.id;
        if (!isCorrect) {
          setMistakes((prev) => [
            ...prev,
            {
              id: `${currentQuestion.id}-${prev.length}`,
              prompt: `${currentQuestion.passage.titleJp} — ${currentQuestion.passage.questionJp}`,
              userAnswer: currentQuestion.passage.options[optionIdx] ?? '—',
              correctAnswer:
                currentQuestion.passage.options[currentQuestion.passage.correctIndex] ?? '—',
              explanation: currentQuestion.passage.explanation,
            },
          ]);
        }
      }

      setScore((prev) => ({
        correct: prev.correct + (isCorrect ? 1 : 0),
        total: prev.total + 1,
      }));
      onRecordQuizResult(isCorrect, readingId);
    },
    [submitted, currentQuestion, onRecordQuizResult]
  );

  const handlePlaceSegment = (segment: string) => {
    if (submitted) return;
    if (placedSlots.includes(segment)) return;
    const nextEmpty = placedSlots.findIndex((s) => s === null);
    if (nextEmpty === -1) return;
    const next = placedSlots.slice();
    next[nextEmpty] = segment;
    setPlacedSlots(next);
  };

  const handleRemoveSlot = (slotIdx: number) => {
    if (submitted) return;
    if (!placedSlots[slotIdx]) return;
    const next = placedSlots.slice();
    next[slotIdx] = null;
    setPlacedSlots(next);
  };

  const handleSubmitStarOrder = () => {
    if (submitted || !currentQuestion || currentQuestion.kind !== 'star_order') return;
    const evalResult = evaluateStarOrderAnswer(currentQuestion.source, placedSlots);
    if (!evalResult.isComplete) return;

    setSubmitted(true);
    const isCorrect = evalResult.isStarCorrect && evalResult.isFullOrderCorrect;
    if (!isCorrect) {
      setMistakes((prev) => [
        ...prev,
        {
          id: `${currentQuestion.id}-${prev.length}`,
          prompt: `Sắp xếp ★ (${currentQuestion.source.grammarPoint})`,
          userAnswer: placedSlots.filter(Boolean).join(' '),
          correctAnswer: currentQuestion.source.fullSentenceJp,
          explanation: currentQuestion.source.explanation,
        },
      ]);
    }
    setScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
    }));
    onRecordQuizResult(isCorrect);
  };

  const handleNext = useCallback(() => {
    stopJapaneseSpeech();
    if (currentIdx + 1 >= questions.length) {
      setIsFinished(true);
      return;
    }
    setCurrentIdx((prev) => prev + 1);
    setSelectedOption(null);
    setPlacedSlots([null, null, null, null]);
    setSubmitted(false);
    setShowReadingVi(false);
  }, [currentIdx, questions.length]);

  // Keyboard shortcuts: 1-4 to pick MCQ/Reading option, Enter for next question
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isFinished || !currentQuestion) return;

      if (submitted && e.key === 'Enter') {
        e.preventDefault();
        handleNext();
        return;
      }

      if (
        !submitted &&
        (currentQuestion.kind === 'meaning' ||
          currentQuestion.kind === 'fill_blank' ||
          currentQuestion.kind === 'reading')
      ) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          const maxLen =
            currentQuestion.kind === 'reading'
              ? currentQuestion.passage.options.length
              : currentQuestion.options.length;
          if (idx >= 0 && idx < maxLen) {
            e.preventDefault();
            handleSubmitChoice(idx);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFinished, currentQuestion, submitted, handleNext, handleSubmitChoice]);

  const renderChoiceBadge = (idx: number) => `${idx + 1}`;

  return (
    <div className="relative space-y-6">
      <WatermarkLayer watermark={watermark} scopeLabel="QUIZ" />
      {/* Mode Selector Bar */}
      <div className="bg-paper border border-hairline rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-ink">
              Luyện tập Quiz & Thi thử JLPT N2
            </h1>
            <p className="text-xs text-ink-muted mt-0.5">
              Chọn dạng bài chuyên biệt, làm đề tổng hợp hoặc thi trực tiếp từ bài báo & đề cũ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!isFinished && questions.length > 0 && (
              <div className="text-xs text-ink-muted font-mono tabular-nums">
                Câu {currentIdx + 1}/{questions.length} · Đúng {score.correct}/{score.total}
              </div>
            )}
            <button
              type="button"
              data-testid="quiz-open-source-generator"
              onClick={onOpenGenerator}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
            >
              <Newspaper className="w-3.5 h-3.5" />
              <span>+ Sinh đề từ bài báo / đề cũ</span>
            </button>
          </div>
        </div>

        {activeSourceExam && (
          <div
            data-testid="active-source-exam-banner"
            className="bg-subtle border border-indigo-jp/30 rounded-lg p-3.5 sm:p-4 space-y-2.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-jp">
                  Đang làm đề sinh từ nguồn thực tế · {activeSourceExam.sourceLabel}
                </p>
                <p className="text-sm font-semibold text-ink">{activeSourceExam.title}</p>
                {activeSourceExam.sourceSummaryVi && (
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {activeSourceExam.sourceSummaryVi}
                  </p>
                )}
              </div>
              {onClearSourceExam && (
                <button
                  type="button"
                  onClick={onClearSourceExam}
                  className="px-3 py-1.5 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Quay lại chế độ thường
                </button>
              )}
            </div>

            {activeSourceExam.citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-hairline text-xs">
                <span className="text-ink-muted">Nguồn tham khảo:</span>
                {activeSourceExam.citations.slice(0, 4).map((cite) => (
                  <a
                    key={cite.uri}
                    href={cite.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-jp hover:underline max-w-[260px] truncate"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{cite.title}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        <div
          role="tablist"
          aria-label="Chọn chế độ luyện thi"
          className="grid grid-cols-2 sm:grid-cols-5 gap-2"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = !activeSourceExam && mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectMode(opt.id)}
                className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-jp text-white border-indigo-jp'
                    : 'bg-subtle text-ink border-hairline hover:border-indigo-jp/50'
                }`}
              >
                <span className="block text-xs font-semibold whitespace-nowrap truncate">
                  {opt.label}
                </span>
                <span
                  className={`block text-[11px] mt-0.5 truncate ${
                    active ? 'text-white/80' : 'text-ink-muted'
                  }`}
                >
                  {opt.subtitle}
                </span>
              </button>
            );
          })}
        </div>

        {!activeSourceExam && supportsPackAndTopicFilter && (
          <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                <span className="whitespace-nowrap">Gói học:</span>
                <select
                  aria-label="Chọn gói bài học luyện thi"
                  value={packFilter}
                  onChange={(e) => {
                    setPackFilter(e.target.value);
                    setTopicFilter('all');
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[260px] sm:max-w-[300px] truncate"
                >
                  <option value="all">Toàn kho ({items.length.toLocaleString('vi-VN')} mục)</option>
                  {(['kanji', 'vocab', 'grammar'] as const).map((sk) => {
                    const group = studyPacks.filter((p) => p.skill === sk);
                    if (group.length === 0) return null;
                    return (
                      <optgroup key={sk} label={`${SKILL_LABELS[sk]} (${group.length} gói)`}>
                        {group.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.itemCount})
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </label>

              {availableTopics.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                  <span className="whitespace-nowrap">Chủ đề:</span>
                  <select
                    aria-label="Chọn chủ đề luyện trắc nghiệm"
                    value={topicFilter}
                    onChange={(e) => setTopicFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[260px] sm:max-w-[300px] truncate"
                  >
                    <option value="all">Mọi chủ đề ({availableTopics.length})</option>
                    {availableTopics.map((t) => (
                      <option key={t.topic} value={t.topic}>
                        {t.topic} ({t.count})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSessionNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-jp hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Đổi bộ câu hỏi</span>
            </button>
          </div>
        )}
      </div>

      {/* Finished Screen with Mistakes Breakdown */}
      {isFinished ? (
        <section className="max-w-3xl mx-auto bg-paper border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-indigo-jp/10 text-indigo-jp">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-ink">Hoàn thành bài luyện tập</h2>
              <p className="text-sm text-ink-muted">
                Kết quả đã được ghi nhận vào nhật ký ôn thi JLPT N2 hôm nay.
              </p>
            </div>
          </div>

          <div className="py-5 border-y border-hairline flex items-center justify-center gap-10">
            <div className="text-center">
              <p className="text-xs text-ink-muted">Số câu đúng</p>
              <p className="mt-1 font-mono text-3xl font-medium text-ink tabular-nums">
                {score.correct}/{score.total}
              </p>
            </div>
            <div className="h-10 w-px bg-hairline" aria-hidden="true" />
            <div className="text-center">
              <p className="text-xs text-ink-muted">Tỷ lệ chính xác</p>
              <p className="mt-1 font-mono text-3xl font-medium text-indigo-jp tabular-nums">
                {score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0}%
              </p>
            </div>
          </div>

          {mistakes.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-ink">
                Xem lại các câu chưa chính xác ({mistakes.length})
              </h3>
              <div className="divide-y divide-hairline border border-hairline rounded-lg overflow-hidden">
                {mistakes.map((m) => (
                  <div key={m.id} className="p-4 bg-subtle/50 space-y-1.5 text-xs">
                    <p className="font-jp text-sm font-semibold text-ink">{m.prompt}</p>
                    <p className="text-hanko">
                      Bạn chọn: <span className="font-medium">{m.userAnswer}</span>
                    </p>
                    <p className="text-pine">
                      Đáp án đúng: <span className="font-medium">{m.correctAnswer}</span>
                    </p>
                    {m.explanation && (
                      <p className="text-ink-muted leading-relaxed pt-1">{m.explanation}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setSessionNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{activeSourceExam ? 'Làm lại đề này' : 'Tạo đề luyện tập mới'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenGenerator}
              className="px-4 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg cursor-pointer transition-colors"
            >
              Sinh đề mới từ bài báo & đề cũ
            </button>
          </div>
        </section>
      ) : !currentQuestion ? (
        <section className="max-w-2xl mx-auto bg-paper border border-hairline rounded-xl p-8 text-center space-y-4">
          <h2 className="text-base font-semibold text-ink">
            Chưa đủ dữ liệu cho dạng bài hoặc bộ lọc này
          </h2>
          <p className="text-sm text-ink-muted">
            Hãy chuyển phạm vi về Toàn kho hoặc dùng công cụ Tạo bài AI để bổ sung thêm câu hỏi.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {(packFilter !== 'all' || topicFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setPackFilter('all');
                  setTopicFilter('all');
                }}
                className="px-5 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer"
              >
                Luyện trên toàn kho
              </button>
            )}
            <button
              type="button"
              onClick={onOpenGenerator}
              className="px-5 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg cursor-pointer"
            >
              Mở trình tạo gói bài học AI
            </button>
          </div>
        </section>
      ) : currentQuestion.kind === 'meaning' || currentQuestion.kind === 'fill_blank' ? (
        /* Meaning / Reading MCQ and Fill-in-the-Blank */
        <div className="max-w-3xl mx-auto space-y-3">
          <section className="bg-paper border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between gap-4 text-xs text-ink-muted">
              <span>
                {currentQuestion.kind === 'meaning'
                  ? currentQuestion.promptMode === 'term_to_reading'
                    ? 'Trắc nghiệm cách đọc Hiragana'
                    : 'Trắc nghiệm chọn nghĩa tiếng Việt'
                  : 'Điền từ / ngữ pháp vào chỗ trống'}
                {' · '}
                {SKILL_LABELS[currentQuestion.item.skill]}
                {' · '}
                {currentQuestion.item.topic}
              </span>
              <button
                type="button"
                onClick={() =>
                  speakJapanese(
                    currentQuestion.kind === 'fill_blank'
                      ? currentQuestion.item.exampleJp
                      : currentQuestion.item.term,
                    speechRate
                  )
                }
                aria-label="Nghe phát âm tiếng Nhật"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-jp hover:underline whitespace-nowrap cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Nghe phát âm</span>
              </button>
            </div>

            <div className="py-4 border-y border-hairline space-y-2">
              {currentQuestion.kind === 'meaning' ? (
                <>
                  <p className="font-jp text-3xl sm:text-4xl font-bold text-ink">
                    {currentQuestion.item.term}
                  </p>
                  {currentQuestion.promptMode === 'term_to_meaning' &&
                    currentQuestion.item.reading !== currentQuestion.item.term && (
                      <p className="font-jp text-sm text-ink-muted">{currentQuestion.item.reading}</p>
                    )}
                </>
              ) : (
                <>
                  <p className="font-jp text-xl sm:text-2xl font-medium text-ink leading-relaxed">
                    {currentQuestion.sentenceWithBlank}
                  </p>
                  {submitted && (
                    <p className="text-sm text-ink-muted">{currentQuestion.translationVi}</p>
                  )}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = selectedOption === idx;
                const isCorrectChoice = idx === currentQuestion.correctIndex;
                let btnStyle =
                  'bg-subtle border-hairline text-ink hover:border-indigo-jp';
                if (submitted) {
                  if (isCorrectChoice) {
                    btnStyle = 'bg-pine/12 border-pine text-pine';
                  } else if (isSelected && !isCorrectChoice) {
                    btnStyle = 'bg-hanko/12 border-hanko text-hanko';
                  } else {
                    btnStyle = 'bg-subtle/50 border-hairline text-ink-muted';
                  }
                }

                return (
                  <button
                    key={`${opt}-${idx}`}
                    type="button"
                    disabled={submitted}
                    onClick={() => handleSubmitChoice(idx)}
                    className={`flex items-start gap-3 p-4 rounded-lg border text-left transition-colors ${btnStyle} ${
                      submitted ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold w-6 h-6 rounded border border-current/25 inline-flex items-center justify-center shrink-0 mt-0.5">
                      {renderChoiceBadge(idx)}
                    </span>
                    <span
                      className={`text-sm sm:text-base leading-snug ${
                        currentQuestion.kind === 'fill_blank' ||
                        (currentQuestion.kind === 'meaning' &&
                          currentQuestion.promptMode === 'term_to_reading')
                          ? 'font-jp'
                          : 'font-medium'
                      }`}
                    >
                      {opt}
                    </span>
                  </button>
                );
              })}
            </div>

            {submitted && (
              <div className="bg-subtle border border-hairline rounded-lg p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {selectedOption === currentQuestion.correctIndex ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-pine" />
                      <span className="text-pine">Chính xác</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4 text-hanko" />
                      <span className="text-hanko">Chưa chính xác</span>
                    </>
                  )}
                </div>
                <p className="text-sm text-ink leading-relaxed">
                  {currentQuestion.explanation}
                </p>
                {currentQuestion.item.exampleJp.trim() !== '' && (
                  <p className="font-jp text-sm text-ink pt-2 border-t border-hairline">
                    {currentQuestion.item.exampleJp}
                    {currentQuestion.item.exampleVi && (
                      <span className="block font-sans text-xs text-ink-muted mt-1">
                        {currentQuestion.item.exampleVi}
                      </span>
                    )}
                  </p>
                )}

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
                  >
                    <span>{currentIdx + 1 >= questions.length ? 'Xem kết quả' : 'Câu tiếp theo'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </section>

          <p className="text-center text-[11px] text-ink-muted">
            Phím tắt: <span className="font-mono text-ink">1–4</span> Chọn đáp án ·{' '}
            <span className="font-mono text-ink">Enter</span> Câu tiếp theo
          </p>
        </div>
      ) : currentQuestion.kind === 'star_order' ? (
        /* JLPT Mondai 8 ★ Star Sentence Ordering */
        (() => {
          const sq = currentQuestion.source;
          const evalRes = evaluateStarOrderAnswer(sq, placedSlots);

          return (
            <section className="max-w-3xl mx-auto bg-paper border border-hairline rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>
                  Bài tập sắp xếp câu dấu sao ★ (Mondai 8) · {sq.topic}
                </span>
                <span className="font-medium text-hanko">
                  Xếp 4 cụm từ theo thứ tự đúng và xác định vị trí ★
                </span>
              </div>

              {/* Sentence frame with 4 interactive slots */}
              <div className="bg-subtle border border-hairline rounded-lg p-5 space-y-4">
                <div className="font-jp text-lg sm:text-xl leading-loose text-ink flex flex-wrap items-center gap-2">
                  <span>{sq.promptBefore}</span>
                  {[0, 1, 2, 3].map((slotIdx) => {
                    const isStar = slotIdx === sq.starIndex;
                    const value = placedSlots[slotIdx];
                    const matchesSlot = submitted && value === sq.correctSegments[slotIdx];
                    let slotClasses = isStar
                      ? 'border-2 border-dashed border-hanko bg-hanko/8 text-ink'
                      : 'border-2 border-dashed border-indigo-jp/40 bg-paper text-ink';

                    if (submitted) {
                      slotClasses = matchesSlot
                        ? 'border-2 border-solid border-pine bg-pine/12 text-pine'
                        : 'border-2 border-solid border-hanko bg-hanko/12 text-hanko';
                    }

                    return (
                      <button
                        key={slotIdx}
                        type="button"
                        disabled={submitted || !value}
                        onClick={() => handleRemoveSlot(slotIdx)}
                        aria-label={
                          value
                            ? `Bỏ "${value}" khỏi ô ${slotIdx + 1}${isStar ? ' (dấu sao ★)' : ''}`
                            : `Ô trống số ${slotIdx + 1}${isStar ? ' (dấu sao ★)' : ''}`
                        }
                        className={`min-w-[108px] px-3 py-1.5 rounded-md text-center text-base font-jp ${slotClasses} ${
                          value && !submitted ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                        }`}
                      >
                        {value ? (
                          <span className="inline-flex items-center gap-1.5">
                            {isStar && (
                              <Star className="w-3.5 h-3.5 text-hanko fill-hanko shrink-0" />
                            )}
                            <span>{value}</span>
                            {submitted &&
                              (matchesSlot ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-pine shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-hanko shrink-0" />
                              ))}
                          </span>
                        ) : isStar ? (
                          <span className="inline-flex items-center gap-1 text-hanko font-sans text-xs font-semibold">
                            <Star className="w-3.5 h-3.5 fill-hanko" />
                            <span>Vị trí ★</span>
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-ink-muted">Ô {slotIdx + 1}</span>
                        )}
                      </button>
                    );
                  })}
                  <span>{sq.promptAfter}</span>
                </div>
              </div>

              {/* Clickable Phrase Bank */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <span>Chọn lần lượt 4 mảnh câu để ghép vào ô trống (bấm vào ô đã điền để gỡ ra)</span>
                  {!submitted && (
                    <button
                      type="button"
                      onClick={() => setPlacedSlots([null, null, null, null])}
                      className="text-indigo-jp hover:underline cursor-pointer"
                    >
                      Đặt lại thứ tự
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQuestion.shuffledOptions.map((seg, idx) => {
                    const used = placedSlots.includes(seg);
                    return (
                      <button
                        key={`${seg}-${idx}`}
                        type="button"
                        disabled={used || submitted}
                        onClick={() => handlePlaceSegment(seg)}
                        className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition-colors ${
                          used
                            ? 'bg-subtle/60 border-hairline text-ink-muted/60 cursor-default'
                            : 'bg-paper border-hairline hover:border-indigo-jp text-ink cursor-pointer'
                        }`}
                      >
                        <span className="font-mono text-xs font-semibold w-6 h-6 rounded border border-hairline inline-flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-jp text-base">{seg}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!submitted ? (
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={!evalRes.isComplete}
                    onClick={handleSubmitStarOrder}
                    className={`px-6 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      evalRes.isComplete
                        ? 'bg-indigo-jp hover:bg-indigo-jp-hover text-white cursor-pointer'
                        : 'bg-subtle text-ink-muted cursor-not-allowed'
                    }`}
                  >
                    Kiểm tra đáp án ★
                  </button>
                </div>
              ) : (
                <div className="bg-subtle border border-hairline rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {evalRes.isFullOrderCorrect ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-pine" />
                          <span className="text-pine">
                            Chính xác hoàn toàn (cả thứ tự câu lẫn vị trí ★)
                          </span>
                        </>
                      ) : evalRes.isStarCorrect ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-ochre" />
                          <span className="text-ochre">
                            Đúng vị trí ★ ({evalRes.expectedStarSegment}), nhưng thứ tự các ô còn lại chưa chuẩn
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-hanko" />
                          <span className="text-hanko">
                            Chưa chính xác — đáp án vị trí ★ là 「{evalRes.expectedStarSegment}」
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => speakJapanese(sq.fullSentenceJp, speechRate)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-jp hover:underline cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Nghe câu hoàn chỉnh</span>
                    </button>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-hairline">
                    <p className="text-xs font-medium text-ink-muted">
                      Thứ tự chuẩn ({sq.grammarPoint}):
                    </p>
                    <p className="font-jp text-base text-ink leading-relaxed">
                      {sq.fullSentenceJp}
                    </p>
                    <p className="text-sm text-ink-muted">{sq.translationVi}</p>
                  </div>

                  <p className="text-sm text-ink leading-relaxed pt-2 border-t border-hairline">
                    <strong className="font-semibold text-indigo-jp">Giải thích cấu trúc: </strong>
                    {sq.explanation}
                  </p>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleNext}
                      className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
                    >
                      <span>{currentIdx + 1 >= questions.length ? 'Xem kết quả' : 'Câu tiếp theo'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })()
      ) : (
        /* Short Reading Comprehension (Dokkai) */
        (() => {
          const p = currentQuestion.passage;
          return (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Japanese Reading Passage */}
              <article className="lg:col-span-7 bg-paper border border-hairline rounded-xl p-6 sm:p-8 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-hairline">
                  <div>
                    <p className="text-xs text-ink-muted">Đọc hiểu ngắn N2 · {p.topic}</p>
                    <h2 className="mt-1 font-jp text-xl font-bold text-ink">{p.titleJp}</h2>
                    {submitted && (
                      <p className="text-xs text-ink-muted mt-0.5">{p.titleVi}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakJapanese(p.passageJp, speechRate)}
                      aria-label="Nghe đọc đoạn văn tiếng Nhật"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-indigo-jp" />
                      <span>Nghe đoạn văn</span>
                    </button>

                    {submitted && (
                      <button
                        type="button"
                        onClick={() => setShowReadingVi((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Languages className="w-3.5 h-3.5" />
                        <span>{showReadingVi ? 'Ẩn bản dịch' : 'Xem bản dịch'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="font-jp text-base sm:text-[17px] leading-[1.95] text-ink whitespace-pre-line">
                  {p.passageJp}
                </div>

                {submitted && showReadingVi && (
                  <div className="bg-subtle border border-hairline rounded-lg p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-indigo-jp">Bản dịch tham khảo</p>
                    <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line">
                      {p.passageVi}
                    </p>
                  </div>
                )}

                {submitted && p.keyVocab.length > 0 && (
                  <div className="pt-4 border-t border-hairline space-y-2.5">
                    <p className="text-xs font-semibold text-ink-muted">
                      Từ vựng trọng điểm trong bài đọc
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {p.keyVocab.map((kv, i) => (
                        <div
                          key={`${kv.term}-${i}`}
                          className="bg-subtle border border-hairline rounded-lg px-3 py-2 text-xs"
                        >
                          <span className="font-jp font-semibold text-ink">{kv.term}</span>
                          <span className="font-jp text-ink-muted ml-1.5">（{kv.reading}）</span>
                          <span className="block text-ink-muted mt-0.5">{kv.meaning}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>

              {/* Right: Comprehension Question & Explanation */}
              <div className="lg:col-span-5 bg-paper border border-hairline rounded-xl p-6 space-y-5">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-ink-muted">Câu hỏi đọc hiểu</p>
                  <p className="font-jp text-base font-semibold text-ink leading-relaxed">
                    {p.questionJp}
                  </p>
                  {submitted && <p className="text-xs text-ink-muted">{p.questionVi}</p>}
                </div>

                <div className="space-y-2.5">
                  {p.options.map((opt, idx) => {
                    const isSelected = selectedOption === idx;
                    const isCorrectChoice = idx === p.correctIndex;
                    let cls =
                      'bg-subtle border-hairline text-ink hover:border-indigo-jp';
                    if (submitted) {
                      if (isCorrectChoice) {
                        cls = 'bg-pine/12 border-pine text-pine';
                      } else if (isSelected && !isCorrectChoice) {
                        cls = 'bg-hanko/12 border-hanko text-hanko';
                      } else {
                        cls = 'bg-subtle/50 border-hairline text-ink-muted';
                      }
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={submitted}
                        onClick={() => handleSubmitChoice(idx)}
                        className={`w-full flex items-start gap-3 p-3.5 rounded-lg border text-left transition-colors ${cls} ${
                          submitted ? 'cursor-default' : 'cursor-pointer'
                        }`}
                      >
                        <span className="font-mono text-xs font-semibold w-5 h-5 rounded border border-current/30 inline-flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span className="font-jp text-sm leading-relaxed">{opt}</span>
                      </button>
                    );
                  })}
                </div>

                {submitted && (
                  <div className="bg-subtle border border-hairline rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {selectedOption === p.correctIndex ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-pine" />
                          <span className="text-pine">Đáp án chính xác</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-hanko" />
                          <span className="text-hanko">
                            Chưa chính xác — Đáp án đúng là ({p.correctIndex + 1})
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-ink leading-relaxed">{p.explanation}</p>
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
                      >
                        <span>
                          {currentIdx + 1 >= questions.length ? 'Xem kết quả' : 'Bài tiếp theo'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })()
      )}
    </div>
  );
}
