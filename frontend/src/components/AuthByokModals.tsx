import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MailCheck,
  ShieldCheck,
  Trash2,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import {
  type AuthUser,
  changeOwnPassword,
  loginWithCredentials,
  requestRegistrationOtp,
  verifyRegistrationOtp,
} from '../utils/authClient';
import { type ByokStatus, deleteByokKey, saveByokKey } from '../utils/geminiClient';

interface LoginModalProps {
  open: boolean;
  reason?: string | null;
  isOffline?: boolean;
  requireAdminApproval?: boolean;
  onClose: () => void;
  onSwitchToRegister?: () => void;
  onLoginSuccess: (result: { user: AuthUser; sessionCode: string }) => void;
}

export function LoginModal({
  open,
  reason,
  isOffline = false,
  requireAdminApproval = false,
  onClose,
  onSwitchToRegister,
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
          : 'Không thể kết nối máy chủ đăng nhập. Vui lòng thử lại sau.'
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
              <span>Máy chủ hiện chưa phản hồi. Vui lòng kiểm tra kết nối backend.</span>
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
              placeholder="member@jlptn2.local"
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

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}</span>
            </button>

            {onSwitchToRegister && (
              <button
                type="button"
                onClick={onSwitchToRegister}
                className="w-full rounded-lg border border-hairline bg-washi hover:bg-surface-hover px-4 py-2 text-xs font-medium text-indigo-jp transition-colors cursor-pointer"
              >
                {requireAdminApproval
                  ? 'Chưa có tài khoản? Đăng ký chờ duyệt'
                  : 'Chưa có tài khoản? Đăng ký miễn phí'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

interface RegisterModalProps {
  open: boolean;
  requireAdminApproval?: boolean;
  otpResendCooldownSeconds?: number;
  onClose: () => void;
  onSwitchToLogin: () => void;
  onInstantRegisterSuccess?: (result: { user: AuthUser; sessionCode: string }) => void;
}

export function RegisterModal({
  open,
  requireAdminApproval = false,
  otpResendCooldownSeconds = 60,
  onClose,
  onSwitchToLogin,
  onInstantRegisterSuccess,
}: RegisterModalProps) {
  const [step, setStep] = useState<'form' | 'otp' | 'pending'>('form');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep('form');
      setOtp('');
      setPassword('');
      setConfirmPassword('');
      setResendCooldown(0);
      setError(null);
      setInfoMessage(null);
    }
  }, [open]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  if (!open) {
    return null;
  }

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireAdminApproval) {
      if (password.length < 8) {
        setError('Mật khẩu phải có tối thiểu 8 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Xác nhận mật khẩu không khớp.');
        return;
      }
    }

    setIsSubmitting(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await requestRegistrationOtp({
        email,
        fullName,
        phone,
        password: requireAdminApproval ? undefined : password,
      });
      setEmail(res.email);
      setInfoMessage(res.message);
      setResendCooldown(res.cooldownSeconds || otpResendCooldownSeconds);
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi mã OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await verifyRegistrationOtp({ email, otp });
      if (res.mode === 'instant') {
        setPassword('');
        setConfirmPassword('');
        onInstantRegisterSuccess?.({ user: res.user, sessionCode: res.sessionCode });
        return;
      }
      setInfoMessage(res.message);
      setStep('pending');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực OTP thất bại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    setIsSubmitting(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await requestRegistrationOtp({
        email,
        fullName,
        phone,
        password: requireAdminApproval ? undefined : password,
      });
      setResendCooldown(res.cooldownSeconds || otpResendCooldownSeconds);
      setInfoMessage(`Đã gửi lại mã OTP tới ${res.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi lại mã OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-modal-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-paper border border-hairline shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-indigo-jp" />
            <h2 id="register-modal-title" className="text-base font-semibold text-ink">
              Đăng ký tài khoản N2 道場
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đăng ký"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-hanko/10 border border-hanko/30 px-3 py-2.5 text-xs text-hanko"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMessage && step !== 'pending' && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg bg-pine/10 border border-pine/30 px-3 py-2.5 text-xs text-pine"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {step === 'form' && (
            <form onSubmit={handleRequestOtp} className="space-y-3.5">
              <p className="text-xs text-ink-muted leading-relaxed">
                {requireAdminApproval
                  ? 'Bước 1/2: Nhập thông tin cá nhân để nhận mã OTP xác thực email. Sau khi xác thực, yêu cầu sẽ được chuyển tới quản trị viên duyệt.'
                  : 'Bước 1/2: Nhập thông tin & mật khẩu cá nhân để nhận mã OTP 6 chữ số. Xác thực xong sẽ kích hoạt tài khoản Free ngay lập tức.'}
              </p>

              <div className="space-y-1">
                <label htmlFor="reg-email" className="block text-xs font-medium text-ink">
                  Email *
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="hocvien@example.com"
                  className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="reg-fullname" className="block text-xs font-medium text-ink">
                  Họ và tên *
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                />
              </div>

              {!requireAdminApproval && (
                <>
                  <div className="space-y-1">
                    <label htmlFor="reg-password" className="block text-xs font-medium text-ink">
                      Mật khẩu (tối thiểu 8 ký tự) *
                    </label>
                    <input
                      id="reg-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="reg-confirm-password"
                      className="block text-xs font-medium text-ink"
                    >
                      Xác nhận mật khẩu *
                    </label>
                    <input
                      id="reg-confirm-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label htmlFor="reg-phone" className="block text-xs font-medium text-ink">
                  Số điện thoại (tùy chọn)
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0901234567"
                  className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-2 focus:outline-indigo-jp"
                />
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSubmitting ? 'Đang gửi mã OTP...' : 'Gửi mã OTP xác thực'}</span>
                </button>
                <button
                  type="button"
                  onClick={onSwitchToLogin}
                  className="w-full rounded-lg border border-hairline bg-washi hover:bg-surface-hover px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  Đã có tài khoản? Quay lại đăng nhập
                </button>
              </div>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="rounded-lg bg-subtle border border-hairline px-3.5 py-2.5 text-xs text-ink-muted">
                Bước 2/2: Nhập mã OTP gồm 6 chữ số đã gửi tới{' '}
                <strong className="text-ink">{email}</strong>.
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-otp" className="block text-xs font-medium text-ink">
                  Mã OTP (6 chữ số)
                </label>
                <input
                  id="reg-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full rounded-lg border border-hairline bg-washi px-3 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-ink focus:outline-2 focus:outline-indigo-jp"
                />
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={isSubmitting || otp.length !== 6}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isSubmitting
                      ? 'Đang xác thực...'
                      : requireAdminApproval
                        ? 'Xác thực OTP & gửi yêu cầu'
                        : 'Xác thực OTP & kích hoạt ngay'}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setStep('form')}
                    className="text-ink-muted hover:text-ink cursor-pointer"
                  >
                    ← Đổi thông tin
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || resendCooldown > 0}
                    onClick={() => void handleResendOtp()}
                    className="text-indigo-jp hover:underline disabled:opacity-50 cursor-pointer tabular-nums"
                  >
                    {resendCooldown > 0 ? `Gửi lại sau ${resendCooldown}s` : 'Gửi lại mã OTP'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {step === 'pending' && (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-full bg-pine/15 text-pine mx-auto flex items-center justify-center">
                <MailCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-ink">
                  Yêu cầu đăng ký đang chờ Admin duyệt
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Email <strong className="text-ink">{email}</strong> đã được xác thực thành công
                  (trạng thái <code className="font-mono">pending_admin</code>). Khi quản trị viên
                  phê duyệt, mật khẩu đăng nhập sẽ được gửi tự động tới email của bạn.
                </p>
              </div>
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="w-full rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
              >
                Đến màn hình đăng nhập
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface ChangePasswordModalProps {
  open: boolean;
  mustChangePassword?: boolean;
  onClose: () => void;
  onPasswordChanged: () => void;
}

export function ChangePasswordModal({
  open,
  mustChangePassword = false,
  onClose,
  onPasswordChanged,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccessMsg(null);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError('Mật khẩu mới phải có tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(res.message);
      onPasswordChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-xl bg-paper border border-hairline shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-indigo-jp" />
            <h2 id="change-password-title" className="text-base font-semibold text-ink">
              Đổi mật khẩu tài khoản
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đổi mật khẩu"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {mustChangePassword && (
            <div className="flex items-start gap-2 rounded-lg bg-ochre/10 border border-ochre/30 px-3 py-2.5 text-xs text-ochre">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Bạn đang dùng mật khẩu tạm thời do hệ thống cấp. Khuyến nghị đổi sang mật khẩu cá
                nhân mới ngay bây giờ.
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

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg bg-pine/10 border border-pine/30 px-3 py-2.5 text-xs text-pine"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="cp-current" className="block text-xs font-medium text-ink">
              Mật khẩu hiện tại
            </label>
            <input
              id="cp-current"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink focus:outline-2 focus:outline-indigo-jp"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-new" className="block text-xs font-medium text-ink">
              Mật khẩu mới (tối thiểu 8 ký tự)
            </label>
            <input
              id="cp-new"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink focus:outline-2 focus:outline-indigo-jp"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cp-confirm" className="block text-xs font-medium text-ink">
              Nhập lại mật khẩu mới
            </label>
            <input
              id="cp-confirm"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-washi px-3 py-2 text-sm text-ink focus:outline-2 focus:outline-indigo-jp"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-jp hover:bg-indigo-jp-hover disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isSubmitting ? 'Đang cập nhật...' : 'Lưu mật khẩu mới'}</span>
          </button>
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
                Vui lòng đăng nhập tài khoản để cấu hình khóa Gemini API cá nhân (BYOK) và đồng bộ
                tiến độ học tập.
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
                    Khóa được mã hóa AES-256-GCM trên máy chủ và chỉ giải mã tạm thời trong RAM khi
                    bạn tạo đề. Máy chủ không bao giờ gửi lại khóa gốc về trình duyệt.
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
