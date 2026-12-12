import { AppState } from '../types/jlpt';
import { createStarterAppState } from '../data/starterDeck';
import { organizeAllStudyPacks } from './packOrganizer';

export const STORAGE_KEY = 'jlpt_n2_dojo_state_v1';

export function loadAppState(): AppState {
  if (typeof window === 'undefined') {
    const starter = createStarterAppState();
    const org = organizeAllStudyPacks(starter.items, starter.packs, starter.readingPassages);
    return org.changed ? { ...starter, items: org.items, packs: org.packs } : starter;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createStarterAppState();
      const org = organizeAllStudyPacks(initial.items, initial.packs, initial.readingPassages);
      const cleanInitial = org.changed ? { ...initial, items: org.items, packs: org.packs } : initial;
      saveAppState(cleanInitial);
      return cleanInitial;
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const fallback = createStarterAppState();

    const baseItems =
      Array.isArray(parsed.items) && parsed.items.length > 0 ? parsed.items : fallback.items;
    const basePacks =
      Array.isArray(parsed.packs) && parsed.packs.length > 0 ? parsed.packs : fallback.packs;
    const baseReadings =
      Array.isArray(parsed.readingPassages) && parsed.readingPassages.length > 0
        ? parsed.readingPassages
        : fallback.readingPassages;
    const organized = organizeAllStudyPacks(baseItems, basePacks, baseReadings);

    const hydrated: AppState = {
      version: parsed.version ?? fallback.version,
      examDate: parsed.examDate || fallback.examDate,
      items: organized.items,
      starQuestions:
        Array.isArray(parsed.starQuestions) && parsed.starQuestions.length > 0
          ? parsed.starQuestions
          : fallback.starQuestions,
      readingPassages: baseReadings,
      packs: organized.packs,
      dailyLogs: Array.isArray(parsed.dailyLogs) ? parsed.dailyLogs : [],
      speechRate: typeof parsed.speechRate === 'number' ? parsed.speechRate : 0.95,
      loadedDeckSources: Array.isArray(parsed.loadedDeckSources) ? parsed.loadedDeckSources : [],
      sourceExams: Array.isArray(parsed.sourceExams) ? parsed.sourceExams : [],
    };

    if (organized.changed) {
      saveAppState(hydrated);
    }
    return hydrated;
  } catch {
    return createStarterAppState();
  }
}

export function saveAppState(state: AppState): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') return { ok: true };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Không thể lưu vào localStorage (bộ nhớ trình duyệt có thể đã đầy). Hãy xuất file JSON dự phòng.',
    };
  }
}
