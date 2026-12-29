import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Layers,
  Loader2,
  Newspaper,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  GeneratedSourceExam,
  SKILL_LABELS,
  SkillType,
  StudyItem,
  StudyPackMeta,
  TOPIC_PRESETS,
} from '../types/jlpt';
import { ApiRequestError, GeneratePackResult, generateStudyPackFromGemini } from '../utils/geminiClient';
import { NormalizedSourceExamResult } from '../utils/sourceExam';
import { speakJapanese } from '../utils/speech';
import { type WatermarkIdentity } from '../utils/watermark';
import { SourceExamStudio } from './SourceExamStudio';
import { WatermarkLayer } from './WatermarkLayer';

export type GeneratorTab = 'source_exam' | 'topic_pack';

interface GeneratorViewProps {
  existingItems: StudyItem[];
  packs: StudyPackMeta[];
  sourceExams: GeneratedSourceExam[];
  initialTab?: GeneratorTab;
  speechRate: number;
  watermark?: WatermarkIdentity;
  onOpenByokSettings?: () => void;
  onSaveGeneratedPack: (result: GeneratePackResult) => {
    addedCount: number;
    skippedCount: number;
  };
  onSaveSourceExam: (result: NormalizedSourceExamResult) => {
    addedItems: number;
    addedStars: number;
    addedPassages: number;
  };
  onPlaySourceExam: (exam: GeneratedSourceExam) => void;
  onStudyPack: (pack: StudyPackMeta) => void;
}

