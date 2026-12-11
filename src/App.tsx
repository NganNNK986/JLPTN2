import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import {
  AppState,
  AppView,
  QuizMode,
  ReviewRating,
  SrsRecord,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from './types/jlpt';
import { loadAppState, saveAppState } from './utils/storage';
import { applySrsReview, createInitialSrs, formatDateISO, upsertDailyLog } from './utils/srs';
import {
  BUILT_IN_BACKUP_URL,
  BUILT_IN_DECK_URL,
  buildDedupeKey,
  importFromJsonText,
  ImportSummary,
  parseBySkillDeckPayload,
} from './utils/importExport';
import { organizeAllStudyPacks } from './utils/packOrganizer';
import { GeneratePackResult } from './utils/geminiClient';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { FlashcardView } from './components/FlashcardView';
import { QuizView } from './components/QuizView';
import { GeneratorView } from './components/GeneratorView';
import { LibraryView } from './components/LibraryView';

const THEME_STORAGE_KEY = 'jlpt_n2_theme';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [flashcardPackId, setFlashcardPackId] = useState<string>('all');
  const [quizInitialMode, setQuizInitialMode] = useState<QuizMode>('mixed');
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors for theme preference
    }
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Auto-save every state mutation to localStorage
  useEffect(() => {
    const res = saveAppState(state);
    if (!res.ok && res.error) {
      setStorageWarning(res.error);
    } else {
      setStorageWarning(null);
    }
  }, [state]);

  // Hydrate the built-in JLPT N2 Kanji deck (2,029 entries across Tuần 1 – Tuần 8) once,
  // preserving existing starter examples and any user SRS progress in localStorage.
  useEffect(() => {
    if (state.loadedDeckSources?.includes(BUILT_IN_DECK_URL)) return;

    let cancelled = false;
    fetch(BUILT_IN_DECK_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload || typeof payload !== 'object') return;
        setState((prev) => {
          if (prev.loadedDeckSources?.includes(BUILT_IN_DECK_URL)) return prev;
          const summary = parseBySkillDeckPayload(payload as Record<string, unknown>, prev.items, {
            defaultSkill: 'kanji',
            defaultTopic: 'Kho Kanji N2',
            packPrefix: 'n2deck',
            source: 'starter',
          });
          const existingPackIds = new Set(prev.packs.map((p) => p.id));
          const freshPacks = summary.addedPacks.filter((p) => !existingPackIds.has(p.id));
          const organized = organizeAllStudyPacks(
            [...prev.items, ...summary.addedItems],
            [...freshPacks, ...prev.packs],
            prev.readingPassages
          );
          return {
            ...prev,
            items: organized.items,
            packs: organized.packs,
            loadedDeckSources: [...(prev.loadedDeckSources ?? []), BUILT_IN_DECK_URL],
          };
        });
      })
      .catch(() => {
        // Non-blocking fallback if offline or asset unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [state.loadedDeckSources]);

  // Hydrate the reorganized JLPT N2 backup deck (2,766 organized Vocab + 211 Grammar + Kanji) once,
  // preserving any existing user SRS progress and rich starter entries.
  useEffect(() => {
    if (state.loadedDeckSources?.includes(BUILT_IN_BACKUP_URL)) return;

    let cancelled = false;
    fetch(BUILT_IN_BACKUP_URL)
      .then((res) => (res.ok ? res.text() : null))
      .then((rawText) => {
        if (cancelled || !rawText) return;
        setState((prev) => {
          if (prev.loadedDeckSources?.includes(BUILT_IN_BACKUP_URL)) return prev;
          const summary = importFromJsonText(
            rawText,
            prev.items,
            prev.readingPassages,
            prev.starQuestions,
            { defaultSkill: 'vocab', defaultTopic: 'Kho từ N2' }
          );
          const mergedItems = [...prev.items, ...summary.addedItems];
          const mergedReadings = [...prev.readingPassages, ...summary.addedReading];
          const organized = organizeAllStudyPacks(mergedItems, prev.packs, mergedReadings);
          return {
            ...prev,
            items: organized.items,
            packs: organized.packs,
            readingPassages: mergedReadings,
            starQuestions: [...prev.starQuestions, ...summary.addedStarQuestions],
            loadedDeckSources: [...(prev.loadedDeckSources ?? []), BUILT_IN_BACKUP_URL],
          };
        });
      })
      .catch(() => {
        // Non-blocking fallback if offline or asset unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [state.loadedDeckSources]);

  const handleUpdateExamDate = (newDate: string) => {
    setState((prev) => ({ ...prev, examDate: newDate }));
    showToast('Đã cập nhật ngày thi mục tiêu');
  };

  const handleChangeSpeechRate = (rate: number) => {
    setState((prev) => ({ ...prev, speechRate: rate }));
  };

  const handleGradeItem = (itemId: string, rating: ReviewRating) => {
    const todayISO = formatDateISO(new Date());
    setState((prev) => {
      const nextItems = prev.items.map((item) =>
        item.id === itemId
          ? { ...item, srs: applySrsReview(item.srs, rating, todayISO) }
          : item
      );
      const nextLogs = upsertDailyLog(prev.dailyLogs, todayISO, {
        reviewedCount: 1,
        masteredCount: rating === 'mastered' ? 1 : 0,
      });
      return {
        ...prev,
        items: nextItems,
        dailyLogs: nextLogs,
      };
    });
  };

  const handleRestoreItemSrs = (
    itemId: string,
    previousSrs: SrsRecord,
    ratingUndone: ReviewRating
  ) => {
    const todayISO = formatDateISO(new Date());
    setState((prev) => {
      const nextItems = prev.items.map((item) =>
        item.id === itemId ? { ...item, srs: previousSrs } : item
      );
      const nextLogs = prev.dailyLogs.map((log) =>
        log.date === todayISO
          ? {
              ...log,
              reviewedCount: Math.max(0, log.reviewedCount - 1),
              masteredCount:
                ratingUndone === 'mastered'
                  ? Math.max(0, log.masteredCount - 1)
                  : log.masteredCount,
            }
          : log
      );
      return {
        ...prev,
        items: nextItems,
        dailyLogs: nextLogs,
      };
    });
    showToast('Đã hoàn tác đánh giá thẻ vừa rồi');
  };

  const handleRecordQuizResult = (correct: boolean, readingId?: string) => {
    const todayISO = formatDateISO(new Date());
    setState((prev) => {
      const nextLogs = upsertDailyLog(prev.dailyLogs, todayISO, {
        quizTotal: 1,
        quizCorrect: correct ? 1 : 0,
      });
      const nextReadings = readingId
        ? prev.readingPassages.map((r) =>
            r.id === readingId ? { ...r, completed: true, lastCorrect: correct } : r
          )
        : prev.readingPassages;
      return {
        ...prev,
        dailyLogs: nextLogs,
        readingPassages: nextReadings,
      };
    });
  };

  const handleSaveGeneratedPack = (result: GeneratePackResult) => {
    let addedCount = 0;
    let skippedCount = 0;

    if (result.pack.skill === 'reading') {
      const existingTitles = new Set(
        state.readingPassages.map((p) => p.titleJp.trim().toLowerCase())
      );
      const freshPassages = result.passages.filter(
        (p) => !existingTitles.has(p.titleJp.trim().toLowerCase())
      );
      addedCount = freshPassages.length;
      skippedCount = result.passages.length - freshPassages.length;

      if (freshPassages.length > 0) {
        const packMeta: StudyPackMeta = {
          ...result.pack,
          itemCount: freshPassages.length,
        };
        setState((prev) => ({
          ...prev,
          readingPassages: [...freshPassages, ...prev.readingPassages],
          packs: [packMeta, ...prev.packs],
        }));
      }
      return { addedCount, skippedCount };
    }

    const existingKeys = new Set(
      state.items.map((it) => buildDedupeKey(it.skill, it.term))
    );
    const freshItems: StudyItem[] = [];
    for (const it of result.items) {
      const key = buildDedupeKey(it.skill, it.term);
      if (existingKeys.has(key)) {
        skippedCount++;
      } else {
        existingKeys.add(key);
        freshItems.push(it);
      }
    }
    addedCount = freshItems.length;

    const existingStars = new Set(
      state.starQuestions.map((s) => s.fullSentenceJp.trim())
    );
    const freshStars = result.starQuestions.filter(
      (s) => s.fullSentenceJp && !existingStars.has(s.fullSentenceJp.trim())
    );

    if (freshItems.length > 0 || freshStars.length > 0) {
      const packMeta: StudyPackMeta = {
        ...result.pack,
        itemCount: freshItems.length,
      };
      setState((prev) => ({
        ...prev,
        items: [...freshItems, ...prev.items],
        starQuestions: [...freshStars, ...prev.starQuestions],
        packs: [packMeta, ...prev.packs],
      }));
    }

    return { addedCount, skippedCount };
  };

  const handleAddImportedBatch = (
    summary: ImportSummary,
    packName: string,
    defaultSkill: StudySkillType
  ) => {
    const nowIso = new Date().toISOString();
    const generatedPacks: StudyPackMeta[] =
      summary.addedPacks.length > 0
        ? summary.addedPacks
        : summary.addedItems.length > 0
          ? [
              {
                id: summary.addedItems[0]?.packId ?? `import-${Date.now()}`,
                name: packName,
                skill: summary.addedItems[0]?.skill ?? defaultSkill,
                topic: packName,
                itemCount: summary.addedItems.length,
                createdAt: nowIso,
                source: 'import',
              },
            ]
          : [];

    setState((prev) => {
      const existingPackIds = new Set(prev.packs.map((p) => p.id));
      const freshPacks = generatedPacks.filter((p) => !existingPackIds.has(p.id));
      const combinedItems = [...summary.addedItems, ...prev.items];
      const combinedPacks = freshPacks.length > 0 ? [...freshPacks, ...prev.packs] : prev.packs;
      const combinedReadings = [...summary.addedReading, ...prev.readingPassages];
      const organized = organizeAllStudyPacks(combinedItems, combinedPacks, combinedReadings);
      return {
        ...prev,
        items: organized.items,
        readingPassages: combinedReadings,
        starQuestions: [...summary.addedStarQuestions, ...prev.starQuestions],
        packs: organized.packs,
      };
    });
  };

  const handleAddManualItem = (item: StudyItem) => {
    setState((prev) => {
      const organized = organizeAllStudyPacks([item, ...prev.items], prev.packs, prev.readingPassages);
      return {
        ...prev,
        items: organized.items,
        packs: organized.packs,
      };
    });
    showToast(`Đã thêm thẻ "${item.term}" vào kho`);
  };

  const handleUpdateItem = (updated: StudyItem) => {
    setState((prev) => {
      const nextItems = prev.items.map((it) => (it.id === updated.id ? updated : it));
      const organized = organizeAllStudyPacks(nextItems, prev.packs, prev.readingPassages);
      return {
        ...prev,
        items: organized.items,
        packs: organized.packs,
      };
    });
    showToast(`Đã lưu chỉnh sửa "${updated.term}"`);
  };

  const handleResetItemSrs = (itemId: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((it) =>
        it.id === itemId ? { ...it, srs: createInitialSrs() } : it
      ),
    }));
    showToast('Đã đặt lại tiến độ ghi nhớ của thẻ');
  };

  const handleDeleteItem = (itemId: string) => {
    setState((prev) => {
      const nextItems = prev.items.filter((it) => it.id !== itemId);
      const organized = organizeAllStudyPacks(nextItems, prev.packs, prev.readingPassages);
      return {
        ...prev,
        items: organized.items,
        packs: organized.packs,
      };
    });
    showToast('Đã xóa thẻ khỏi kho học liệu');
  };

  const handleStudyPack = (pack: StudyPackMeta) => {
    if (pack.skill === 'reading') {
      setQuizInitialMode('reading');
      setActiveView('quiz');
      return;
    }
    setFlashcardPackId(pack.id);
    setActiveView('flashcard');
  };

  const handleStartQuizMode = (mode: 'mixed' | 'star_order' | 'reading') => {
    setQuizInitialMode(mode);
    setActiveView('quiz');
  };

  return (
    <div className="min-h-screen flex flex-col bg-washi text-ink transition-colors duration-200">
      <Header
        activeView={activeView}
        onNavigate={(view) => {
          if (view === 'flashcard') setFlashcardPackId('all');
          setActiveView(view);
        }}
        onStartQuickStudy={() => {
          setFlashcardPackId('all');
          setActiveView('flashcard');
        }}
      />

      {storageWarning && (
        <div
          role="alert"
          className="bg-hanko/10 border-b border-hanko/30 px-4 py-2 text-center text-xs text-hanko"
        >
          {storageWarning}
        </div>
      )}

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {activeView === 'dashboard' && (
          <DashboardView
            state={state}
            onUpdateExamDate={handleUpdateExamDate}
            onNavigate={setActiveView}
            onStudyPack={handleStudyPack}
            onStartQuizMode={handleStartQuizMode}
          />
        )}

        {activeView === 'flashcard' && (
          <FlashcardView
            items={state.items}
            packs={state.packs}
            initialPackId={flashcardPackId}
            speechRate={state.speechRate}
            onChangeSpeechRate={handleChangeSpeechRate}
            onGradeItem={handleGradeItem}
            onRestoreItemSrs={handleRestoreItemSrs}
            onOpenGenerator={() => setActiveView('generator')}
          />
        )}

        {activeView === 'quiz' && (
          <QuizView
            items={state.items}
            packs={state.packs}
            starQuestions={state.starQuestions}
            readingPassages={state.readingPassages}
            initialMode={quizInitialMode}
            speechRate={state.speechRate}
            onRecordQuizResult={handleRecordQuizResult}
            onOpenGenerator={() => setActiveView('generator')}
          />
        )}

        {activeView === 'generator' && (
          <GeneratorView
            existingItems={state.items}
            packs={state.packs}
            speechRate={state.speechRate}
            onSaveGeneratedPack={handleSaveGeneratedPack}
            onStudyPack={handleStudyPack}
          />
        )}

        {activeView === 'library' && (
          <LibraryView
            state={state}
            onAddItemsBatch={handleAddImportedBatch}
            onAddManualItem={handleAddManualItem}
            onUpdateItem={handleUpdateItem}
            onResetItemSrs={handleResetItemSrs}
            onDeleteItem={handleDeleteItem}
          />
        )}
      </main>

      {/* Non-intrusive bottom-right feedback toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-ink text-washi text-xs font-medium shadow-md border border-hairline"
        >
          <Check className="w-3.5 h-3.5 text-pine shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <footer className="border-t border-hairline bg-washi py-5 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <span>N2 道場 — Lộ trình ôn thi JLPT N2 (1.000 Kanji · 6.000 Từ vựng · 200 Ngữ pháp)</span>
          <div className="flex flex-wrap items-center gap-4">
            <span>Lưu cục bộ · Xuất/nhập JSON & CSV</span>
            <button
              type="button"
              data-testid="theme-toggle"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-md transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-ochre" />
                  <span>Giao diện sáng</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-jp" />
                  <span>Giao diện tối</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
