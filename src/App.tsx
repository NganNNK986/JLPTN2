import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import {
  AppState,
  AppView,
  GeneratedSourceExam,
  QuizMode,
  ReadingPassage,
  ReviewRating,
  SrsRecord,
  StarOrderQuestion,
  StudyItem,
  StudyPackMeta,
  StudySkillType,
} from './types/jlpt';
import {
  fetchRemoteProgress,
  loadAppState,
  mergeRemoteProgressIntoState,
  pushRemoteProgress,
  saveAppState,
} from './utils/storage';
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
import { NormalizedSourceExamResult } from './utils/sourceExam';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { FlashcardView } from './components/FlashcardView';
import { QuizView } from './components/QuizView';
import { GeneratorTab, GeneratorView } from './components/GeneratorView';
import { LibraryView } from './components/LibraryView';

const THEME_STORAGE_KEY = 'jlpt_n2_theme';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [generatorTab, setGeneratorTab] = useState<GeneratorTab>('source_exam');
  const [activeSourceExamId, setActiveSourceExamId] = useState<string | null>(null);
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

  // Auto-save every state mutation to localStorage (offline cache/fallback)
  useEffect(() => {
    const res = saveAppState(state);
    if (!res.ok && res.error) {
      setStorageWarning(res.error);
    } else {
      setStorageWarning(null);
    }
  }, [state]);

  // Non-blocking initial pull of authenticated user's SRS & analytics from PostgreSQL
  const hasMountedProgressSyncRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    fetchRemoteProgress().then((remote) => {
      if (cancelled || !remote) return;
      setState((prev) => mergeRemoteProgressIntoState(prev, remote));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced background push of SRS & analytics to PostgreSQL (silent offline fallback)
  useEffect(() => {
    if (!hasMountedProgressSyncRef.current) {
      hasMountedProgressSyncRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      void pushRemoteProgress(state);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state.items, state.dailyLogs, state.examDate, state.speechRate]);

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

  const handleSaveSourceExam = (result: NormalizedSourceExamResult) => {
    const existingItemByKey = new Map<string, StudyItem>();
    for (const it of state.items) {
      existingItemByKey.set(buildDedupeKey(it.skill, it.term), it);
    }

    const freshItems: StudyItem[] = [];
    const enrichById = new Map<string, Partial<StudyItem>>();
    const resolvedItemIds: string[] = [];

    for (const item of result.items) {
      const key = buildDedupeKey(item.skill, item.term);
      const existing = existingItemByKey.get(key);
      if (existing) {
        resolvedItemIds.push(existing.id);
        if (!existing.blankSentence && item.blankSentence && item.blankAnswer) {
          enrichById.set(existing.id, {
            blankSentence: item.blankSentence,
            blankAnswer: item.blankAnswer,
            blankDistractors: item.blankDistractors,
          });
        }
      } else {
        existingItemByKey.set(key, item);
        freshItems.push(item);
        resolvedItemIds.push(item.id);
      }
    }

    const existingStarBySentence = new Map<string, string>();
    for (const sq of state.starQuestions) {
      existingStarBySentence.set(sq.fullSentenceJp.trim(), sq.id);
    }
    const freshStars: StarOrderQuestion[] = [];
    const resolvedStarIds: string[] = [];
    for (const sq of result.starQuestions) {
      const key = sq.fullSentenceJp.trim();
      const existingId = existingStarBySentence.get(key);
      if (existingId) {
        resolvedStarIds.push(existingId);
      } else {
        existingStarBySentence.set(key, sq.id);
        freshStars.push(sq);
        resolvedStarIds.push(sq.id);
      }
    }

    const existingPassageByTitle = new Map<string, string>();
    for (const p of state.readingPassages) {
      existingPassageByTitle.set(p.titleJp.trim().toLowerCase(), p.id);
    }
    const freshPassages: ReadingPassage[] = [];
    const resolvedPassageIds: string[] = [];
    for (const p of result.passages) {
      const key = p.titleJp.trim().toLowerCase();
      const existingId = existingPassageByTitle.get(key);
      if (existingId) {
        resolvedPassageIds.push(existingId);
      } else {
        existingPassageByTitle.set(key, p.id);
        freshPassages.push(p);
        resolvedPassageIds.push(p.id);
      }
    }

    const savedExam: GeneratedSourceExam = {
      ...result.exam,
      itemIds: resolvedItemIds,
      starQuestionIds: resolvedStarIds,
      readingPassageIds: resolvedPassageIds,
    };

    const freshCountByPack = new Map<string, number>();
    for (const it of freshItems) {
      freshCountByPack.set(it.packId, (freshCountByPack.get(it.packId) ?? 0) + 1);
    }
    for (const p of freshPassages) {
      freshCountByPack.set(p.packId, (freshCountByPack.get(p.packId) ?? 0) + 1);
    }
    const freshPacks = result.packs
      .map((pack) => ({ ...pack, itemCount: freshCountByPack.get(pack.id) ?? 0 }))
      .filter((pack) => pack.itemCount > 0);

    setState((prev) => {
      const updatedPrevItems =
        enrichById.size > 0
          ? prev.items.map((it) => {
              const patch = enrichById.get(it.id);
              return patch ? { ...it, ...patch } : it;
            })
          : prev.items;
      const mergedItems = [...freshItems, ...updatedPrevItems];
      const mergedPassages = [...freshPassages, ...prev.readingPassages];
      const mergedPacks = [...freshPacks, ...prev.packs];
      const organized = organizeAllStudyPacks(mergedItems, mergedPacks, mergedPassages);
      return {
        ...prev,
        items: organized.items,
        packs: organized.packs,
        starQuestions: [...freshStars, ...prev.starQuestions],
        readingPassages: mergedPassages,
        sourceExams: [savedExam, ...(prev.sourceExams ?? [])].slice(0, 30),
      };
    });

    showToast(`Đã sinh đề "${savedExam.title}" và lưu vào kho`);
    return {
      addedItems: freshItems.length,
      addedStars: freshStars.length,
      addedPassages: freshPassages.length,
    };
  };

  const handlePlaySourceExam = (exam: GeneratedSourceExam) => {
    setActiveSourceExamId(exam.id);
    setActiveView('quiz');
  };

  const handleOpenGenerator = (tab: GeneratorTab = 'source_exam') => {
    setGeneratorTab(tab);
    setActiveView('generator');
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
      setActiveSourceExamId(null);
      setQuizInitialMode('reading');
      setActiveView('quiz');
      return;
    }
    setFlashcardPackId(pack.id);
    setActiveView('flashcard');
  };

  const handleStartQuizMode = (mode: 'mixed' | 'star_order' | 'reading') => {
    setActiveSourceExamId(null);
    setQuizInitialMode(mode);
    setActiveView('quiz');
  };

  const activeSourceExam = activeSourceExamId
    ? (state.sourceExams ?? []).find((e) => e.id === activeSourceExamId) ?? null
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-washi text-ink transition-colors duration-200">
      <Header
        activeView={activeView}
        onNavigate={(view) => {
          if (view === 'flashcard') setFlashcardPackId('all');
          if (view === 'quiz') setActiveSourceExamId(null);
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
            onNavigate={(view) => {
              if (view === 'generator') {
                handleOpenGenerator('topic_pack');
                return;
              }
              setActiveView(view);
            }}
            onStudyPack={handleStudyPack}
            onStartQuizMode={handleStartQuizMode}
            onOpenSourceExamStudio={() => handleOpenGenerator('source_exam')}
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
            onOpenGenerator={() => handleOpenGenerator('topic_pack')}
          />
        )}

        {activeView === 'quiz' && (
          <QuizView
            items={state.items}
            packs={state.packs}
            starQuestions={state.starQuestions}
            readingPassages={state.readingPassages}
            initialMode={quizInitialMode}
            activeSourceExam={activeSourceExam}
            speechRate={state.speechRate}
            onRecordQuizResult={handleRecordQuizResult}
            onClearSourceExam={() => setActiveSourceExamId(null)}
            onOpenGenerator={() => handleOpenGenerator('source_exam')}
          />
        )}

        {activeView === 'generator' && (
          <GeneratorView
            existingItems={state.items}
            packs={state.packs}
            sourceExams={state.sourceExams ?? []}
            initialTab={generatorTab}
            speechRate={state.speechRate}
            onSaveGeneratedPack={handleSaveGeneratedPack}
            onSaveSourceExam={handleSaveSourceExam}
            onPlaySourceExam={handlePlaySourceExam}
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
