import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  Play,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  GeneratedSourceExam,
  SKILL_LABELS,
  SourceExamFocus,
  SourceExamInputType,
} from '../types/jlpt';
import {
  NormalizedSourceExamResult,
  SAMPLE_SOURCE_TEXTS,
  SOURCE_SEARCH_PRESETS,
  validatePublicArticleUrl,
  validateUploadedSourceFile,
} from '../utils/sourceExam';
import { ApiRequestError, generateExamFromSource } from '../utils/geminiClient';
import { speakJapanese } from '../utils/speech';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface SourceExamStudioProps {
  sourceExams: GeneratedSourceExam[];
  speechRate: number;
  watermark?: WatermarkIdentity;
  onOpenByokSettings?: () => void;
  onSaveSourceExam: (result: NormalizedSourceExamResult) => {
    addedItems: number;
    addedStars: number;
    addedPassages: number;
  };
  onPlaySourceExam: (exam: GeneratedSourceExam) => void;
}

const SOURCE_TABS: {
  id: SourceExamInputType;
  label: string;
  icon: typeof Globe;
}[] = [
  { id: 'search', label: 'Tìm báo & Đề cũ', icon: Globe },
  { id: 'text', label: 'Dán văn bản', icon: FileText },
  { id: 'url', label: 'Link bài báo', icon: Link2 },
  { id: 'file', label: 'Tải tệp / Ảnh', icon: Upload },
];

const FOCUS_OPTIONS: { id: SourceExamFocus; label: string; detail: string }[] = [
  { id: 'full_n2', label: 'Đề tổng hợp N2', detail: '5 điền khuyết · 2 ★ · 1 đọc hiểu' },
  { id: 'reading_heavy', label: 'Đọc hiểu báo chí', detail: '2 bài đọc · 4 từ vựng · 1 ★' },
  { id: 'grammar_star', label: 'Ngữ pháp & Dấu sao ★', detail: '5 ngữ pháp · 3 ★ · 1 bài đọc' },
  { id: 'vocab_kanji', label: 'Từ vựng & Kanji', detail: '7 từ/Kanji · 1 ★ · 1 bài đọc' },
];

const SOURCE_TYPE_LABELS: Record<SourceExamInputType, string> = {
  search: 'Tìm kiếm báo / Đề cũ',
  text: 'Văn bản trích dẫn',
  url: 'Link bài báo',
  file: 'Tệp / Ảnh tải lên',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp từ máy của bạn.'));
    reader.readAsDataURL(file);
  });
}