export function GeneratorView({
  existingItems,
  packs,
  sourceExams,
  initialTab = 'source_exam',
  speechRate,
  watermark,
  onOpenByokSettings,
  onSaveGeneratedPack,
  onSaveSourceExam,
  onPlaySourceExam,
  onStudyPack,
}: GeneratorViewProps) {
  const [activeTab, setActiveTab] = useState<GeneratorTab>(initialTab);
  const [skill, setSkill] = useState<SkillType>('vocab');
  const [topic, setTopic] = useState<string>(TOPIC_PRESETS.vocab[0].label);
  const [count, setCount] = useState<number>(20);
  const [focusNote, setFocusNote] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorNeedsByok, setErrorNeedsByok] = useState(false);
  const [lastResult, setLastResult] = useState<{
    result: GeneratePackResult;
    addedCount: number;
    skippedCount: number;
  } | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleSkillChange = (nextSkill: SkillType) => {
    setSkill(nextSkill);
    setTopic(TOPIC_PRESETS[nextSkill][0].label);
    setCount(nextSkill === 'reading' ? 3 : 20);
    setErrorMessage(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTopic = topic.trim();
    if (!trimmedTopic) {
      setErrorMessage('Vui lòng nhập hoặc chọn chủ đề bài học trước khi tạo.');
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);
    setErrorNeedsByok(false);

    try {
      const excludeTerms =
        skill === 'reading'
          ? []
          : existingItems
              .filter((it) => it.skill === skill)
              .slice(-45)
              .map((it) => it.term);

      const generated = await generateStudyPackFromGemini({
        skill,
        topic: trimmedTopic,
        count,
        focusNote: focusNote.trim() || undefined,
        excludeTerms,
      });

      const { addedCount, skippedCount } = onSaveGeneratedPack(generated);
      setLastResult({ result: generated, addedCount, skippedCount });
    } catch (err) {
      setErrorNeedsByok(err instanceof ApiRequestError && err.code === 'BYOK_KEY_REQUIRED');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không thể kết nối tới máy chủ Gemini. Vui lòng thử lại.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const presets = TOPIC_PRESETS[skill];
  const countOptions = skill === 'reading' ? [3, 4, 5] : [20, 25, 30];
  const geminiPacks = packs.filter((p) => p.source === 'gemini');

  return (
    <div className="relative space-y-6">
      <WatermarkLayer watermark={watermark} scopeLabel="AI-PACK" />
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-semibold text-ink">
            {activeTab === 'source_exam'
              ? 'Sinh đề luyện tập N2 từ Bài báo & Đề thi cũ'
              : 'Tạo gói bài học JLPT N2 theo chủ đề'}
          </h1>
          <p className="text-sm text-ink-muted">
            {activeTab === 'source_exam'
              ? 'Khai thác trực tiếp báo Nhật (NHK, Nikkei, Asahi) hoặc đề thi JLPT N2 các năm trước để tạo đề thi thử hoàn chỉnh và nạp thẻ SRS.'
              : 'Sinh gói 20–30 mục chuẩn cấu trúc JSON (từ gốc, Hiragana, Hán Việt, nghĩa, ví dụ, mẹo phân biệt & câu điền khuyết).'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chọn chế độ tạo bài AI"
          className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg self-start shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'source_exam'}
            onClick={() => setActiveTab('source_exam')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'source_exam'
                ? 'bg-paper text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Newspaper className="w-3.5 h-3.5 text-indigo-jp" />
            <span>Từ bài báo & Đề cũ</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'topic_pack'}
            onClick={() => setActiveTab('topic_pack')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'topic_pack'
                ? 'bg-paper text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-jp" />
            <span>Gói theo chủ đề</span>
          </button>
        </div>
      </div>

      {activeTab === 'source_exam' ? (
        <SourceExamStudio
          sourceExams={sourceExams}
          speechRate={speechRate}
          watermark={watermark}
          onOpenByokSettings={onOpenByokSettings}
          onSaveSourceExam={onSaveSourceExam}
          onPlaySourceExam={onPlaySourceExam}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Generator Form */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 bg-paper border border-hairline rounded-xl p-6 space-y-5"
        >
          {/* Skill Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-ink">
              1. Chọn kỹ năng JLPT N2
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['kanji', 'vocab', 'grammar', 'reading'] as SkillType[]).map((sk) => (
                <button
                  key={sk}
                  type="button"
                  onClick={() => handleSkillChange(sk)}
                  className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    skill === sk
                      ? 'bg-indigo-jp text-white border-indigo-jp'
                      : 'bg-subtle text-ink border-hairline hover:border-indigo-jp/50'
                  }`}
                >
                  {SKILL_LABELS[sk]}
                </button>
              ))}
            </div>
          </div>

          {/* Curated Topic Presets */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-ink">
              2. Gợi ý chủ đề trọng tâm N2
            </span>
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {presets.map((preset) => {
                const selected = topic === preset.label;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setTopic(preset.label)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-indigo-jp/10 border-indigo-jp text-ink'
                        : 'bg-subtle border-hairline hover:border-indigo-jp/40 text-ink'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{preset.label}</span>
                    <span className="block text-[11px] text-ink-muted mt-0.5">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Topic Input */}
          <div className="space-y-1.5">
            <label htmlFor="custom-topic-input" className="block text-xs font-semibold text-ink">
              Hoặc nhập chủ đề cụ thể của bạn
            </label>
            <input
              id="custom-topic-input"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Ví dụ: Phó từ N2 chỉ mức độ, Từ vựng IT & Công sở..."
              className="w-full px-3.5 py-2.5 text-sm bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
            />
          </div>

          {/* Pack Size Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-ink">
              3. Quy mô gói bài học
            </span>
            <div className="grid grid-cols-3 gap-2">
              {countOptions.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCount(c)}
                  className={`py-2 px-3 text-xs font-mono font-medium rounded-lg border transition-colors cursor-pointer ${
                    count === c
                      ? 'bg-indigo-jp text-white border-indigo-jp'
                      : 'bg-subtle text-ink border-hairline hover:border-indigo-jp/50'
                  }`}
                >
                  {c} {skill === 'reading' ? 'bài đọc' : 'mục'}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Focus Note */}
          <div className="space-y-1.5">
            <label htmlFor="focus-note-input" className="block text-xs font-semibold text-ink">
              Ghi chú trọng tâm (tùy chọn)
            </label>
            <input
              id="focus-note-input"
              type="text"
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="Ví dụ: Ưu tiên các từ dễ nhầm trong đề thi tháng 7 & tháng 12"
              className="w-full px-3.5 py-2 text-sm bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex flex-col gap-2 p-3.5 rounded-lg bg-hanko/10 border border-hanko/30 text-xs text-hanko"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
              {errorNeedsByok && onOpenByokSettings && (
                <button
                  type="button"
                  onClick={onOpenByokSettings}
                  className="self-start px-3 py-1.5 rounded-md bg-indigo-jp hover:bg-indigo-jp-hover text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  Cấu hình khóa Gemini BYOK ngay
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={isGenerating}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang sinh {count} {skill === 'reading' ? 'bài đọc' : 'mục'} từ Gemini...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Tạo gói bài học với Gemini AI</span>
              </>
            )}
          </button>
        </form>

        {/* Right: Preview & Saved AI Packs */}
        <div className="lg:col-span-7 space-y-6">
          {isGenerating ? (
            <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 text-indigo-jp animate-spin" />
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Gemini đang biên soạn gói "{topic}"
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Đang cấu trúc Hiragana, âm Hán Việt, ví dụ N2, mẹo phân biệt và câu hỏi luyện thi...
                  </p>
                </div>
              </div>
              <div className="space-y-2.5 pt-2">
                {[1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    className="h-16 rounded-lg bg-subtle animate-pulse border border-hairline"
                  />
                ))}
              </div>
            </section>
          ) : lastResult ? (
            <section className="bg-paper border border-hairline rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-hairline">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-pine">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Đã tự động lưu vào localStorage</span>
                  </div>
                  <h2 className="text-base font-semibold text-ink">
                    {lastResult.result.pack.name}
                  </h2>
                  <p className="text-xs text-ink-muted tabular-nums">
                    Đã thêm mới {lastResult.addedCount}{' '}
                    {lastResult.result.pack.skill === 'reading' ? 'bài đọc hiểu' : 'mục học'}
                    {lastResult.skippedCount > 0
                      ? ` · Bỏ qua ${lastResult.skippedCount} mục trùng lặp`
                      : ''}
                    {lastResult.result.starQuestions.length > 0
                      ? ` · Kèm ${lastResult.result.starQuestions.length} câu sắp xếp ★`
                      : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onStudyPack(lastResult.result.pack)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                >
                  {lastResult.result.pack.skill === 'reading' ? (
                    <>
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Luyện đọc hiểu ngay</span>
                    </>
                  ) : (
                    <>
                      <Layers className="w-3.5 h-3.5" />
                      <span>Học Flashcard gói này</span>
                    </>
                  )}
                </button>
              </div>

              {/* Preview items */}
              {lastResult.result.items.length > 0 && (
                <div className="divide-y divide-hairline max-h-[460px] overflow-y-auto pr-1">
                  {lastResult.result.items.map((item) => (
                    <div key={item.id} className="py-3.5 first:pt-0 space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-jp text-lg font-bold text-ink">
                            {item.term}
                          </span>
                          <span className="font-jp text-xs text-indigo-jp">{item.reading}</span>
                          {item.hanViet !== '—' && (
                            <span className="font-mono text-[11px] text-ink-muted">
                              [{item.hanViet}]
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => speakJapanese(item.term, speechRate)}
                          aria-label={`Nghe phát âm ${item.term}`}
                          className="p-1.5 text-ink-muted hover:text-indigo-jp cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-sm font-medium text-ink">{item.meaning}</p>
                      <p className="font-jp text-xs text-ink">{item.exampleJp}</p>
                      <p className="text-xs text-ink-muted">{item.exampleVi}</p>
                      <p className="text-xs text-indigo-jp">
                        Mẹo phân biệt: <span className="text-ink-muted">{item.distinctionTip}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Preview reading passages */}
              {lastResult.result.passages.length > 0 && (
                <div className="divide-y divide-hairline">
                  {lastResult.result.passages.map((p) => (
                    <div key={p.id} className="py-4 first:pt-0 space-y-1.5">
                      <h3 className="font-jp text-base font-bold text-ink">{p.titleJp}</h3>
                      <p className="text-xs text-ink-muted">{p.titleVi}</p>
                      <p className="font-jp text-xs text-ink line-clamp-3 leading-relaxed">
                        {p.passageJp}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-ink">
                Cấu trúc chuẩn mỗi gói bài học AI
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                Thay vì giới hạn trong vài chục từ mẫu cố định, bạn có thể tạo không giới hạn các
                chuyên đề JLPT N2 sát đề thi thật. Mỗi mục sinh ra đều tự động tích hợp vào cả 3
                chế độ: Flashcard SRS, Trắc nghiệm điền khuyết và Kho từ vựng.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1">
                  <p className="font-semibold text-ink">Đầy đủ 7 trường dữ liệu N2</p>
                  <p className="text-ink-muted">
                    Từ gốc · Cách đọc Hiragana · Âm Hán Việt · Nghĩa tiếng Việt · Ví dụ + dịch ·
                    Mẹo phân biệt từ dễ nhầm.
                  </p>
                </div>
                <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1">
                  <p className="font-semibold text-ink">Tự động chống trùng lặp</p>
                  <p className="text-ink-muted">
                    Hệ thống gửi danh sách từ đã có để tránh lặp lại, đồng thời lọc trùng trước khi
                    lưu vào localStorage.
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* History of Gemini-Generated Packs */}
          <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-ink">
              Các gói đã sinh từ Gemini AI ({geminiPacks.length})
            </h2>
            {geminiPacks.length === 0 ? (
              <p className="text-xs text-ink-muted">
                Chưa có gói bài học nào được tạo từ AI. Chọn kỹ năng & chủ đề bên trái rồi bấm tạo
                gói đầu tiên của bạn.
              </p>
            ) : (
              <div className="divide-y divide-hairline">
                {geminiPacks.map((pack) => (
                  <div
                    key={pack.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{pack.name}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {SKILL_LABELS[pack.skill]} · {pack.itemCount}{' '}
                        {pack.skill === 'reading' ? 'bài đọc' : 'mục'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStudyPack(pack)}
                      className="px-3 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap cursor-pointer transition-colors"
                    >
                      Mở học
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
