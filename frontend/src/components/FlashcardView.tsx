import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  RotateCcw,
  Shuffle,
  Undo2,
  Volume2,
} from 'lucide-react';
import {
  ReviewRating,
  SKILL_LABELS,
  SrsRecord,
  STATUS_LABELS,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from '../types/jlpt';
import { formatDateISO, isItemDueForReview } from '../utils/srs';
import { getJapaneseSpeechSupport, speakJapanese, stopJapaneseSpeech } from '../utils/speech';
import { compareTopicNames } from '../utils/importExport';
import {
  getAdaptiveTermSizeClass,
  previewNextIntervals,
  shuffleIds,
} from '../utils/studyAnalytics';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface FlashcardViewProps {
  items: StudyItem[];
  packs: StudyPackMeta[];
  initialPackId?: string;
  speechRate: number;
  watermark?: WatermarkIdentity;
  onChangeSpeechRate: (rate: number) => void;
  onGradeItem: (itemId: string, rating: ReviewRating) => void;
  onRestoreItemSrs: (itemId: string, previousSrs: SrsRecord, ratingUndone: ReviewRating) => void;
  onOpenGenerator: () => void;
}

type QueueFilter = 'due' | 'weak' | 'all';
type BatchSizeOption = 20 | 50 | 'all';
type OrderMode = 'priority' | 'shuffle';

interface SessionStats {
  reviewed: number;
  mastered: number;
  hard: number;
  forgot: number;
}

interface UndoEntry {
  itemId: string;
  previousSrs: SrsRecord;
  rating: ReviewRating;
  prevSessionIds: string[];
  prevIndex: number;
  prevStats: SessionStats;
}

export function FlashcardView({
  items,
  packs,
  initialPackId = 'all',
  speechRate,
  watermark,
  onChangeSpeechRate,
  onGradeItem,
  onRestoreItemSrs,
  onOpenGenerator,
}: FlashcardViewProps) {
  const [skillFilter, setSkillFilter] = useState<'all' | StudySkillType>('all');
  const [packFilter, setPackFilter] = useState<string>(initialPackId);
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('due');
  const [batchSize, setBatchSize] = useState<BatchSizeOption>(20);
  const [orderMode, setOrderMode] = useState<OrderMode>('priority');
  const [showFuriganaFront, setShowFuriganaFront] = useState<boolean>(false);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(false);
  const [sessionNonce, setSessionNonce] = useState<number>(0);

  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [speakingTarget, setSpeakingTarget] = useState<'term' | 'example' | null>(null);
  const [sessionStats, setSessionStats] = useState<SessionStats>({
    reviewed: 0,
    mastered: 0,
    hard: 0,
    forgot: 0,
  });
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  const todayISO = formatDateISO(new Date());

  const studyPacks = useMemo(
    () =>
      packs.filter(
        (p) => p.skill !== 'reading' && (skillFilter === 'all' || p.skill === skillFilter)
      ),
    [packs, skillFilter]
  );

  // Sync pack filter if launched from a specific pack on Dashboard/Generator
  useEffect(() => {
    if (initialPackId && initialPackId !== 'all') {
      const targetPack = packs.find((p) => p.id === initialPackId);
      if (targetPack && targetPack.skill !== 'reading') {
        setSkillFilter(targetPack.skill);
      }
      setPackFilter(initialPackId);
      setTopicFilter('all');
      setQueueFilter('all');
    }
  }, [initialPackId, packs]);

  // Reset pack filter if current pack is no longer in studyPacks after skill switch
  useEffect(() => {
    if (packFilter !== 'all' && !studyPacks.some((p) => p.id === packFilter)) {
      setPackFilter('all');
    }
  }, [studyPacks, packFilter]);

  // Dynamic list of topics available for current skill & pack selection
  const availableTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (skillFilter !== 'all' && item.skill !== skillFilter) continue;
      if (packFilter !== 'all' && item.packId !== packFilter) continue;
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => compareTopicNames(a, b))
      .map(([topic, count]) => ({ topic, count }));
  }, [items, skillFilter, packFilter]);

  // Reset topic filter if current topic is no longer in availableTopics
  useEffect(() => {
    if (topicFilter !== 'all' && !availableTopics.some((t) => t.topic === topicFilter)) {
      setTopicFilter('all');
    }
  }, [availableTopics, topicFilter]);

  // Build filtered pool whenever filters change
  const filteredPool = useMemo(() => {
    return items.filter((item) => {
      if (skillFilter !== 'all' && item.skill !== skillFilter) return false;
      if (packFilter !== 'all' && item.packId !== packFilter) return false;
      if (topicFilter !== 'all' && item.topic !== topicFilter) return false;
      if (queueFilter === 'due') return isItemDueForReview(item, todayISO);
      if (queueFilter === 'weak') return item.srs.status === 'forgot' || item.srs.status === 'hard';
      return true;
    });
  }, [items, skillFilter, packFilter, topicFilter, queueFilter, todayISO]);

  const buildQueueIds = useCallback(
    (pool: StudyItem[]) => {
      const priority: Record<string, number> = { forgot: 0, hard: 1, new: 2, mastered: 3 };
      const ids =
        orderMode === 'shuffle'
          ? shuffleIds(pool.map((i) => i.id))
          : pool
              .slice()
              .sort((a, b) => (priority[a.srs.status] ?? 2) - (priority[b.srs.status] ?? 2))
              .map((i) => i.id);
      return batchSize === 'all' ? ids : ids.slice(0, batchSize);
    },
    [orderMode, batchSize]
  );

  // Reset session queue when filter criteria, batch size, order mode, or restart trigger changes
  useEffect(() => {
    setSessionIds(buildQueueIds(filteredPool));
    setCurrentIndex(0);
    setIsFlipped(false);
    setSessionStats({ reviewed: 0, mastered: 0, hard: 0, forgot: 0 });
    setUndoStack([]);
    stopJapaneseSpeech();
  }, [skillFilter, packFilter, topicFilter, queueFilter, batchSize, orderMode, sessionNonce]);

  // If new items arrive (e.g. built-in deck hydration) before review begins, sync queue
  useEffect(() => {
    const targetLen = batchSize === 'all' ? filteredPool.length : Math.min(batchSize, filteredPool.length);
    if (sessionStats.reviewed === 0 && targetLen !== sessionIds.length) {
      setSessionIds(buildQueueIds(filteredPool));
      setCurrentIndex(0);
    }
  }, [filteredPool, sessionIds.length, sessionStats.reviewed, batchSize, buildQueueIds]);

  const itemMap = useMemo(() => {
    const map = new Map<string, StudyItem>();
    items.forEach((it) => map.set(it.id, it));
    return map;
  }, [items]);

  const currentCardId = sessionIds[currentIndex];
  const currentCard = currentCardId ? itemMap.get(currentCardId) : undefined;
  const isSessionComplete = sessionIds.length > 0 && currentIndex >= sessionIds.length;
  const intervalPreviews = useMemo(
    () => (currentCard ? previewNextIntervals(currentCard, todayISO) : null),
    [currentCard, todayISO]
  );

  const handleSpeak = useCallback(
    (text: string, target: 'term' | 'example') => {
      const support = getJapaneseSpeechSupport();
      if (!support.supported) {
        setSpeechNotice('Trình duyệt hiện tại không hỗ trợ Web Speech API.');
        return;
      }
      setSpeechNotice(null);
      speakJapanese(
        text,
        speechRate,
        () => setSpeakingTarget(target),
        () => setSpeakingTarget(null)
      );
    },
    [speechRate]
  );

  // Optional auto-read when moving to a new card
  useEffect(() => {
    if (autoSpeak && currentCard && !isFlipped) {
      handleSpeak(currentCard.term, 'term');
    }
  }, [autoSpeak, currentCard?.id, currentIndex]);

  const handleGrade = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard) return;
      stopJapaneseSpeech();

      // Capture snapshot for Undo before mutating
      const snapshot: UndoEntry = {
        itemId: currentCard.id,
        previousSrs: { ...currentCard.srs },
        rating,
        prevSessionIds: sessionIds.slice(),
        prevIndex: currentIndex,
        prevStats: { ...sessionStats },
      };
      setUndoStack((prev) => [...prev.slice(-19), snapshot]);

      onGradeItem(currentCard.id, rating);

      setSessionStats((prev) => ({
        reviewed: prev.reviewed + 1,
        mastered: prev.mastered + (rating === 'mastered' ? 1 : 0),
        hard: prev.hard + (rating === 'hard' ? 1 : 0),
        forgot: prev.forgot + (rating === 'forgot' ? 1 : 0),
      }));

      // If user clicked 'Quên', re-queue the card near the end of this session for active recall
      if (rating === 'forgot') {
        setSessionIds((prev) => {
          const insertAt = Math.min(prev.length, currentIndex + 4);
          const next = prev.slice();
          next.splice(insertAt, 0, currentCard.id);
          return next;
        });
      }

      setIsFlipped(false);
      setCurrentIndex((prev) => prev + 1);
    },
    [currentCard, currentIndex, onGradeItem, sessionIds, sessionStats]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    stopJapaneseSpeech();
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    onRestoreItemSrs(last.itemId, last.previousSrs, last.rating);
    setSessionIds(last.prevSessionIds);
    setCurrentIndex(last.prevIndex);
    setSessionStats(last.prevStats);
    setIsFlipped(true);
  }, [undoStack, onRestoreItemSrs]);

  // Keyboard shortcuts: Space to flip, 1/2/3 to grade, R to speak, Z to undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.metaKey && undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (!currentCard) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleSpeak(currentCard.term, 'term');
      } else if (isFlipped && e.key === '1') {
        e.preventDefault();
        handleGrade('forgot');
      } else if (isFlipped && e.key === '2') {
        e.preventDefault();
        handleGrade('hard');
      } else if (isFlipped && e.key === '3') {
        e.preventDefault();
        handleGrade('mastered');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, isFlipped, handleGrade, handleSpeak, handleUndo, undoStack.length]);

  const handleNextBatch = () => {
    setSessionNonce((n) => n + 1);
  };

  return (
    <div className="relative space-y-6">
      <WatermarkLayer watermark={watermark} scopeLabel="FLASHCARD" />
      {/* Top Workspace Toolbar */}
      <div className="bg-paper border border-hairline rounded-xl px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Skill segmented filter */}
            <div
              role="group"
              aria-label="Lọc theo kỹ năng"
              className="inline-flex items-center p-0.5 bg-subtle border border-hairline rounded-lg"
            >
              {(['all', 'kanji', 'vocab', 'grammar'] as const).map((sk) => (
                <button
                  key={sk}
                  type="button"
                  onClick={() => setSkillFilter(sk)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    skillFilter === sk
                      ? 'bg-paper text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {sk === 'all' ? 'Tất cả' : SKILL_LABELS[sk]}
                </button>
              ))}
            </div>

            {/* Queue mode filter */}
            <div
              role="group"
              aria-label="Lọc trạng thái ôn"
              className="inline-flex items-center p-0.5 bg-subtle border border-hairline rounded-lg"
            >
              {(
                [
                  { id: 'due', label: 'Đến hạn' },
                  { id: 'weak', label: 'Quên & Khó' },
                  { id: 'all', label: 'Toàn bộ' },
                ] as const
              ).map((qm) => (
                <button
                  key={qm.id}
                  type="button"
                  onClick={() => setQueueFilter(qm.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    queueFilter === qm.id
                      ? 'bg-paper text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {qm.label}
                </button>
              ))}
            </div>

            {/* Session batch size selector */}
            <div
              role="group"
              aria-label="Số thẻ mỗi phiên"
              className="inline-flex items-center p-0.5 bg-subtle border border-hairline rounded-lg"
            >
              {(
                [
                  { id: 20, label: '20 thẻ' },
                  { id: 50, label: '50 thẻ' },
                  { id: 'all', label: 'Tất cả' },
                ] as const
              ).map((bs) => (
                <button
                  key={String(bs.id)}
                  type="button"
                  onClick={() => setBatchSize(bs.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    batchSize === bs.id
                      ? 'bg-paper text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {bs.label}
                </button>
              ))}
            </div>
          </div>

          {/* Speech speed, auto-speak, shuffle & Furigana controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setOrderMode((prev) => (prev === 'priority' ? 'shuffle' : 'priority'))
              }
              title="Đổi giữa ưu tiên thẻ yếu và trộn ngẫu nhiên"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                orderMode === 'shuffle'
                  ? 'bg-indigo-jp text-white border-indigo-jp'
                  : 'text-ink bg-subtle hover:bg-surface-hover border-hairline'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>{orderMode === 'shuffle' ? 'Đang trộn' : 'Trộn thẻ'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFuriganaFront((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
            >
              {showFuriganaFront ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{showFuriganaFront ? 'Hiện Hiragana' : 'Ẩn Hiragana'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoSpeak((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                autoSpeak
                  ? 'bg-indigo-jp text-white border-indigo-jp'
                  : 'text-ink bg-subtle hover:bg-surface-hover border-hairline'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Tự đọc</span>
            </button>

            <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted whitespace-nowrap">
              <select
                aria-label="Tốc độ phát âm tiếng Nhật"
                value={speechRate}
                onChange={(e) => onChangeSpeechRate(Number(e.target.value))}
                className="px-2 py-1.5 text-xs font-mono text-ink bg-subtle border border-hairline rounded-lg"
              >
                <option value={0.75}>0.75x</option>
                <option value={0.95}>1.0x</option>
                <option value={1.15}>1.2x</option>
              </select>
            </label>
          </div>
        </div>

        {/* Second row: Pack & Topic selectors */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-hairline">
          <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <span className="whitespace-nowrap">Gói học:</span>
            <select
              aria-label="Chọn gói bài học"
              value={packFilter}
              onChange={(e) => {
                setPackFilter(e.target.value);
                setTopicFilter('all');
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[300px] sm:max-w-[360px] truncate"
            >
              <option value="all">Mọi gói bài học ({studyPacks.length})</option>
              {skillFilter === 'all' ? (
                (['kanji', 'vocab', 'grammar'] as const).map((sk) => {
                  const groupPacks = studyPacks.filter((p) => p.skill === sk);
                  if (groupPacks.length === 0) return null;
                  return (
                    <optgroup key={sk} label={`${SKILL_LABELS[sk]} (${groupPacks.length} gói)`}>
                      {groupPacks.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.itemCount})
                        </option>
                      ))}
                    </optgroup>
                  );
                })
              ) : (
                studyPacks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.itemCount})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <span className="whitespace-nowrap">Chủ đề / Ngày:</span>
            <select
              aria-label="Chọn chủ đề bài học"
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[300px] sm:max-w-[340px] truncate"
            >
              <option value="all">Mọi chủ đề ({availableTopics.length})</option>
              {availableTopics.map((t) => (
                <option key={t.topic} value={t.topic}>
                  {t.topic} ({t.count})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {speechNotice && (
        <p className="text-xs text-ochre bg-paper border border-hairline rounded-lg px-4 py-2.5">
          {speechNotice}
        </p>
      )}

      {/* Main Flashcard Stage */}
      {isSessionComplete ? (
        <section className="max-w-2xl mx-auto bg-paper border border-hairline rounded-xl p-8 text-center space-y-6">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-pine/10 text-pine">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-ink">
              Hoàn thành phiên ôn tập Flashcard
            </h2>
            <p className="text-sm text-ink-muted">
              Tiến độ Spaced Repetition đã được tự động lưu vào trình duyệt.
              {filteredPool.length > 0 && batchSize !== 'all' && (
                <> Còn <strong className="font-mono text-ink">{filteredPool.length.toLocaleString('vi-VN')}</strong> thẻ khớp bộ lọc.</>
              )}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 py-4 border-y border-hairline">
            <div>
              <p className="text-xs text-ink-muted">Đã thuộc</p>
              <p className="mt-1 font-mono text-2xl font-medium text-pine tabular-nums">
                {sessionStats.mastered}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Đánh dấu Khó</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ochre tabular-nums">
                {sessionStats.hard}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Cần ôn lại (Quên)</p>
              <p className="mt-1 font-mono text-2xl font-medium text-hanko tabular-nums">
                {sessionStats.forgot}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3">
            {filteredPool.length > 0 && (
              <button
                type="button"
                onClick={handleNextBatch}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>
                  {batchSize === 'all'
                    ? 'Ôn lại toàn bộ bộ thẻ'
                    : `Học tiếp ${Math.min(batchSize, filteredPool.length)} thẻ`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setQueueFilter('all');
                setSessionNonce((n) => n + 1);
              }}
              className="px-4 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg cursor-pointer transition-colors"
            >
              Ôn toàn bộ mục này
            </button>
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
                <span>Hoàn tác thẻ cuối</span>
              </button>
            )}
          </div>
        </section>
      ) : !currentCard ? (
        <section className="max-w-2xl mx-auto bg-paper border border-hairline rounded-xl p-8 text-center space-y-5">
          <h2 className="text-lg font-semibold text-ink">
            Không có thẻ nào khớp với bộ lọc hiện tại
          </h2>
          <p className="text-sm text-ink-muted">
            {queueFilter === 'due'
              ? 'Bạn đã hoàn thành hết các thẻ cần ôn hôm nay trong mục này.'
              : 'Hãy đổi bộ lọc sang Toàn bộ thẻ hoặc dùng Gemini AI để tạo thêm gói bài học N2.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSkillFilter('all');
                setPackFilter('all');
                setTopicFilter('all');
                setQueueFilter('all');
              }}
              className="px-5 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
            >
              Xem toàn bộ thẻ trong kho
            </button>
            <button
              type="button"
              onClick={onOpenGenerator}
              className="px-4 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg cursor-pointer transition-colors"
            >
              Tạo gói bài mới bằng AI
            </button>
          </div>
        </section>
      ) : (
        <div className="max-w-3xl mx-auto space-y-4">
          {/* Session counter, Undo button & hairline progress */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <div className="flex items-center gap-2.5 tabular-nums">
                <span>
                  Thẻ <strong className="font-mono text-ink">{currentIndex + 1}</strong> /{' '}
                  <span className="font-mono">{sessionIds.length}</span>
                  {filteredPool.length > sessionIds.length && (
                    <span className="text-ink-muted">
                      {' '}
                      (trong {filteredPool.length.toLocaleString('vi-VN')} thẻ)
                    </span>
                  )}
                </span>
                {undoStack.length > 0 && (
                  <button
                    type="button"
                    data-testid="flashcard-undo-btn"
                    onClick={handleUndo}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-indigo-jp hover:bg-subtle rounded transition-colors cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Hoàn tác (Z)</span>
                  </button>
                )}
              </div>
              <span className="tabular-nums">
                Phiên này: Thuộc <strong className="text-pine font-mono">{sessionStats.mastered}</strong> · Khó{' '}
                <strong className="text-ochre font-mono">{sessionStats.hard}</strong> · Quên{' '}
                <strong className="text-hanko font-mono">{sessionStats.forgot}</strong>
              </span>
            </div>
            <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-jp transition-all duration-300"
                style={{
                  width: `${Math.round(((currentIndex + 1) / Math.max(1, sessionIds.length)) * 100)}%`,
                }}
              />
            </div>
          </div>

          {/* Interactive 3D Flashcard */}
          <div className="card-perspective">
            <div className={`card-inner relative min-h-[390px] ${isFlipped ? 'is-flipped' : ''}`}>
              {/* Front Face */}
              <div
                aria-hidden={isFlipped}
                className={`card-face bg-paper border border-hairline rounded-xl p-6 sm:p-10 flex flex-col justify-between min-h-[390px] ${
                  isFlipped ? 'pointer-events-none absolute inset-0' : 'relative'
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="font-medium text-indigo-jp">
                      {SKILL_LABELS[currentCard.skill]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentCard.topic}</span>
                    <span aria-hidden="true">·</span>
                    <span>{STATUS_LABELS[currentCard.srs.status]}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSpeak(currentCard.term, 'term')}
                    aria-label={`Phát âm ${currentCard.term}`}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      speakingTarget === 'term'
                        ? 'bg-indigo-jp text-white border-indigo-jp'
                        : 'bg-subtle text-ink border-hairline hover:border-indigo-jp'
                    }`}
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Nghe phát âm</span>
                  </button>
                </div>

                <div className="py-10 text-center space-y-4">
                  {showFuriganaFront && currentCard.reading !== currentCard.term && (
                    <p className="font-jp text-lg text-ink-muted">{currentCard.reading}</p>
                  )}
                  <p
                    data-testid="flashcard-term"
                    className={`font-jp font-bold tracking-wide text-ink ${getAdaptiveTermSizeClass(
                      currentCard.term
                    )}`}
                  >
                    {currentCard.term}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Nhấn nút bên dưới hoặc phím{' '}
                    <kbd className="font-mono px-1.5 py-0.5 bg-subtle border border-hairline rounded text-ink">
                      Space
                    </kbd>{' '}
                    để lật thẻ
                  </p>
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setIsFlipped(true)}
                    className="w-full sm:w-auto px-8 py-3 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors cursor-pointer"
                  >
                    Lật thẻ xem nghĩa & cách đọc
                  </button>
                </div>
              </div>

              {/* Back Face */}
              <div
                aria-hidden={!isFlipped}
                className={`card-face card-back bg-paper border border-hairline rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6 min-h-[390px] ${
                  !isFlipped ? 'pointer-events-none absolute inset-0' : 'relative'
                }`}
              >
                <div className="space-y-5">
                  {/* Term header + readings */}
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-hairline">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-3">
                        <span className="font-jp text-2xl sm:text-3xl font-bold text-ink">
                          {currentCard.term}
                        </span>
                        <span className="font-jp text-base text-indigo-jp">
                          {currentCard.reading}
                        </span>
                        {currentCard.hanViet && currentCard.hanViet !== '—' && (
                          <span className="text-xs font-mono text-ink-muted">
                            Hán Việt: {currentCard.hanViet}
                          </span>
                        )}
                      </div>
                      <p
                        data-testid="flashcard-meaning"
                        className="text-base sm:text-lg font-semibold text-ink"
                      >
                        {currentCard.meaning}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSpeak(currentCard.term, 'term')}
                      aria-label={`Đọc lại ${currentCard.term}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-indigo-jp" />
                      <span>Đọc từ</span>
                    </button>
                  </div>

                  {/* Example sentence (rendered when available) */}
                  {currentCard.exampleJp.trim() !== '' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink-muted">Câu ví dụ chuẩn N2</p>
                        <button
                          type="button"
                          onClick={() => handleSpeak(currentCard.exampleJp, 'example')}
                          aria-label="Phát âm câu ví dụ tiếng Nhật"
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            speakingTarget === 'example'
                              ? 'text-indigo-jp'
                              : 'text-ink-muted hover:text-indigo-jp'
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Nghe câu ví dụ</span>
                        </button>
                      </div>
                      <p className="font-jp text-base text-ink leading-relaxed">
                        {currentCard.exampleJp}
                      </p>
                      {currentCard.exampleReading && (
                        <p className="font-jp text-xs text-ink-muted">{currentCard.exampleReading}</p>
                      )}
                      {currentCard.exampleVi && (
                        <p className="text-sm text-ink-muted">{currentCard.exampleVi}</p>
                      )}
                    </div>
                  )}

                  {/* Distinction Tip (rendered when available) */}
                  {currentCard.distinctionTip.trim() !== '' && (
                    <div className="bg-subtle border border-hairline rounded-lg p-4 space-y-1">
                      <p className="text-xs font-semibold text-indigo-jp">Mẹo phân biệt JLPT N2</p>
                      <p className="text-sm text-ink leading-relaxed">
                        {currentCard.distinctionTip}
                      </p>
                    </div>
                  )}

                  {/* Compact study breakdown when a deck entry has no example sentence/tip */}
                  {currentCard.exampleJp.trim() === '' && currentCard.distinctionTip.trim() === '' && (
                    <div className="bg-subtle border border-hairline rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-ink-muted">Cách đọc Hiragana</p>
                        <p className="mt-1 font-jp text-base font-medium text-indigo-jp">
                          {currentCard.reading}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-ink-muted">Âm Hán Việt</p>
                        <p className="mt-1 font-mono text-sm font-medium text-ink">
                          {currentCard.hanViet || '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-ink-muted">Thuộc bài học</p>
                        <p className="mt-1 text-sm font-medium text-ink">
                          {currentCard.topic}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* SRS Grading Controls with Live SM-2 Next-Interval Preview */}
                <div className="pt-4 border-t border-hairline space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <span>Đánh giá mức độ ghi nhớ (lưu lịch ôn tự động)</span>
                    <button
                      type="button"
                      onClick={() => setIsFlipped(false)}
                      className="text-indigo-jp hover:underline cursor-pointer"
                    >
                      Xem lại mặt trước
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => handleGrade('forgot')}
                      className="py-3 px-3 text-center rounded-lg border border-hanko/40 bg-hanko/8 hover:bg-hanko/15 text-hanko transition-colors cursor-pointer"
                    >
                      <span className="block text-sm font-semibold">Quên</span>
                      <span className="block text-[11px] opacity-85 mt-0.5 tabular-nums">
                        {intervalPreviews?.forgot ?? 'Ôn lại ngay'} (1)
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGrade('hard')}
                      className="py-3 px-3 text-center rounded-lg border border-ochre/40 bg-ochre/8 hover:bg-ochre/15 text-ochre transition-colors cursor-pointer"
                    >
                      <span className="block text-sm font-semibold">Khó</span>
                      <span className="block text-[11px] opacity-85 mt-0.5 tabular-nums">
                        {intervalPreviews?.hard ?? 'Sau 1 ngày'} (2)
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGrade('mastered')}
                      className="py-3 px-3 text-center rounded-lg border border-pine bg-pine hover:opacity-90 text-white dark:text-[#0E131A] transition-opacity cursor-pointer"
                    >
                      <span className="block text-sm font-semibold">Thuộc</span>
                      <span className="block text-[11px] opacity-90 mt-0.5 tabular-nums">
                        {intervalPreviews?.mastered ?? 'Sau 4 ngày'} (3)
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Quiet Keyboard Shortcut Legend */}
          <p className="text-center text-[11px] text-ink-muted">
            Phím tắt: <span className="font-mono text-ink">Space</span> Lật thẻ ·{' '}
            <span className="font-mono text-ink">1 / 2 / 3</span> Đánh giá ·{' '}
            <span className="font-mono text-ink">R</span> Phát âm ·{' '}
            <span className="font-mono text-ink">Z</span> Hoàn tác
          </p>
        </div>
      )}
    </div>
  );
}
