import { apiUrl } from './api';
import type { StudyItem } from '../types/jlpt';
import { createInitialSrs } from './srs';

export type UserRole = 'member' | 'moderator' | 'admin';
export type AppRole = 'guest' | UserRole;
export type UserPlan = 'free' | 'pro';

export interface AuthConfig {
  requireAdminApproval: boolean;
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  phone?: string | null;
  role: UserRole;
  status: 'active' | 'disabled';
  plan: UserPlan;
  planExpiresAt: string | null;
  mustChangePassword?: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AccountRequestItem {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  status: 'pending_admin' | 'approved' | 'rejected';
  otpVerifiedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdUserId: string | null;
  createdAt: string;
}

export interface ContentBatchSummary {
  id: string;
  title: string;
  defaultSkill: 'kanji' | 'vocab' | 'grammar';
  status: 'draft' | 'approved' | 'rejected';
  itemCount: number;
  skippedInvalid: number;
  submittedBy: string;
  submittedByEmail: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  publishedAt: string | null;
}

export interface ContentBatchPreviewItem {
  skill: 'kanji' | 'vocab' | 'grammar';
  topic: string;
  term: string;
  reading: string;
  hanViet: string;
  meaning: string;
  exampleJp?: string;
  exampleVi?: string;
  distinctionTip?: string;
}

export interface ContentBatchDetail extends ContentBatchSummary {
  items: ContentBatchPreviewItem[];
}

export function getEffectiveRole(user: AuthUser | null): AppRole {
  return user ? user.role : 'guest';
}

export const ROLE_LABELS: Record<AppRole, string> = {
  guest: 'Khách',
  member: 'Học viên',
  moderator: 'Biên tập viên',
  admin: 'Quản trị viên',
};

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
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
      const generated = `GUEST-${hex}`;
      window.sessionStorage.setItem(LOCAL_SESSION_KEY, generated);
      return generated;
    } catch {
      // Fallback to in-memory code
    }
  }
  if (!memoryLocalSessionCode) {
    memoryLocalSessionCode = `GUEST-${Math.random().toString(16).slice(2, 10).toUpperCase()}`;
  }
  return memoryLocalSessionCode;
}

