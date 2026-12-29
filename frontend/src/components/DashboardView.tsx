import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  FileUp,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  AppState,
  AppView,
  SKILL_LABELS,
  SkillType,
  StudyPackMeta,
  StudySkillType,
} from '../types/jlpt';
import {
  computeDailyPaceNeeded,
  computeSkillProgress,
  computeStudyStreak,
  daysUntilExam,
  formatDateISO,
} from '../utils/srs';
import { computePackProgress, computeRecentActivity } from '../utils/studyAnalytics';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface DashboardViewProps {
  state: AppState;
  watermark?: WatermarkIdentity;
  onUpdateExamDate: (newDate: string) => void;
  onNavigate: (view: AppView) => void;
  onStudyPack: (pack: StudyPackMeta) => void;
  onStartQuizMode: (mode: 'mixed' | 'star_order' | 'reading') => void;
  onOpenSourceExamStudio: () => void;
}

export function DashboardView({
  state,
  watermark,
  onUpdateExamDate,
  onNavigate,
  onStudyPack,
  onStartQuizMode,
  onOpenSourceExamStudio,
}: DashboardViewProps) {
  const [editingDate, setEditingDate] = useState(false);
  const [draftDate, setDraftDate] = useState(state.examDate);
  const [packSkillFilter, setPackSkillFilter] = useState<'all' | SkillType>('all');
  const [showAllPacks, setShowAllPacks] = useState(false);

  const todayISO = formatDateISO(new Date());
  const progress = useMemo(
    () => computeSkillProgress(state.items, todayISO),
    [state.items, todayISO]
  );
  const packProgressMap = useMemo(
    () => computePackProgress(state.packs, state.items, state.readingPassages, todayISO),
    [state.packs, state.items, state.readingPassages, todayISO]
  );
  const recentActivity = useMemo(
    () => computeRecentActivity(state.dailyLogs, 14, todayISO),
    [state.dailyLogs, todayISO]
  );

  const filteredPacks =
    packSkillFilter === 'all'
      ? state.packs
      : state.packs.filter((p) => p.skill === packSkillFilter);
  const visiblePacks =
    packSkillFilter === 'all' && !showAllPacks ? filteredPacks.slice(0, 6) : filteredPacks;
  const packCountsBySkill: Record<'all' | SkillType, number> = {
    all: state.packs.length,
    kanji: state.packs.filter((p) => p.skill === 'kanji').length,
    vocab: state.packs.filter((p) => p.skill === 'vocab').length,
    grammar: state.packs.filter((p) => p.skill === 'grammar').length,
    reading: state.packs.filter((p) => p.skill === 'reading').length,
  };

  const daysLeft = daysUntilExam(state.examDate, todayISO);
  const dailyPace = computeDailyPaceNeeded(state.items, daysLeft);
  const streak = computeStudyStreak(state.dailyLogs, todayISO);

  const totalDueToday =
    progress.kanji.dueToday + progress.vocab.dueToday + progress.grammar.dueToday;
  const totalMastered =
    progress.kanji.mastered + progress.vocab.mastered + progress.grammar.mastered;
  const totalInLibrary = state.items.length;
  const completedReadings = state.readingPassages.filter((r) => r.completed).length;

  const todayLog = state.dailyLogs.find((l) => l.date === todayISO);
  const maxDayActivity = Math.max(
    1,
    ...recentActivity.days.map((d) => d.totalActivity)
  );

  const handleSaveDate = () => {
    if (draftDate && /^\d{4}-\d{2}-\d{2}$/.test(draftDate)) {
      onUpdateExamDate(draftDate);
      setEditingDate(false);
    }
  };

  const formatDisplayDate = (iso: string) => {
    const [y, m, d] = iso.split('-');
    if (!y || !m || !d) return iso;
    return `${d}/${m}/${y}`;
  };

  const skillOrder: StudySkillType[] = ['kanji', 'vocab', 'grammar'];
  const skillHints: Record<StudySkillType, string> = {
    kanji: 'Mục tiêu chuẩn JLPT N2: 1.000 chữ Hán tự thông dụng',
    vocab: 'Mục tiêu chuẩn JLPT N2: 6.000 từ vựng & phó từ trọng tâm',
    grammar: 'Mục tiêu chuẩn JLPT N2: 200 mẫu ngữ pháp thực chiến',
  };

  return (
    <div className="relative space-y-9">
      <WatermarkLayer watermark={watermark} scopeLabel="DASHBOARD" />
      {/* Focal Anchor: Exam Countdown & Daily Study Readiness (Asymmetric Split, Zero Card-in-Card) */}
      <section className="bg-paper border border-hairline rounded-xl p-6 sm:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span>Lộ trình chinh phục JLPT N2</span>
                <span aria-hidden="true">·</span>
                <span>Kỳ thi mục tiêu {formatDisplayDate(state.examDate)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Chuỗi học {streak} ngày</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
                Lộ trình ôn thi và tiến độ ghi nhớ JLPT N2
              </h1>
              <p className="text-sm sm:text-base text-ink-muted max-w-2xl leading-relaxed">
                Theo dõi số lượng kiến thức đã thuộc trên chuẩn 1.000 Kanji, 6.000 Từ vựng và 200
                Ngữ pháp. Ôn tập theo thuật toán lặp lại ngắt quãng SM-2 và mở rộng kho học liệu
                bằng Gemini AI hoặc nhập JSON/CSV.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('flashcard')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-jp"
              >
                <span>Ôn {totalDueToday.toLocaleString('vi-VN')} thẻ đến hạn</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('generator')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-indigo-jp" />
                <span>Tạo gói AI (20–30 mục)</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium text-ink-muted hover:text-ink transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>Nhập CSV/JSON</span>
              </button>
            </div>
          </div>

          {/* Right column: Editorial countdown divider block (no nested bordered card) */}
          <div className="lg:col-span-5 pt-6 border-t border-hairline lg:pt-0 lg:border-t-0 lg:border-l lg:pl-8 flex flex-col justify-between gap-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-ink-muted">Đếm ngược ngày thi JLPT</p>
                <div className="mt-2 flex items-baseline gap-2.5">
                  <span
                    data-testid="exam-days-left"
                    className="font-mono text-4xl sm:text-5xl font-medium tracking-tight text-indigo-jp tabular-nums"
                  >
                    {daysLeft}
                  </span>
                  <span className="text-sm font-medium text-ink-muted whitespace-nowrap">
                    ngày còn lại
                  </span>
                </div>
              </div>

              {!editingDate ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraftDate(state.examDate);
                    setEditingDate(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5 text-ink-muted" />
                  <span>Đổi ngày thi</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="exam-date-input" className="sr-only">
                    Chọn ngày thi JLPT N2
                  </label>
                  <input
                    id="exam-date-input"
                    type="date"
                    value={draftDate}
                    onChange={(e) => setDraftDate(e.target.value)}
                    className="px-2.5 py-1 text-xs font-mono bg-subtle border border-indigo-jp rounded-md text-ink"
                  />
                  <button
                    type="button"
                    onClick={handleSaveDate}
                    aria-label="Lưu ngày thi"
                    className="p-1.5 bg-indigo-jp text-white rounded-md hover:bg-indigo-jp-hover cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-hairline grid grid-cols-3 gap-3">
              <div>
                <p className="text-xs text-ink-muted whitespace-nowrap">Kanji / ngày</p>
                <p className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                  {dailyPace.kanjiPerDay}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted whitespace-nowrap">Từ vựng / ngày</p>
                <p className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                  {dailyPace.vocabPerDay}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted whitespace-nowrap">Ngữ pháp / ngày</p>
                <p className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                  {dailyPace.grammarPerDay}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted pt-3 border-t border-hairline">
              <span>
                Hôm nay đã ôn:{' '}
                <strong className="font-mono text-ink tabular-nums">
                  {(todayLog?.reviewedCount ?? 0).toLocaleString('vi-VN')}
                </strong>{' '}
                thẻ
              </span>
              <span>
                Đã thuộc tổng:{' '}
                <strong className="font-mono text-pine tabular-nums">
                  {totalMastered.toLocaleString('vi-VN')}/{totalInLibrary.toLocaleString('vi-VN')}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* N2 Standard Milestone Progress (1,000 Kanji / 6,000 Vocab / 200 Grammar) */}
      <section aria-labelledby="n2-milestones-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="n2-milestones-heading" className="text-lg font-semibold text-ink">
            Tiến độ theo chuẩn JLPT N2
          </h2>
          <p className="text-xs text-ink-muted">
            Tính theo số mục bạn đã đánh dấu Thuộc trong phiên ôn tập Flashcard
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {skillOrder.map((skill) => {
            const p = progress[skill];
            return (
              <div
                key={skill}
                data-testid={`progress-card-${skill}`}
                className="bg-paper border border-hairline rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-ink">
                      {SKILL_LABELS[skill]}
                    </h3>
                    <span className="font-mono text-xs text-ink-muted tabular-nums">
                      {p.percentOfTarget.toFixed(1)}% mục tiêu
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-medium text-ink tabular-nums">
                      {p.mastered.toLocaleString('vi-VN')}
                    </span>
                    <span className="font-mono text-sm text-ink-muted tabular-nums">
                      / {p.target.toLocaleString('vi-VN')}
                    </span>
                  </div>

                  <p className="text-xs text-ink-muted">{skillHints[skill]}</p>
                </div>

                <div className="space-y-3">
                  {/* Hairline progress bar against N2 goal */}
                  <div
                    role="progressbar"
                    aria-label={`Tiến độ ${SKILL_LABELS[skill]}`}
                    aria-valuenow={p.mastered}
                    aria-valuemin={0}
                    aria-valuemax={p.target}
                    className="h-2 w-full bg-subtle rounded-full overflow-hidden"
                  >
                    <div
                      className="h-full bg-indigo-jp rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(p.mastered > 0 ? 2 : 0, p.percentOfTarget)}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted pt-2 border-t border-hairline">
                    <span className="tabular-nums">
                      Trong kho:{' '}
                      <strong className="text-ink font-mono">
                        {p.inLibrary.toLocaleString('vi-VN')}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      Cần ôn:{' '}
                      <strong className="text-ochre font-mono">
                        {p.dueToday.toLocaleString('vi-VN')}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      Quên/Khó:{' '}
                      <strong className="text-hanko font-mono">
                        {(p.forgot + p.hard).toLocaleString('vi-VN')}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 14-Day Study Consistency Strip */}
      <section
        aria-labelledby="activity-strip-heading"
        data-testid="study-activity-strip"
        className="bg-paper border border-hairline rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 id="activity-strip-heading" className="text-base font-semibold text-ink">
              Nhịp độ học 14 ngày gần nhất
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Tổng hợp số thẻ Flashcard đã ôn và câu luyện thi mỗi ngày
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted tabular-nums">
            <span>
              Ngày học: <strong className="font-mono text-ink">{recentActivity.activeDays}/14</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Thẻ ôn: <strong className="font-mono text-ink">{recentActivity.totalReviewed.toLocaleString('vi-VN')}</strong>
            </span>
            {recentActivity.quizAccuracy !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Đúng luyện thi:{' '}
                  <strong className="font-mono text-pine">{recentActivity.quizAccuracy}%</strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 items-end pt-2">
          {recentActivity.days.map((day) => {
            const heightPercent =
              day.totalActivity > 0
                ? Math.max(18, Math.round((day.totalActivity / maxDayActivity) * 100))
                : 8;
            return (
              <div
                key={day.date}
                title={`${day.label}: ${day.reviewed} thẻ ôn, ${day.quizTotal} câu luyện thi`}
                className="flex flex-col items-center gap-1.5"
              >
                <div className="w-full h-14 flex items-end justify-center">
                  <div
                    className={`w-full max-w-[26px] rounded-t-sm transition-all duration-300 ${
                      day.totalActivity === 0
                        ? 'bg-subtle'
                        : day.isToday
                          ? 'bg-indigo-jp'
                          : 'bg-indigo-jp/70'
                    }`}
                    style={{ height: `${heightPercent}%` }}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    day.isToday ? 'font-semibold text-indigo-jp' : 'text-ink-muted'
                  }`}
                >
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Split Lower Section: Practice Modes & Active Study Packs */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Practice & Mock Shortcuts */}
        <div className="lg:col-span-5 bg-paper border border-hairline rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Luyện thi thực chiến JLPT N2
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Rèn phản xạ với các dạng bài đặc trưng của kỳ thi thật
            </p>
          </div>

          <div className="divide-y divide-hairline">
            <div className="py-3.5 first:pt-0 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink">Đề thi thử tổng hợp 4 kỹ năng</p>
                <p className="text-xs text-ink-muted">
                  Chọn nghĩa · Điền chỗ trống · Dấu sao ★ · Đọc hiểu
                </p>
              </div>
              <button
                type="button"
                onClick={() => onStartQuizMode('mixed')}
                className="px-3.5 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Làm đề
              </button>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink">
                  Sắp xếp câu dấu sao ★ (Mondai 8)
                </p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {state.starQuestions.length} câu bài tập sẵn sàng trong kho
                </p>
              </div>
              <button
                type="button"
                onClick={() => onStartQuizMode('star_order')}
                className="px-3.5 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Luyện ★
              </button>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink">
                  Đọc hiểu đoạn văn ngắn (Dokkai)
                </p>
                <p className="text-xs text-ink-muted tabular-nums">
                  Đã luyện {completedReadings}/{state.readingPassages.length} bài đọc kèm giải thích
                </p>
              </div>
              <button
                type="button"
                onClick={() => onStartQuizMode('reading')}
                className="px-3.5 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Đọc bài
              </button>
            </div>

            <div className="py-3.5 last:pb-0 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink">
                  Sinh đề từ bài báo & Đề thi cũ N2
                </p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {(state.sourceExams?.length ?? 0) > 0
                    ? `Đã lưu ${state.sourceExams?.length} đề thực chiến từ báo Nhật & đề cũ`
                    : 'Báo NHK, link bài viết, văn bản hoặc tệp đề cũ JLPT N2'}
                </p>
              </div>
              <button
                type="button"
                data-testid="dashboard-source-exam-btn"
                onClick={onOpenSourceExamStudio}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Tạo đề
              </button>
            </div>
          </div>
        </div>

        {/* Right: Study Packs List with Per-Pack Mastery Bars */}
        <div className="lg:col-span-7 bg-paper border border-hairline rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-ink">
                Các gói bài học trong kho ({state.packs.length})
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Phân nhóm khoa học theo Kanji, Từ vựng, Ngữ pháp và Đọc hiểu JLPT N2
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('generator')}
              className="text-xs font-medium text-indigo-jp hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Sinh gói mới
            </button>
          </div>

          {/* Skill tabs for study packs */}
          <div
            role="group"
            aria-label="Lọc gói bài học theo kỹ năng"
            className="flex flex-wrap items-center gap-1 p-1 bg-subtle border border-hairline rounded-lg"
          >
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'kanji', label: 'Kanji' },
                { id: 'vocab', label: 'Từ vựng' },
                { id: 'grammar', label: 'Ngữ pháp' },
                { id: 'reading', label: 'Đọc hiểu' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPackSkillFilter(tab.id);
                  setShowAllPacks(false);
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  packSkillFilter === tab.id
                    ? 'bg-paper text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label} ({packCountsBySkill[tab.id]})
              </button>
            ))}
          </div>

          <div className="divide-y divide-hairline">
            {visiblePacks.map((pack) => {
              const packStats = packProgressMap.get(pack.id);
              const masteredCount = packStats?.mastered ?? 0;
              const totalCount = packStats?.total ?? pack.itemCount;
              const dueCount = packStats?.due ?? 0;
              const percent = packStats?.percent ?? 0;

              return (
                <div
                  key={pack.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-ink truncate">{pack.name}</p>
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums shrink-0">
                        {percent}%
                      </span>
                    </div>

                    {pack.topic && pack.topic !== pack.name && (
                      <p className="text-xs text-ink-muted truncate">{pack.topic}</p>
                    )}

                    {/* Slim mastery progress bar */}
                    <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-jp rounded-full transition-all duration-300"
                        style={{ width: `${masteredCount > 0 ? Math.max(3, percent) : 0}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted tabular-nums">
                      <span className="font-medium text-indigo-jp">{SKILL_LABELS[pack.skill]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Đã thuộc {masteredCount.toLocaleString('vi-VN')}/{totalCount.toLocaleString('vi-VN')}{' '}
                        {pack.skill === 'reading' ? 'bài' : 'thẻ'}
                      </span>
                      {dueCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-ochre">
                            Cần ôn {dueCount.toLocaleString('vi-VN')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStudyPack(pack)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {pack.skill === 'reading' ? (
                      <>
                        <BookOpen className="w-3.5 h-3.5 text-indigo-jp" />
                        <span>Đọc hiểu</span>
                      </>
                    ) : (
                      <>
                        <Layers className="w-3.5 h-3.5 text-indigo-jp" />
                        <span>Học thẻ</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {packSkillFilter === 'all' && filteredPacks.length > 6 && (
            <div className="pt-2 border-t border-hairline flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllPacks((prev) => !prev)}
                className="text-xs font-medium text-indigo-jp hover:underline cursor-pointer"
              >
                {showAllPacks
                  ? 'Thu gọn danh sách gói'
                  : `Xem tất cả ${filteredPacks.length} gói bài học (Kanji · Từ vựng · Ngữ pháp · Đọc hiểu)`}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