export function SourceExamStudio({
  sourceExams,
  speechRate,
  watermark,
  onOpenByokSettings,
  onSaveSourceExam,
  onPlaySourceExam,
}: SourceExamStudioProps) {
  const [sourceType, setSourceType] = useState<SourceExamInputType>('search');
  const [presetCategory, setPresetCategory] = useState<'all' | 'news' | 'past_exam'>('all');
  const [searchQuery, setSearchQuery] = useState<string>(SOURCE_SEARCH_PRESETS[0].query);
  const [sourceLabel, setSourceLabel] = useState<string>(SOURCE_SEARCH_PRESETS[0].label);

  const [rawText, setRawText] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64: string;
  } | null>(null);

  const [focus, setFocus] = useState<SourceExamFocus>('full_n2');
  const [focusNote, setFocusNote] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorNeedsByok, setErrorNeedsByok] = useState(false);
  const [lastResult, setLastResult] = useState<{
    normalized: NormalizedSourceExamResult;
    savedCounts: { addedItems: number; addedStars: number; addedPassages: number };
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visiblePresets =
    presetCategory === 'all'
      ? SOURCE_SEARCH_PRESETS
      : SOURCE_SEARCH_PRESETS.filter((p) => p.category === presetCategory);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);

    const check = validateUploadedSourceFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (!check.ok || !check.normalizedMime) {
      setErrorMessage(check.error || 'Tệp không hợp lệ.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    try {
      const base64 = await readFileAsBase64(file);
      setUploadedFile({
        name: file.name,
        mimeType: check.normalizedMime,
        size: file.size,
        base64,
      });
      setSourceLabel(file.name);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Không thể đọc tệp tải lên.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (sourceType === 'search') {
      if (!searchQuery.trim()) {
        setErrorMessage('Vui lòng chọn chủ đề gợi ý hoặc nhập từ khóa báo Nhật / đề thi cũ.');
        return;
      }
    } else if (sourceType === 'text') {
      if (rawText.trim().length < 30) {
        setErrorMessage('Vui lòng dán tối thiểu 30 ký tự bài báo tiếng Nhật hoặc đề thi cũ (hoặc chọn 1 mẫu bên trên).');
        return;
      }
    } else if (sourceType === 'url') {
      const check = validatePublicArticleUrl(sourceUrl);
      if (!check.ok) {
        setErrorMessage(check.error || 'Đường link bài báo không hợp lệ.');
        return;
      }
    } else if (sourceType === 'file') {
      if (!uploadedFile) {
        setErrorMessage('Vui lòng chọn tệp đề thi cũ (.TXT, .PDF) hoặc ảnh chụp trang báo (.PNG, .JPG).');
        return;
      }
    }

    setIsGenerating(true);
    try {
      const normalized = await generateExamFromSource({
        sourceType,
        focus,
        sourceLabel: sourceLabel.trim() || undefined,
        query: sourceType === 'search' ? searchQuery.trim() : undefined,
        rawText: sourceType === 'text' ? rawText.trim() : undefined,
        sourceUrl: sourceType === 'url' ? sourceUrl.trim() : undefined,
        fileDataBase64: sourceType === 'file' ? uploadedFile?.base64 : undefined,
        fileMimeType: sourceType === 'file' ? uploadedFile?.mimeType : undefined,
        fileName: sourceType === 'file' ? uploadedFile?.name : undefined,
        focusNote: focusNote.trim() || undefined,
      });

      const savedCounts = onSaveSourceExam(normalized);
      setLastResult({ normalized, savedCounts });
    } catch (err) {
      setErrorNeedsByok(err instanceof ApiRequestError && err.code === 'BYOK_KEY_REQUIRED');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không thể sinh đề luyện tập từ tài liệu nguồn. Vui lòng thử lại.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <WatermarkLayer watermark={watermark} scopeLabel="SOURCE-EXAM" />
      {/* Left: Source Input & Exam Configuration Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-paper border border-hairline rounded-xl p-6 space-y-5"
      >
        {/* Step 1: Source Type Selector */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-ink">
            1. Chọn nguồn bài báo hoặc đề thi cũ
          </span>
          <div
            role="tablist"
            aria-label="Chọn loại nguồn tài liệu sinh đề"
            className="grid grid-cols-2 gap-2"
          >
            {SOURCE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = sourceType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSourceType(tab.id);
                    setErrorMessage(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-jp text-white border-indigo-jp'
                      : 'bg-subtle text-ink border-hairline hover:border-indigo-jp/50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Source Content Input */}
        {sourceType === 'search' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                2. Chủ đề báo Nhật & Đề thi cũ N2
              </span>
              <div className="inline-flex items-center gap-1 text-[11px]">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'news', label: 'Báo Nhật' },
                    { id: 'past_exam', label: 'Đề cũ N2' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPresetCategory(cat.id)}
                    className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                      presetCategory === cat.id
                        ? 'bg-indigo-jp text-white font-medium'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {visiblePresets.map((preset) => {
                const selected = searchQuery === preset.query;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery(preset.query);
                      setSourceLabel(preset.label);
                      setFocus(preset.recommendedFocus);
                    }}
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

            <div className="space-y-1">
              <label htmlFor="source-search-query" className="block text-xs font-medium text-ink">
                Từ khóa tìm kiếm báo Nhật / năm thi JLPT N2
              </label>
              <input
                id="source-search-query"
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSourceLabel(e.target.value);
                }}
                placeholder="Ví dụ: NHK ニュース 物価高 2025 hoặc JLPT N2 2024年12月 読解"
                className="w-full px-3.5 py-2 text-sm bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>
          </div>
        )}

        {sourceType === 'text' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-ink">
                2. Dán bài báo tiếng Nhật hoặc đoạn đề thi cũ
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_SOURCE_TEXTS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      setRawText(sample.text);
                      setSourceLabel(sample.sourceLabel);
                      setFocus(sample.focus);
                      setErrorMessage(null);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md transition-colors cursor-pointer"
                  >
                    + {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="source-text-input" className="sr-only">
                Nội dung bài báo hoặc đề thi cũ tiếng Nhật
              </label>
              <textarea
                id="source-text-input"
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Dán đoạn báo NHK, Asahi, Nikkei hoặc bài đọc / câu hỏi đề thi JLPT N2 các năm trước vào đây..."
                className="w-full px-3.5 py-2.5 text-sm font-jp bg-subtle text-ink placeholder:font-sans placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp leading-relaxed"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-ink-muted tabular-nums">
                <span>Tối thiểu 30 ký tự · Hỗ trợ tối đa 25.000 ký tự</span>
                <span className="font-mono">{rawText.trim().length.toLocaleString('vi-VN')} ký tự</span>
              </div>
            </div>
          </div>
        )}

        {sourceType === 'url' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="source-url-input" className="block text-xs font-semibold text-ink">
                2. Nhập đường link bài báo tiếng Nhật công khai
              </label>
              <input
                id="source-url-input"
                type="url"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  setSourceLabel(e.target.value);
                }}
                placeholder="https://www3.nhk.or.jp/news/easy/..."
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Gemini sẽ đọc nội dung từ đường link công khai (NHK News Web, Asahi, Mainichi...) để
                trích xuất bài đọc hiểu, từ vựng và câu hỏi dấu sao ★ chuẩn N2.
              </p>
            </div>
          </div>
        )}

        {sourceType === 'file' && (
          <div className="space-y-3">
            <span className="block text-xs font-semibold text-ink">
              2. Tải tệp đề thi cũ hoặc ảnh chụp bài báo (tối đa 4 MB)
            </span>
            <input
              ref={fileInputRef}
              id="source-exam-file-upload"
              type="file"
              accept=".txt,.md,.pdf,image/png,image/jpeg,image/webp"
              onChange={handleFileSelected}
              className="sr-only"
            />
            {uploadedFile ? (
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-subtle border border-indigo-jp">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">{uploadedFile.name}</p>
                  <p className="text-[11px] text-ink-muted font-mono tabular-nums mt-0.5">
                    {(uploadedFile.size / 1024).toFixed(1)} KB · {uploadedFile.mimeType}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUploadedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Gỡ tệp đã chọn"
                  className="p-1.5 text-ink-muted hover:text-hanko cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="source-exam-file-upload"
                className="flex flex-col items-center justify-center gap-2 p-6 rounded-lg border border-dashed border-hairline bg-subtle hover:border-indigo-jp transition-colors cursor-pointer text-center"
              >
                <Upload className="w-5 h-5 text-indigo-jp" />
                <span className="text-xs font-medium text-ink">
                  Chọn tệp .PDF, .TXT, .MD hoặc ảnh chụp .PNG / .JPG
                </span>
                <span className="text-[11px] text-ink-muted">
                  Hỗ trợ ảnh chụp trang báo Nhật hoặc đề thi cũ JLPT N2 (tối đa 4 MB)
                </span>
              </label>
            )}
          </div>
        )}

        {/* Step 3: Exam Focus */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-ink">
            3. Cấu trúc đề luyện tập muốn sinh
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FOCUS_OPTIONS.map((opt) => {
              const active = focus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFocus(opt.id)}
                  className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-jp text-white border-indigo-jp'
                      : 'bg-subtle text-ink border-hairline hover:border-indigo-jp/50'
                  }`}
                >
                  <span className="block text-xs font-semibold">{opt.label}</span>
                  <span
                    className={`block text-[11px] mt-0.5 ${
                      active ? 'text-white/85' : 'text-ink-muted'
                    }`}
                  >
                    {opt.detail}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Note */}
        <div className="space-y-1.5">
          <label htmlFor="source-focus-note" className="block text-xs font-semibold text-ink">
            Yêu cầu tùy chỉnh thêm (tùy chọn)
          </label>
          <input
            id="source-focus-note"
            type="text"
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="Ví dụ: Tăng độ khó phương án nhiễu, tập trung phó từ & ngữ pháp tương phản"
            className="w-full px-3.5 py-2 text-sm bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
          />
        </div>

        {errorMessage && (
          <div
            role="alert"
            data-testid="source-exam-error"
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
          data-testid="generate-source-exam-btn"
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang phân tích tài liệu & sinh đề N2...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Sinh đề luyện tập từ nguồn này</span>
            </>
          )}
        </button>
      </form>

      {/* Right: Generated Exam Preview & Saved Source Exams History */}
      <div className="lg:col-span-7 space-y-6">
        {isGenerating ? (
          <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-indigo-jp animate-spin" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Gemini đang khai thác nguồn & biên soạn đề thi thử JLPT N2
                </h2>
                <p className="text-xs text-ink-muted">
                  Đang trích xuất đoạn đọc hiểu, tạo câu điền khuyết bối cảnh, dựng câu dấu sao ★ và giải thích chi tiết...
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
          <section
            data-testid="source-exam-preview"
            className="bg-paper border border-hairline rounded-xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-hairline">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-pine">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Đề luyện tập đã sẵn sàng & lưu vào kho dữ liệu</span>
                </div>
                <h2 className="text-base font-semibold text-ink">
                  {lastResult.normalized.exam.title}
                </h2>
                {lastResult.normalized.exam.sourceSummaryVi && (
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {lastResult.normalized.exam.sourceSummaryVi}
                  </p>
                )}
                <p className="text-xs text-ink-muted tabular-nums">
                  {lastResult.normalized.items.length} câu từ vựng/ngữ pháp ·{' '}
                  {lastResult.normalized.starQuestions.length} câu dấu sao ★ ·{' '}
                  {lastResult.normalized.passages.length} bài đọc hiểu
                </p>
              </div>

              <button
                type="button"
                data-testid="play-generated-exam-btn"
                onClick={() => onPlaySourceExam(lastResult.normalized.exam)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Làm đề này ngay</span>
              </button>
            </div>

            {/* Verified Web Citations when generated via Search or URL */}
            {lastResult.normalized.exam.citations.length > 0 && (
              <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1.5">
                <p className="text-xs font-semibold text-ink">Nguồn báo chí / tài liệu tham khảo</p>
                <ul className="space-y-1">
                  {lastResult.normalized.exam.citations.map((c) => (
                    <li key={c.uri} className="text-xs">
                      <a
                        href={c.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-indigo-jp hover:underline break-all"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span>{c.title}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Reading Passage Preview */}
            {lastResult.normalized.passages.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide">
                  Đọc hiểu chuyển thể ({lastResult.normalized.passages.length})
                </h3>
                <div className="divide-y divide-hairline border border-hairline rounded-lg overflow-hidden">
                  {lastResult.normalized.passages.map((p) => (
                    <div key={p.id} className="p-4 bg-subtle/40 space-y-1.5">
                      <p className="font-jp text-sm font-bold text-ink">{p.titleJp}</p>
                      <p className="text-xs text-ink-muted">{p.titleVi}</p>
                      <p className="font-jp text-xs text-ink line-clamp-3 leading-relaxed">
                        {p.passageJp}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Extracted Vocab / Grammar / Kanji Items Preview */}
            {lastResult.normalized.items.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide">
                  Kiến thức rút trích vào đề & Flashcard ({lastResult.normalized.items.length})
                </h3>
                <div className="divide-y divide-hairline max-h-72 overflow-y-auto pr-1">
                  {lastResult.normalized.items.map((item) => (
                    <div key={item.id} className="py-3 first:pt-0 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-jp text-base font-bold text-ink">
                            {item.term}
                          </span>
                          <span className="font-jp text-xs text-indigo-jp">{item.reading}</span>
                          <span className="text-[11px] text-ink-muted">
                            · {SKILL_LABELS[item.skill]}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => speakJapanese(item.term, speechRate)}
                          aria-label={`Nghe phát âm ${item.term}`}
                          className="p-1 text-ink-muted hover:text-indigo-jp cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs font-medium text-ink">{item.meaning}</p>
                      {item.blankSentence && (
                        <p className="font-jp text-xs text-ink-muted">{item.blankSentence}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-ink">
              Biến báo Nhật & Đề thi cũ thành đề luyện thi JLPT N2 thực chiến
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              Thay vì chỉ học thuộc từng từ rời rạc, bạn có thể khai thác trực tiếp tin tức Nhật
              Bản thực tế (NHK, Nikkei, Asahi) hoặc đề thi JLPT N2 các năm trước (văn bản, link,
              PDF hoặc ảnh chụp) để tự động biên soạn một đề thi thử hoàn chỉnh.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
              <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1">
                <p className="font-semibold text-ink">Đọc hiểu chuẩn Mondai 10</p>
                <p className="text-ink-muted">
                  Chuyển thể đoạn báo thành bài đọc N2 có 4 lựa chọn gây nhiễu & giải thích chi tiết.
                </p>
              </div>
              <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1">
                <p className="font-semibold text-ink">Điền khuyết & Dấu sao ★</p>
                <p className="text-ink-muted">
                  Trích từ vựng, Kanji và cấu trúc câu trong nguồn thành bài điền chỗ trống và Mondai 8.
                </p>
              </div>
              <div className="bg-subtle border border-hairline rounded-lg p-3.5 space-y-1">
                <p className="font-semibold text-ink">Đồng bộ Flashcard SRS</p>
                <p className="text-ink-muted">
                  Mọi từ vựng và ngữ pháp mới trích từ bài báo tự động lưu vào kho để bạn ôn lặp lại.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Saved History of Source-Generated Practice Exams */}
        <section className="bg-paper border border-hairline rounded-xl p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Các đề đã sinh từ bài báo & đề thi cũ ({sourceExams.length})
            </h2>
            <span className="text-[11px] text-ink-muted">Bấm Làm đề để luyện lại bất cứ lúc nào</span>
          </div>

          {sourceExams.length === 0 ? (
            <p className="text-xs text-ink-muted">
              Chưa có đề nào được sinh từ báo Nhật hoặc đề thi cũ. Hãy chọn một chủ đề gợi ý hoặc
              dán đoạn báo mẫu bên trái để bắt đầu.
            </p>
          ) : (
            <div className="divide-y divide-hairline">
              {sourceExams.map((exam) => {
                const totalQ =
                  exam.itemIds.length + exam.starQuestionIds.length + exam.readingPassageIds.length;
                return (
                  <div
                    key={exam.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-ink truncate">{exam.title}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {SOURCE_TYPE_LABELS[exam.sourceType]} · {totalQ} câu ({exam.itemIds.length} từ/ngữ pháp · {exam.starQuestionIds.length} ★ · {exam.readingPassageIds.length} đọc hiểu)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlaySourceExam(exam)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Làm đề</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
