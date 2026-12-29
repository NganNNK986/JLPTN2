import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { type AuthUser, loginWithCredentials } from '../utils/authClient';
import { type ByokStatus, deleteByokKey, saveByokKey } from '../utils/geminiClient';

interface LoginModalProps {
  open: boolean;
  reason?: string | null;
  isOffline?: boolean;
  onClose: () => void;
  onLoginSuccess: (result: { user: AuthUser; sessionCode: string }) => void;
}

export function LoginModal({
  open,
  reason,
  isOffline = false,
  onClose,
  onLoginSuccess,
}: LoginModalProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setPassword('');
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const result = await loginWithCredentials(trimmedEmail, password);
      setPassword('');
      onLoginSuccess(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể kết nối máy chủ đăng nhập. Bạn có thể tiếp tục học ngoại tuyến.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-paper border border-hairline shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-indigo-jp" />
            <h2 id="login-modal-title" className="text-base font-semibold text-ink">
              Đăng nhập N2 道場
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đăng nhập"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {reason && (
            <div className="flex items-start gap-2 rounded-lg bg-ochre/10 border border-ochre/30 px-3 py-2.5 text-xs text-ochre">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{reason}</span>
            </div>
          )}

          {isOffline && (
            <div className="flex items-start gap-2 rounded-lg bg-subtle border border-hairline px-3 py-2.5 text-xs text-ink-muted">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Máy chủ hiện chưa phản hồi. Dữ liệu học tập vẫn được lưu cục bộ trên trình duyệt.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-hanko/10 border border-hanko/30 px-3 py-2.5 text-xs text-hanko"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-xs font-medium text-ink">
              Email tài khoản
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@jlptn2.local"
              className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-xs font-medium text-ink">
              Mật khẩu
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 pr-10 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-ink-muted leading-relaxed">
            Tài khoản do quản trị viên cấp — hệ thống không mở đăng ký tự do.
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg border border-hairline bg-washi hover:bg-surface-hover px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
            >
              Tiếp tục ngoại tuyến (chỉ lưu cục bộ)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ByokSettingsModalProps {
  open: boolean;
  user: AuthUser | null;
  status: ByokStatus | null;
  loading?: boolean;
  onClose: () => void;
  onRequireLogin: () => void;
  onStatusChange: (next: ByokStatus) => void;
}

export function ByokSettingsModal({
  open,
  user,
  status,
  loading = false,
  onClose,
  onRequireLogin,
  onStatusChange,
}: ByokSettingsModalProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setApiKeyInput('');
      setShowKey(false);
      setError(null);
      setSuccessMsg(null);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (trimmed.length < 16) {
      setError('Khóa Gemini API cần tối thiểu 16 ký tự và không chứa khoảng trắng.');
      return;
    }

    setIsSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const next = await saveByokKey(trimmed);
      // Immediately clear plaintext key from React state
      setApiKeyInput('');
      setShowKey(false);
      onStatusChange(next);
      setSuccessMsg(`Đã mã hóa và lưu khóa Gemini BYOK (${next.maskedKey ?? '••••'}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu khóa Gemini BYOK.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteByokKey();
      onStatusChange({ configured: false, maskedKey: null, updatedAt: null });
      setSuccessMsg('Đã xóa khóa Gemini BYOK khỏi tài khoản của bạn.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa khóa Gemini BYOK.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-paper border border-hairline shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-jp" />
            <h2 id="byok-modal-title" className="text-base font-semibold text-ink">
              Cài đặt khóa Gemini BYOK
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt BYOK"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!user ? (
            <div className="space-y-4">
              <p className="text-sm text-ink-muted">
                Vui lòng đăng nhập tài khoản để cấu hình khóa Gemini API cá nhân (BYOK) và đồng bộ tiến độ học tập.
              </p>
              <button
                type="button"
                onClick={onRequireLogin}
                className="w-full rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
              >
                Mở hộp thoại đăng nhập
              </button>
            </div>
          ) : (
            <>
              {/* Current status summary */}
              <div className="rounded-lg bg-washi border border-hairline p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink-muted">Tài khoản</span>
                  <span className="font-medium text-ink truncate">
                    {user.email} ({user.role})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink-muted">Trạng thái BYOK</span>
                  {loading ? (
                    <span className="inline-flex items-center gap-1 text-ink-muted">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Đang kiểm tra...
                    </span>
                  ) : status?.configured ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-pine">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Đã cấu hình · <code className="font-mono">{status.maskedKey ?? '••••'}</code>
                    </span>
                  ) : (
                    <span className="font-medium text-ochre">Chưa cấu hình</span>
                  )}
                </div>
                {status?.configured && status.updatedAt && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span>Cập nhật lần cuối</span>
                    <span className="tabular-nums">
                      {new Date(status.updatedAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg bg-hanko/10 border border-hanko/30 px-3 py-2.5 text-xs text-hanko"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg bg-pine/10 border border-pine/30 px-3 py-2.5 text-xs text-pine"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleSave} className="space-y-3">
                <div className="space-y-1.5">
                  <label htmlFor="byok-api-key" className="block text-xs font-medium text-ink">
                    {status?.configured ? 'Thay khóa Gemini API mới' : 'Nhập khóa Gemini API cá nhân'}
                  </label>
                  <div className="relative">
                    <input
                      id="byok-api-key"
                      type={showKey ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder="AIzaSy..."
                      className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 pr-10 text-sm font-mono text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      aria-label={showKey ? 'Ẩn khóa API' : 'Hiện khóa API'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Khóa được mã hóa AES-256-GCM trên máy chủ và chỉ giải mã tạm thời trong RAM khi bạn tạo đề. Máy chủ không bao giờ gửi lại khóa gốc về trình duyệt.
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isSaving || !apiKeyInput.trim()}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-50 px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer"
                  >
                    {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{status?.configured ? 'Cập nhật khóa' : 'Lưu khóa BYOK'}</span>
                  </button>

                  {status?.configured && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={isDeleting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-hanko/40 bg-hanko/10 hover:bg-hanko/20 disabled:opacity-50 px-3 py-2 text-xs font-medium text-hanko transition-colors cursor-pointer"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Xóa</span>
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