async function parseJsonSafe(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

function normalizeUserPayload(raw: AuthUser): AuthUser {
  return {
    ...raw,
    plan: raw.plan === 'pro' ? 'pro' : 'free',
    planExpiresAt: typeof raw.planExpiresAt === 'string' ? raw.planExpiresAt : null,
  };
}

function handleApiError(response: Response, payload: Record<string, unknown>, fallback: string): never {
  const message = typeof payload.error === 'string' ? payload.error : fallback;
  if (response.status === 401) {
    notifyUnauthorized(message);
  }
  throw new Error(message);
}

export async function fetchAuthConfig(): Promise<AuthConfig> {
  try {
    const response = await fetch(apiUrl('/api/auth/config'), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      return {
        requireAdminApproval: false,
        otpTtlSeconds: 600,
        otpResendCooldownSeconds: 60,
      };
    }
    const payload = await parseJsonSafe(response);
    return {
      requireAdminApproval: Boolean(payload.requireAdminApproval),
      otpTtlSeconds: Number(payload.otpTtlSeconds ?? 600),
      otpResendCooldownSeconds: Number(payload.otpResendCooldownSeconds ?? 60),
    };
  } catch {
    return {
      requireAdminApproval: false,
      otpTtlSeconds: 600,
      otpResendCooldownSeconds: 60,
    };
  }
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
    const user = normalizeUserPayload(payload.user);
    return {
      user,
      sessionCode:
        typeof payload.sessionCode === 'string' && payload.sessionCode
          ? payload.sessionCode
          : user.id.slice(0, 8).toUpperCase(),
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

  const user = normalizeUserPayload(payload.user);
  return {
    user,
    sessionCode:
      typeof payload.sessionCode === 'string' && payload.sessionCode
        ? payload.sessionCode
        : user.id.slice(0, 8).toUpperCase(),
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

export async function requestRegistrationOtp(input: {
  email: string;
  fullName: string;
  phone?: string;
  password?: string;
}): Promise<{
  email: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  deliveryChannel: string;
  message: string;
}> {
  const response = await fetch(apiUrl('/api/auth/register/request-otp'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: input.email.trim(),
      fullName: input.fullName.trim(),
      phone: input.phone?.trim() || undefined,
      password: input.password || undefined,
    }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : `Không thể gửi mã OTP (${response.status}).`
    );
  }
  return {
    email: String(payload.email ?? input.email.trim()),
    expiresInSeconds: Number(payload.expiresInSeconds ?? 600),
    cooldownSeconds: Number(payload.cooldownSeconds ?? 60),
    deliveryChannel: String(payload.deliveryChannel ?? 'outbox'),
    message: String(payload.message ?? 'Mã OTP đã được gửi tới email của bạn.'),
  };
}

export type VerifyRegistrationOtpResult =
  | {
      mode: 'instant';
      user: AuthUser;
      sessionCode: string;
      message: string;
    }
  | {
      mode: 'pending_admin';
      request: AccountRequestItem;
      message: string;
    };

export async function verifyRegistrationOtp(input: {
  email: string;
  otp: string;
}): Promise<VerifyRegistrationOtpResult> {
  const response = await fetch(apiUrl('/api/auth/register/verify-otp'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: input.email.trim(),
      otp: input.otp.trim(),
    }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : `Xác thực OTP thất bại (${response.status}).`
    );
  }

  if (payload.mode === 'instant' && payload.user) {
    const user = normalizeUserPayload(payload.user as AuthUser);
    return {
      mode: 'instant',
      user,
      sessionCode:
        typeof payload.sessionCode === 'string' && payload.sessionCode
          ? payload.sessionCode
          : user.id.slice(0, 8).toUpperCase(),
      message: String(
        payload.message ?? 'Xác thực email thành công! Tài khoản đã được kích hoạt và đăng nhập.'
      ),
    };
  }

  return {
    mode: 'pending_admin',
    request: payload.request as AccountRequestItem,
    message: String(
      payload.message ??
        'Xác thực email thành công! Yêu cầu đăng ký của bạn đang chờ quản trị viên duyệt.'
    ),
  };
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ message: string }> {
  const response = await fetch(apiUrl('/api/auth/change-password'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, `Không thể đổi mật khẩu (${response.status}).`);
  }
  return { message: String(payload.message ?? 'Đổi mật khẩu thành công.') };
}

export async function fetchAdminUsers(): Promise<AuthUser[]> {
  const response = await fetch(apiUrl('/api/admin/users'), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể tải danh sách người dùng.');
  }
  return Array.isArray(payload.users)
    ? (payload.users as AuthUser[]).map(normalizeUserPayload)
    : [];
}

export async function createAdminUser(input: {
  email: string;
  password: string;
  displayName: string;
  phone?: string;
  role: UserRole;
  plan?: UserPlan;
}): Promise<AuthUser> {
  const response = await fetch(apiUrl('/api/admin/users'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể tạo tài khoản mới.');
  }
  return normalizeUserPayload(payload.user as AuthUser);
}

export async function updateAdminUserRole(userId: string, role: UserRole): Promise<AuthUser> {
  const response = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/role`), {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể cập nhật vai trò.');
  }
  return normalizeUserPayload(payload.user as AuthUser);
}

export async function updateAdminUserPlan(
  userId: string,
  plan: UserPlan,
  planExpiresAt?: string | null
): Promise<AuthUser> {
  const response = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/plan`), {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan, planExpiresAt: plan === 'pro' ? planExpiresAt || null : null }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể cập nhật gói tài khoản.');
  }
  return normalizeUserPayload(payload.user as AuthUser);
}

export async function updateAdminUserStatus(
  userId: string,
  status: 'active' | 'disabled'
): Promise<AuthUser> {
  const response = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/status`), {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể cập nhật trạng thái tài khoản.');
  }
  return normalizeUserPayload(payload.user as AuthUser);
}

export async function resetAdminUserPassword(userId: string, password: string): Promise<void> {
  const response = await fetch(
    apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`),
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }
  );
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể đặt lại mật khẩu.');
  }
}

