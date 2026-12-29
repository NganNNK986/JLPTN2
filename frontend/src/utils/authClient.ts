import { apiUrl } from './api';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  status: 'active' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
}

const LOCAL_SESSION_KEY = 'jlpt_n2_local_sid';
let memoryLocalSessionCode: string | null = null;

type UnauthorizedListener = (reason: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function notifyUnauthorized(
  reason = 'Phiên đăng nhập đã hết hạn hoặc bạn chưa đăng nhập. Vui lòng đăng nhập lại.'
): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener(reason);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getOrCreateLocalSessionCode(): string {
  if (typeof window !== 'undefined') {
    try {
      const existing = window.sessionStorage.getItem(LOCAL_SESSION_KEY);
      if (existing) {
        return existing;
      }
      const bytes = new Uint8Array(4);
      window.crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
      const generated = `LOCAL-${hex}`;
      window.sessionStorage.setItem(LOCAL_SESSION_KEY, generated);
      return generated;
    } catch {
      // Fallback to in-memory code
    }
  }
  if (!memoryLocalSessionCode) {
    memoryLocalSessionCode = `LOCAL-${Math.random().toString(16).slice(2, 10).toUpperCase()}`;
  }
  return memoryLocalSessionCode;
}

export async function fetchCurrentSession(): Promise<{
  user: AuthUser | null;
  sessionCode: string | null;
  offline: boolean;
  unauthorized: boolean;
}> {
  try {
    const response = await fetch(apiUrl('/api/auth/me'), {
      method: 'GET',
      credentials: 'include',
    });
    if (response.status === 401) {
      return { user: null, sessionCode: null, offline: false, unauthorized: true };
    }
    if (!response.ok) {
      return { user: null, sessionCode: null, offline: true, unauthorized: false };
    }
    const payload = (await response.json()) as {
      user?: AuthUser;
      sessionCode?: string | null;
    };
    if (!payload.user) {
      return { user: null, sessionCode: null, offline: false, unauthorized: true };
    }
    return {
      user: payload.user,
      sessionCode:
        typeof payload.sessionCode === 'string' && payload.sessionCode
          ? payload.sessionCode
          : payload.user.id.slice(0, 8).toUpperCase(),
      offline: false,
      unauthorized: false,
    };
  } catch {
    return { user: null, sessionCode: null, offline: true, unauthorized: false };
  }
}

export async function loginWithCredentials(
  email: string,
  password: string
): Promise<{ user: AuthUser; sessionCode: string }> {
  const response = await fetch(apiUrl('/api/auth/login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    user?: AuthUser;
    sessionCode?: string;
    error?: string;
  };

  if (!response.ok || !payload.user) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : `Đăng nhập thất bại (${response.status}). Vui lòng thử lại.`
    );
  }

  return {
    user: payload.user,
    sessionCode:
      typeof payload.sessionCode === 'string' && payload.sessionCode
        ? payload.sessionCode
        : payload.user.id.slice(0, 8).toUpperCase(),
  };
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // Ignore network error during logout
  }
}
