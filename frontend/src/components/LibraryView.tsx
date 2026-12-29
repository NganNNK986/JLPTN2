import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  AppState,
  MemoryStatus,
  SKILL_LABELS,
  STATUS_LABELS,
  StudyItem,
  StudySkillType,
} from '../types/jlpt';
import {
  ImportSummary,
  compareTopicNames,
  exportItemsToCsv,
  exportStateToJson,
  getCsvTemplateContent,
  importFromCsvText,
  importFromJsonText,
} from '../utils/importExport';
import { createInitialSrs } from '../utils/srs';
import { speakJapanese } from '../utils/speech';
import {
  type ContentBatchSummary,
  fetchContentBatches,
  submitContentBatch,
  type UserRole,
} from '../utils/authClient';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface LibraryViewProps {
  state: AppState;
  userRole: UserRole;
  watermark?: WatermarkIdentity;
  onAddItemsBatch: (summary: ImportSummary, packName: string, defaultSkill: StudySkillType) => void;
  onAddManualItem: (item: StudyItem) => void;
  onUpdateItem: (item: StudyItem) => void;
  onResetItemSrs: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
}

const PAGE_SIZE = 40;

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function LibraryView({
  state,
  userRole,
  watermark,
  onAddItemsBatch,
  onAddManualItem,
  onUpdateItem,
  onResetItemSrs,
  onDeleteItem,
}: LibraryViewProps) {
  const canIngestJson = userRole === 'moderator' || userRole === 'admin';
  const [batches, setBatches] = useState<ContentBatchSummary[]>([]);

  const loadBatches = useCallback(async () => {
    if (!canIngestJson) return;
    try {
      const list = await fetchContentBatches('all');
      setBatches(list);
    } catch {
      // Non-blocking when offline
    }
  }, [canIngestJson]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);
  const [search, setSearch] = useState('');
  const [skillFilter, setSkillFilter] = useState<'all' | StudySkillType>('all');
  const [packFilter, setPackFilter] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | MemoryStatus>('all');
  const [page, setPage] = useState(1);

  // Import panel state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importDefaultSkill, setImportDefaultSkill] = useState<StudySkillType>('vocab');
  const [importPackName, setImportPackName] = useState('Bộ deck N2 nhập ngoài');
  const [pasteText, setPasteText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add / Edit Card Modal state
  const [showCardModal, setShowCardModal] = useState(false);
  const [editingItem, setEditingItem] = useState<StudyItem | null>(null);
  const [formSkill, setFormSkill] = useState<StudySkillType>('vocab');
  const [formTopic, setFormTopic] = useState('Ghi chú cá nhân N2');
  const [formTerm, setFormTerm] = useState('');
  const [formReading, setFormReading] = useState('');
  const [formHanViet, setFormHanViet] = useState('');
  const [formMeaning, setFormMeaning] = useState('');
  const [formExampleJp, setFormExampleJp] = useState('');
  const [formExampleVi, setFormExampleVi] = useState('');
  const [formTip, setFormTip] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const studyPacks = useMemo(
    () =>
      state.packs.filter(
        (p) => p.skill !== 'reading' && (skillFilter === 'all' || p.skill === skillFilter)
      ),
    [state.packs, skillFilter]
  );

  const availableTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of state.items) {
      if (skillFilter !== 'all' && item.skill !== skillFilter) continue;
      if (packFilter !== 'all' && item.packId !== packFilter) continue;
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => compareTopicNames(a, b))
      .map(([topic, count]) => ({ topic, count }));
  }, [state.items, skillFilter, packFilter]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (skillFilter !== 'all' && item.skill !== skillFilter) return false;
      if (packFilter !== 'all' && item.packId !== packFilter) return false;
      if (topicFilter !== 'all' && item.topic !== topicFilter) return false;
      if (statusFilter !== 'all' && item.srs.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.reading.toLowerCase().includes(q) ||
        item.hanViet.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q)
      );
    });
  }, [state.items, search, skillFilter, packFilter, topicFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openAddModal = () => {
    setEditingItem(null);
    setFormSkill('vocab');
    setFormTopic('Ghi chú cá nhân N2');
    setFormTerm('');
    setFormReading('');
    setFormHanViet('');
    setFormMeaning('');
    setFormExampleJp('');
    setFormExampleVi('');
    setFormTip('');
    setFormError(null);
    setShowCardModal(true);
  };

  const openEditModal = (item: StudyItem) => {
    setEditingItem(item);
    setFormSkill(item.skill);
    setFormTopic(item.topic);
    setFormTerm(item.term);
    setFormReading(item.reading);
    setFormHanViet(item.hanViet === '—' ? '' : item.hanViet);
    setFormMeaning(item.meaning);
    setFormExampleJp(item.exampleJp);
    setFormExampleVi(item.exampleVi);
    setFormTip(item.distinctionTip);
    setFormError(null);
    setShowCardModal(true);
  };

  const processImportedText = async (rawText: string, filenameHint?: string) => {
    if (!canIngestJson) {
      setImportFeedback({
        type: 'error',
        message: 'Chỉ Moderator hoặc Admin mới có quyền nhập liệu JSON/CSV vào kho.',
      });
      return;
    }

    const trimmed = rawText.trim();
    if (!trimmed) {
      setImportFeedback({ type: 'error', message: 'Nội dung tệp rỗng. Vui lòng chọn tệp CSV/JSON hợp lệ.' });
      return;
    }

    try {
      const isJson =
        filenameHint?.toLowerCase().endsWith('.json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[');

      if (isJson) {
        // Moderator/Admin JSON import submits a draft batch to backend for Admin approval (no direct publish shortcut)
        const parsed = JSON.parse(trimmed) as unknown;
        const packTitle = importPackName.trim() || filenameHint || 'Bản nháp JSON N2';
        const bodyPayload = Array.isArray(parsed)
          ? { title: packTitle, defaultSkill: importDefaultSkill, defaultTopic: packTitle, items: parsed }
          : {
              ...(parsed as Record<string, unknown>),
              title: packTitle,
              defaultSkill: importDefaultSkill,
              defaultTopic: packTitle,
            };

        const batchRes = await submitContentBatch(bodyPayload);
        setImportFeedback({
          type: 'success',
          message: `${batchRes.message} (${batchRes.importedCount} mục hợp lệ${
            batchRes.skippedInvalid > 0 ? `, bỏ qua ${batchRes.skippedInvalid} dòng lỗi` : ''
          }). Dữ liệu sẽ xuất hiện trong kho sau khi Admin phê duyệt.`,
        });
        setPasteText('');
        void loadBatches();
        return;
      }

      const summary = importFromCsvText(trimmed, state.items, {
        defaultSkill: importDefaultSkill,
        defaultTopic: importPackName.trim() || 'Bộ thẻ nhập CSV',
      });

      const totalAdded = summary.addedItems.length;
      if (totalAdded === 0) {
        setImportFeedback({
          type: 'error',
          message: `Không có mục mới nào được thêm (trùng lặp: ${summary.skippedDuplicates}, dòng thiếu dữ liệu: ${summary.invalidRows}).`,
        });
        return;
      }

      onAddItemsBatch(
        summary,
        importPackName.trim() || filenameHint || 'Bộ deck N2 nhập ngoài',
        importDefaultSkill
      );
      setImportFeedback({
        type: 'success',
        message: `Đã nhập thành công ${summary.addedItems.length} thẻ học từ CSV${
          summary.skippedDuplicates > 0 ? ` (bỏ qua ${summary.skippedDuplicates} mục trùng)` : ''
        }.`,
      });
      setPasteText('');
      setPage(1);
    } catch (err) {
      setImportFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? `Lỗi đọc tệp nhập: ${err.message}`
            : 'Định dạng JSON/CSV không hợp lệ.',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void processImportedText(String(reader.result ?? ''), file.name);
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleExportCsv = () => {
    const csv = exportItemsToCsv(filteredItems.length > 0 ? filteredItems : state.items);
    triggerDownload(`jlpt-n2-deck-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    const json = exportStateToJson(state);
    triggerDownload(
      `jlpt-n2-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json;charset=utf-8;'
    );
  };

  const handleDownloadTemplate = () => {
    triggerDownload('jlpt-n2-template.csv', getCsvTemplateContent(), 'text/csv;charset=utf-8;');
  };

  const handleSaveCardModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTerm.trim() || !formMeaning.trim()) {
      setFormError('Vui lòng nhập đầy đủ Từ gốc / Mẫu ngữ pháp và Nghĩa tiếng Việt.');
      return;
    }

    if (editingItem) {
      onUpdateItem({
        ...editingItem,
        skill: formSkill,
        topic: formTopic.trim() || editingItem.topic,
        term: formTerm.trim(),
        reading: formReading.trim() || formTerm.trim(),
        hanViet: formHanViet.trim() || '—',
        meaning: formMeaning.trim(),
        exampleJp: formExampleJp.trim(),
        exampleVi: formExampleVi.trim(),
        distinctionTip: formTip.trim(),
      });
    } else {
      const item: StudyItem = {
        id: `manual-${Date.now()}`,
        skill: formSkill,
        topic: formTopic.trim() || 'Ghi chú cá nhân N2',
        packId: 'manual-pack',
        term: formTerm.trim(),
        reading: formReading.trim() || formTerm.trim(),
        hanViet: formHanViet.trim() || '—',
        meaning: formMeaning.trim(),
        exampleJp: formExampleJp.trim(),
        exampleVi: formExampleVi.trim(),
        distinctionTip: formTip.trim(),
        createdAt: new Date().toISOString(),
        source: 'manual',
        srs: createInitialSrs(),
      };
      onAddManualItem(item);
    }

    setShowCardModal(false);
    setEditingItem(null);
    setFormError(null);
  };

  const statusTextColor = (st: MemoryStatus) => {
    if (st === 'mastered') return 'text-pine font-medium';
    if (st === 'hard') return 'text-ochre font-medium';
    if (st === 'forgot') return 'text-hanko font-medium';
    return 'text-ink-muted';
  };

  return (
    <div className="relative space-y-6">
      <WatermarkLayer watermark={watermark} scopeLabel="LIBRARY-EXPORT" />
      {/* Header + Import/Export Action Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-ink">
            Kho học liệu & Nhập/Xuất dữ liệu
          </h1>
          <p className="text-sm text-ink-muted mt-1 tabular-nums">
            Hiện có{' '}
            <strong className="font-mono text-ink">
              {state.items.length.toLocaleString('vi-VN')}
            </strong>{' '}
            mục từ vựng/Kanji/ngữ pháp và{' '}
            <strong className="font-mono text-ink">{state.readingPassages.length}</strong> bài đọc
            hiểu được lưu tự động.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canIngestJson ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowImportPanel((prev) => !prev);
                  setImportFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Nhập JSON / CSV (Bản nháp)</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-ink-muted" />
                <span>Xuất CSV</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-ink-muted" />
                <span>Sao lưu JSON</span>
              </button>

              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-jp" />
                <span>Thêm thẻ</span>
              </button>
            </>
          ) : (
            <span className="inline-flex items-center px-3 py-1.5 text-[11px] font-medium text-ink-muted bg-subtle border border-hairline rounded-lg">
              Chế độ chỉ đọc (Học viên) · Nhập/Xuất dữ liệu dành cho Moderator & Admin
            </span>
          )}
        </div>
      </div>

      {/* Submitted Draft Batches Tracker (Moderator / Admin only) */}
      {canIngestJson && batches.length > 0 && (
        <section className="bg-paper border border-hairline rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
              <ClipboardList className="w-3.5 h-3.5 text-indigo-jp" />
              <span>Bản nháp JSON đã gửi duyệt ({batches.length})</span>
            </h2>
          </div>
          <div className="divide-y divide-hairline text-xs">
            {batches.slice(0, 6).map((b) => (
              <div key={b.id} className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium text-ink">{b.title}</span>
                  <span className="text-ink-muted ml-2">
                    ({SKILL_LABELS[b.defaultSkill]} · {b.itemCount} mục)
                  </span>
                  {b.reviewNote && (
                    <span className="text-ink-muted block text-[11px]">Ghi chú Admin: {b.reviewNote}</span>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    b.status === 'draft'
                      ? 'bg-ochre/15 text-ochre'
                      : b.status === 'approved'
                        ? 'bg-pine/15 text-pine'
                        : 'bg-hanko/15 text-hanko'
                  }`}
                >
                  {b.status === 'draft'
                    ? 'Chờ Admin duyệt'
                    : b.status === 'approved'
                      ? 'Đã phát hành'
                      : 'Từ chối'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Collapsible Import JSON / CSV Panel (Moderator / Admin only) */}
      {canIngestJson && showImportPanel && (
        <section className="bg-paper border border-hairline rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-ink">
                Nạp bộ deck 6.000 từ N2 từ file CSV hoặc JSON
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Hỗ trợ tự nhận diện cột tiếng Anh/Việt (<span className="font-mono">term, reading, hanViet, meaning, skill, topic, exampleJp, exampleVi, distinctionTip</span>) và lọc trùng tự động.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              aria-label="Đóng bảng nhập file"
              className="p-1.5 text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="import-pack-name" className="block text-xs font-medium text-ink mb-1">
                Tên bộ thẻ sau khi nhập
              </label>
              <input
                id="import-pack-name"
                type="text"
                value={importPackName}
                onChange={(e) => setImportPackName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>

            <div>
              <label htmlFor="import-default-skill" className="block text-xs font-medium text-ink mb-1">
                Kỹ năng mặc định (nếu file thiếu cột skill)
              </label>
              <select
                id="import-default-skill"
                value={importDefaultSkill}
                onChange={(e) => setImportDefaultSkill(e.target.value as StudySkillType)}
                className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg"
              >
                <option value="vocab">Từ vựng</option>
                <option value="kanji">Kanji</option>
                <option value="grammar">Ngữ pháp</option>
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={handleFileChange}
                className="sr-only"
                id="deck-file-upload"
              />
              <div className="flex items-center gap-2">
                <label
                  htmlFor="deck-file-upload"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Chọn file .CSV / .JSON</span>
                </label>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-3 py-2 text-xs font-medium text-indigo-jp bg-subtle hover:bg-surface-hover border border-hairline rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                >
                  CSV mẫu
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="paste-import-area" className="block text-xs font-medium text-ink">
              Hoặc dán trực tiếp dữ liệu CSV / JSON vào đây
            </label>
            <textarea
              id="paste-import-area"
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'term,reading,hanViet,meaning,exampleJp,exampleVi\n見積もり,みつもり,KIẾN TÍCH,Bảng báo giá,見積もりを送る。,Gửi bảng báo giá.'}
              className="w-full px-3.5 py-2.5 text-xs font-mono bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
            />
            <div className="flex items-center justify-between gap-4">
              {importFeedback ? (
                <p
                  role="status"
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    importFeedback.type === 'success' ? 'text-pine' : 'text-hanko'
                  }`}
                >
                  {importFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4" />}
                  <span>{importFeedback.message}</span>
                </p>
              ) : (
                <span className="text-xs text-ink-muted">
                  Tương thích định dạng xuất từ Anki, Excel UTF-8 CSV và JSON backup.
                </span>
              )}

              <button
                type="button"
                onClick={() => void processImportedText(pasteText)}
                className="px-4 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              >
                Nhập từ vùng dán
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-paper border border-hairline rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Tìm kiếm trong kho từ N2"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm Kanji, Hiragana, Hán Việt, nghĩa tiếng Việt..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-subtle text-ink placeholder:text-ink-muted border border-hairline rounded-lg focus:outline-none focus:bg-paper focus:border-indigo-jp"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg self-start">
            {(['all', 'kanji', 'vocab', 'grammar'] as const).map((sk) => (
              <button
                key={sk}
                type="button"
                onClick={() => {
                  setSkillFilter(sk);
                  setPackFilter('all');
                  setTopicFilter('all');
                  setPage(1);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  skillFilter === sk
                    ? 'bg-paper text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {sk === 'all' ? 'Tất cả' : SKILL_LABELS[sk]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-hairline">
          <select
            aria-label="Lọc theo gói học"
            value={packFilter}
            onChange={(e) => {
              setPackFilter(e.target.value);
              setTopicFilter('all');
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[280px] sm:max-w-[320px] truncate"
          >
            <option value="all">Mọi gói học ({studyPacks.length})</option>
            {skillFilter === 'all' ? (
              (['kanji', 'vocab', 'grammar'] as const).map((sk) => {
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
              })
            ) : (
              studyPacks.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.itemCount})
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Lọc theo chủ đề"
            value={topicFilter}
            onChange={(e) => {
              setTopicFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg max-w-[280px] sm:max-w-[320px] truncate"
          >
            <option value="all">Mọi chủ đề ({availableTopics.length})</option>
            {availableTopics.map((t) => (
              <option key={t.topic} value={t.topic}>
                {t.topic} ({t.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo mức độ ghi nhớ"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | MemoryStatus);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs font-medium text-ink bg-subtle border border-hairline rounded-lg"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="new">Mới</option>
            <option value="forgot">Quên</option>
            <option value="hard">Khó</option>
            <option value="mastered">Đã thuộc</option>
          </select>
        </div>
      </div>

      {/* High-Density Paginated Data Table */}
      <div className="bg-paper border border-hairline rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline bg-subtle text-xs font-semibold text-ink-muted">
                <th className="py-3 px-4 w-[18%]">Từ gốc / Mẫu</th>
                <th className="py-3 px-4 w-[18%]">Hiragana · Hán Việt</th>
                <th className="py-3 px-4 w-[36%]">Nghĩa & Mẹo phân biệt</th>
                <th className="py-3 px-4 w-[14%]">Kỹ năng · Trạng thái</th>
                <th className="py-3 px-4 text-right w-[14%]">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-sm">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center text-sm text-ink-muted">
                    Không tìm thấy mục nào khớp với từ khóa hoặc bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                pageItems.map((item) => (
                  <tr key={item.id} className="hover:bg-subtle/60 transition-colors align-top">
                    <td className="py-3.5 px-4">
                      <span className="font-jp text-base font-bold text-ink block">
                        {item.term}
                      </span>
                      <span className="text-[11px] text-ink-muted block mt-0.5 truncate max-w-[180px]">
                        {item.topic}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-jp text-xs text-indigo-jp block">{item.reading}</span>
                      {item.hanViet && item.hanViet !== '—' && (
                        <span className="font-mono text-[11px] text-ink-muted block mt-0.5">
                          {item.hanViet}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 space-y-1">
                      <p className="text-sm font-medium text-ink">{item.meaning}</p>
                      {item.distinctionTip.trim() !== '' && (
                        <p className="text-xs text-ink-muted line-clamp-2">{item.distinctionTip}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span className="text-ink-muted block">{SKILL_LABELS[item.skill]}</span>
                      <span className={`block mt-0.5 ${statusTextColor(item.srs.status)}`}>
                        {STATUS_LABELS[item.srs.status]}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => speakJapanese(item.term, state.speechRate)}
                          aria-label={`Phát âm ${item.term}`}
                          className="p-1.5 text-ink-muted hover:text-indigo-jp rounded hover:bg-surface-hover cursor-pointer transition-colors"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                        {canIngestJson && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Chỉnh sửa ${item.term}`}
                              className="p-1.5 text-ink-muted hover:text-indigo-jp rounded hover:bg-surface-hover cursor-pointer transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.id)}
                              aria-label={`Xóa ${item.term}`}
                              className="p-1.5 text-ink-muted hover:text-hanko rounded hover:bg-hanko/10 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-hairline bg-subtle/60 flex items-center justify-between text-xs text-ink-muted">
          <span className="tabular-nums">
            Hiển thị {filteredItems.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredItems.length)} trong tổng số{' '}
            {filteredItems.length.toLocaleString('vi-VN')} mục
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 bg-paper border border-hairline rounded text-ink disabled:opacity-40 cursor-pointer"
            >
              Trước
            </button>
            <span className="font-mono tabular-nums">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 bg-paper border border-hairline rounded text-ink disabled:opacity-40 cursor-pointer"
            >
              Sau
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Study Item Modal */}
      {showCardModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="card-modal-title"
          data-testid="card-editor-modal"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveCardModal}
            className="w-full max-w-lg bg-paper border border-hairline rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-lg"
          >
            <div className="flex items-center justify-between">
              <h2 id="card-modal-title" className="text-base font-semibold text-ink">
                {editingItem ? `Chỉnh sửa thẻ: ${editingItem.term}` : 'Thêm mục kiến thức N2 mới'}
              </h2>
              <button
                type="button"
                onClick={() => setShowCardModal(false)}
                aria-label="Đóng hộp thoại thẻ học"
                className="p-1.5 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="manual-skill" className="block text-xs font-medium text-ink mb-1">
                  Kỹ năng
                </label>
                <select
                  id="manual-skill"
                  value={formSkill}
                  onChange={(e) => setFormSkill(e.target.value as StudySkillType)}
                  className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg"
                >
                  <option value="kanji">Kanji</option>
                  <option value="vocab">Từ vựng</option>
                  <option value="grammar">Ngữ pháp</option>
                </select>
              </div>
              <div>
                <label htmlFor="manual-topic" className="block text-xs font-medium text-ink mb-1">
                  Chủ đề
                </label>
                <input
                  id="manual-topic"
                  type="text"
                  value={formTopic}
                  onChange={(e) => setFormTopic(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="manual-term" className="block text-xs font-medium text-ink mb-1">
                  Từ gốc *
                </label>
                <input
                  id="manual-term"
                  type="text"
                  value={formTerm}
                  onChange={(e) => setFormTerm(e.target.value)}
                  placeholder="把握"
                  className="w-full px-3 py-2 text-sm font-jp bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
                />
              </div>
              <div>
                <label htmlFor="manual-reading" className="block text-xs font-medium text-ink mb-1">
                  Hiragana
                </label>
                <input
                  id="manual-reading"
                  type="text"
                  value={formReading}
                  onChange={(e) => setFormReading(e.target.value)}
                  placeholder="はあく"
                  className="w-full px-3 py-2 text-sm font-jp bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
                />
              </div>
              <div>
                <label htmlFor="manual-hv" className="block text-xs font-medium text-ink mb-1">
                  Âm Hán Việt
                </label>
                <input
                  id="manual-hv"
                  type="text"
                  value={formHanViet}
                  onChange={(e) => setFormHanViet(e.target.value)}
                  placeholder="BẢ ÁC"
                  className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
                />
              </div>
            </div>

            <div>
              <label htmlFor="manual-meaning" className="block text-xs font-medium text-ink mb-1">
                Nghĩa tiếng Việt *
              </label>
              <input
                id="manual-meaning"
                type="text"
                value={formMeaning}
                onChange={(e) => setFormMeaning(e.target.value)}
                placeholder="Nắm bắt, hiểu rõ tình hình"
                className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>

            <div>
              <label htmlFor="manual-ex-jp" className="block text-xs font-medium text-ink mb-1">
                Câu ví dụ tiếng Nhật
              </label>
              <input
                id="manual-ex-jp"
                type="text"
                value={formExampleJp}
                onChange={(e) => setFormExampleJp(e.target.value)}
                className="w-full px-3 py-2 text-sm font-jp bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>

            <div>
              <label htmlFor="manual-ex-vi" className="block text-xs font-medium text-ink mb-1">
                Dịch câu ví dụ
              </label>
              <input
                id="manual-ex-vi"
                type="text"
                value={formExampleVi}
                onChange={(e) => setFormExampleVi(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>

            <div>
              <label htmlFor="manual-tip" className="block text-xs font-medium text-ink mb-1">
                Mẹo phân biệt / Ghi chú
              </label>
              <textarea
                id="manual-tip"
                rows={2}
                value={formTip}
                onChange={(e) => setFormTip(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-subtle text-ink border border-hairline rounded-lg focus:outline-none focus:border-indigo-jp"
              />
            </div>

            {formError && <p className="text-xs text-hanko">{formError}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
              {editingItem ? (
                <button
                  type="button"
                  onClick={() => {
                    onResetItemSrs(editingItem.id);
                    setShowCardModal(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ochre hover:bg-ochre/10 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Đặt lại tiến độ SRS</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCardModal(false)}
                  className="px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer transition-colors"
                >
                  {editingItem ? 'Lưu thay đổi' : 'Lưu vào kho từ'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