export async function fetchAccountRequests(
  status: 'all' | 'pending_admin' | 'approved' | 'rejected' = 'all'
): Promise<AccountRequestItem[]> {
  const qs = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
  const response = await fetch(apiUrl(`/api/admin/account-requests${qs}`), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể tải danh sách yêu cầu đăng ký.');
  }
  return Array.isArray(payload.requests) ? (payload.requests as AccountRequestItem[]) : [];
}

export async function approveAccountRequest(
  requestId: string,
  input?: { role?: 'member' | 'moderator'; note?: string }
): Promise<{
  request: AccountRequestItem;
  user: AuthUser;
  delivery: { channel: string; messageId: string };
}> {
  const response = await fetch(
    apiUrl(`/api/admin/account-requests/${encodeURIComponent(requestId)}/approve`),
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input ?? {}),
    }
  );
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể duyệt yêu cầu đăng ký.');
  }
  return {
    request: payload.request as AccountRequestItem,
    user: normalizeUserPayload(payload.user as AuthUser),
    delivery: (payload.delivery as { channel: string; messageId: string }) ?? {
      channel: 'outbox',
      messageId: '',
    },
  };
}

export async function rejectAccountRequest(
  requestId: string,
  note?: string
): Promise<{ request: AccountRequestItem }> {
  const response = await fetch(
    apiUrl(`/api/admin/account-requests/${encodeURIComponent(requestId)}/reject`),
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }
  );
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể từ chối yêu cầu đăng ký.');
  }
  return { request: payload.request as AccountRequestItem };
}

export async function fetchSharedContent(): Promise<StudyItem[]> {
  try {
    const response = await fetch(apiUrl('/api/content'), {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      return [];
    }
    const payload = await parseJsonSafe(response);
    if (!Array.isArray(payload.items)) {
      return [];
    }
    return (payload.items as Array<Omit<StudyItem, 'srs'>>).map((item) => ({
      ...item,
      srs: createInitialSrs(),
    }));
  } catch {
    return [];
  }
}

export async function submitContentBatch(
  payloadBody: Record<string, unknown> | unknown[]
): Promise<{
  batch: ContentBatchSummary;
  importedCount: number;
  skippedInvalid: number;
  message: string;
}> {
  const response = await fetch(apiUrl('/api/content/batches'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadBody),
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể gửi bản nháp JSON lên máy chủ.');
  }
  return {
    batch: payload.batch as ContentBatchSummary,
    importedCount: Number(payload.importedCount ?? 0),
    skippedInvalid: Number(payload.skippedInvalid ?? 0),
    message: String(payload.message ?? 'Đã lưu bản nháp JSON chờ Admin duyệt.'),
  };
}

export async function fetchContentBatches(
  status: 'all' | 'draft' | 'approved' | 'rejected' = 'all'
): Promise<ContentBatchSummary[]> {
  const qs = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;
  const response = await fetch(apiUrl(`/api/content/batches${qs}`), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể tải danh sách bản nháp nhập liệu.');
  }
  return Array.isArray(payload.batches) ? (payload.batches as ContentBatchSummary[]) : [];
}

export async function fetchContentBatchDetail(batchId: string): Promise<ContentBatchDetail> {
  const response = await fetch(apiUrl(`/api/content/batches/${encodeURIComponent(batchId)}`), {
    method: 'GET',
    credentials: 'include',
  });
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể tải chi tiết bản nháp.');
  }
  return payload.batch as ContentBatchDetail;
}

export async function approveContentBatch(
  batchId: string,
  note?: string
): Promise<{ batch: ContentBatchSummary; publishedCount: number }> {
  const response = await fetch(
    apiUrl(`/api/content/batches/${encodeURIComponent(batchId)}/approve`),
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }
  );
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể phê duyệt bản nháp.');
  }
  return {
    batch: payload.batch as ContentBatchSummary,
    publishedCount: Number(payload.publishedCount ?? 0),
  };
}

export async function rejectContentBatch(
  batchId: string,
  note?: string
): Promise<{ batch: ContentBatchSummary }> {
  const response = await fetch(
    apiUrl(`/api/content/batches/${encodeURIComponent(batchId)}/reject`),
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }
  );
  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    handleApiError(response, payload, 'Không thể từ chối bản nháp.');
  }
  return { batch: payload.batch as ContentBatchSummary };
}
