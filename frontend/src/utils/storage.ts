import { AppState, DailyReviewLog, SkillType, SrsRecord } from '../types/jlpt';
import { createStarterAppState } from '../data/starterDeck';
import { apiUrl } from './api';
import { organizeAllStudyPacks } from './packOrganizer';
import { createInitialSrs } from './srs';

export const STORAGE_KEY = 'jlpt_n2_dojo_state_v1';

export function getStorageKey(userId?: string): string {
  return userId ? `${STORAGE_KEY}:${userId}` : STORAGE_KEY;
}

export function sanitizeUntouchedProgress(state: AppState): { state: AppState; changed: boolean } {
  if (state.dailyLogs.length > 0) {
    return { state, changed: false };
  }

  let changed = false;
  const cleanedItems = state.items.map((item) => {
    const isStaleBackupItem =
      item.srs.status !== 'new' &&
      (item.srs.lastReviewedAt === '2026-12-10' ||
        item.id.startsWith('imp-json-1796882947978-'));
    if (isStaleBackupItem) {
      changed = true;
      return { ...item, srs: createInitialSrs() };
    }
    return item;
  });

  if (!changed) {
    return { state, changed: false };
  }
  return { state: { ...state, items: cleanedItems }, changed: true };
}

export function loadAppState(userId?: string): AppState {
  if (typeof window === 'undefined') {
    const starter = createStarterAppState();
    const org = organizeAllStudyPacks(starter.items, starter.packs, starter.readingPassages);
    return org.changed ? { ...starter, items: org.items, packs: org.packs } : starter;
  }

  const key = getStorageKey(userId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const initial = createStarterAppState();
      const org = organizeAllStudyPacks(initial.items, initial.packs, initial.readingPassages);
      const cleanInitial = org.changed ? { ...initial, items: org.items, packs: org.packs } : initial;
      saveAppState(cleanInitial, userId);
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

    const sanitized = sanitizeUntouchedProgress(hydrated);
    if (organized.changed || sanitized.changed) {
      saveAppState(sanitized.state, userId);
    }
    return sanitized.state;
  } catch {
    return createStarterAppState();
  }
}

export function saveAppState(state: AppState, userId?: string): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') return { ok: true };
  try {
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(state));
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

export interface RemoteProgressItem {
  itemId: string;
  skill: SkillType;
  srs: SrsRecord;
  updatedAt?: string;
}

export interface RemoteProgressPayload {
  items: RemoteProgressItem[];
  dailyLogs: DailyReviewLog[];
  examDate: string | null;
  speechRate: number | null;
  syncedAt?: string;
}

export async function fetchRemoteProgress(): Promise<RemoteProgressPayload | null> {
  if (typeof window === 'undefined') return null;
  try {
    const response = await fetch(apiUrl('/api/progress'), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as Partial<RemoteProgressPayload>;
    return {
      items: Array.isArray(data.items) ? data.items : [],
      dailyLogs: Array.isArray(data.dailyLogs) ? data.dailyLogs : [],
      examDate: typeof data.examDate === 'string' ? data.examDate : null,
      speechRate: typeof data.speechRate === 'number' ? data.speechRate : null,
      syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : undefined,
    };
  } catch {
    return null;
  }
}

export async function pushRemoteProgress(
  state: AppState
): Promise<{ ok: boolean; offline?: boolean; unauthorized?: boolean }> {
  if (typeof window === 'undefined') return { ok: false, offline: true };
  try {
    const reviewedItems = state.items
      .filter(
        (item) =>
          item.srs.status !== 'new' ||
          item.srs.repetitions > 0 ||
          item.srs.lapses > 0 ||
          Boolean(item.srs.lastReviewedAt)
      )
      .map((item) => ({
        itemId: item.id,
        skill: item.skill,
        srs: item.srs,
      }));

    const response = await fetch(apiUrl('/api/progress'), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: reviewedItems,
        dailyLogs: state.dailyLogs,
        examDate: state.examDate,
        speechRate: state.speechRate,
      }),
    });

    if (response.status === 401) {
      return { ok: false, unauthorized: true };
    }
    if (!response.ok) {
      return { ok: false, offline: response.status >= 500 };
    }
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}

export function mergeRemoteProgressIntoState(
  state: AppState,
  remote: RemoteProgressPayload
): AppState {
  const remoteItemMap = new Map<string, SrsRecord>();
  for (const entry of remote.items) {
    if (entry && entry.itemId && entry.srs) {
      remoteItemMap.set(entry.itemId, entry.srs);
    }
  }

  let itemsChanged = false;
  const mergedItems = state.items.map((item) => {
    const remoteSrs = remoteItemMap.get(item.id);
    if (!remoteSrs) {
      return item;
    }
    const localTs = item.srs.lastReviewedAt ? Date.parse(item.srs.lastReviewedAt) : 0;
    const remoteTs = remoteSrs.lastReviewedAt ? Date.parse(remoteSrs.lastReviewedAt) : 0;
    if (item.srs.status === 'new' || remoteTs > localTs) {
      itemsChanged = true;
      return { ...item, srs: remoteSrs };
    }
    return item;
  });

  const logsByDate = new Map<string, DailyReviewLog>();
  for (const log of state.dailyLogs) {
    logsByDate.set(log.date, { ...log });
  }
  let logsChanged = false;
  for (const rLog of remote.dailyLogs) {
    if (!rLog || !rLog.date) continue;
    const existing = logsByDate.get(rLog.date);
    if (!existing) {
      logsByDate.set(rLog.date, { ...rLog });
      logsChanged = true;
    } else {
      const next: DailyReviewLog = {
        date: rLog.date,
        reviewedCount: Math.max(existing.reviewedCount, rLog.reviewedCount),
        masteredCount: Math.max(existing.masteredCount, rLog.masteredCount),
        quizCorrect: Math.max(existing.quizCorrect, rLog.quizCorrect),
        quizTotal: Math.max(existing.quizTotal, rLog.quizTotal),
      };
      if (
        next.reviewedCount !== existing.reviewedCount ||
        next.masteredCount !== existing.masteredCount ||
        next.quizCorrect !== existing.quizCorrect ||
        next.quizTotal !== existing.quizTotal
      ) {
        logsByDate.set(rLog.date, next);
        logsChanged = true;
      }
    }
  }

  const nextExamDate = remote.examDate || state.examDate;
  const nextSpeechRate =
    typeof remote.speechRate === 'number' && remote.speechRate >= 0.5 && remote.speechRate <= 2.0
      ? remote.speechRate
      : state.speechRate;

  if (
    !itemsChanged &&
    !logsChanged &&
    nextExamDate === state.examDate &&
    nextSpeechRate === state.speechRate
  ) {
    return state;
  }

  return {
    ...state,
    items: itemsChanged ? mergedItems : state.items,
    dailyLogs: logsChanged
      ? Array.from(logsByDate.values()).sort((a, b) => a.date.localeCompare(b.date))
      : state.dailyLogs,
    examDate: nextExamDate,
    speechRate: nextSpeechRate,
  };
}
