import { useState } from 'react';
import {
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  User,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { AppView } from '../types/jlpt';
import { type AppRole, type AuthUser, ROLE_LABELS } from '../utils/authClient';

export type HeaderView = AppView | 'admin';

interface HeaderProps {
  activeView: HeaderView;
  effectiveRole: AppRole;
  authUser?: AuthUser | null;
  byokConfigured?: boolean;
  isOffline?: boolean;
  pendingRequestsCount?: number;
  onNavigate: (view: HeaderView) => void;
  onStartQuickStudy: () => void;
  onOpenLogin?: () => void;
  onOpenRegister?: () => void;
  onOpenByok?: () => void;
  onOpenChangePassword?: () => void;
  onLogout?: () => void;
}

const STUDY_NAV_ITEMS: { id: HeaderView; label: string }[] = [
  { id: 'dashboard', label: 'Tổng quan' },
  { id: 'flashcard', label: 'Flashcard' },
  { id: 'quiz', label: 'Luyện thi' },
  { id: 'generator', label: 'Tạo bài AI' },
  { id: 'library', label: 'Kho từ' },
];

export function Header({
  activeView,
  effectiveRole,
  authUser = null,
  byokConfigured = false,
  isOffline = false,
  pendingRequestsCount = 0,
  onNavigate,
  onStartQuickStudy,
  onOpenLogin,
  onOpenRegister,
  onOpenByok,
  onOpenChangePassword,
  onLogout,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isGuest = effectiveRole === 'guest' || !authUser;
  const navItems: { id: HeaderView; label: string; badge?: number }[] = isGuest
    ? [{ id: 'dashboard', label: 'Trang chủ' }]
    : effectiveRole === 'admin'
      ? [
          ...STUDY_NAV_ITEMS,
          { id: 'admin', label: 'Quản trị', badge: pendingRequestsCount },
        ]
      : STUDY_NAV_ITEMS;

  const handleNav = (view: HeaderView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="no-print sticky top-0 z-30 bg-washi border-b-2 border-hairline">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Brand logo + wordmark */}
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="inline-flex items-center gap-2.5 text-ink hover:text-indigo-jp transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-jp"
        >
          <img
            src="/assets/n2-dojo-logo.png"
            alt="Logo N2 道場"
            className="w-9 h-9 rounded-[10px] object-contain bg-white p-0.5 border-2 border-hairline shrink-0"
          />
          <span className="font-jp text-lg font-bold tracking-tight">N2 道場</span>
        </button>

        {/* Zone 2: Role-aware navigation links */}
        <nav aria-label="Điều hướng chính" className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-jp ${
                  isActive ? 'text-indigo-jp' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.id === 'admin' && <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-hanko text-white leading-none">
                    {item.badge}
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-jp"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Auth / BYOK / Role controls */}
        <div className="flex items-center gap-2 shrink-0">
          {!isGuest && authUser ? (
            <>
              <div className="hidden sm:flex items-center gap-1.5">
                {onOpenByok && (
                  <button
                    type="button"
                    onClick={onOpenByok}
                    title={
                      byokConfigured
                        ? 'Khóa Gemini BYOK đã cấu hình'
                        : 'Chưa cấu hình khóa Gemini BYOK — bấm để thêm'
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-lg transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-indigo-jp" />
                    <span>BYOK</span>
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full ${byokConfigured ? 'bg-pine' : 'bg-ochre'}`}
                    />
                  </button>
                )}

                {onOpenChangePassword && (
                  <button
                    type="button"
                    onClick={onOpenChangePassword}
                    title="Đổi mật khẩu"
                    aria-label="Đổi mật khẩu"
                    className="p-2 text-ink-muted hover:text-indigo-jp hover:bg-surface-hover rounded-lg transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                )}

                <span
                  title={`${authUser.email} (${ROLE_LABELS[authUser.role]} · ${authUser.plan.toUpperCase()})`}
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-ink-muted bg-subtle border border-hairline rounded-lg max-w-[230px]"
                >
                  <User className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{authUser.displayName || authUser.email}</span>
                  <span className="text-[10px] font-mono uppercase px-1 py-0.5 rounded bg-paper border border-hairline text-indigo-jp">
                    {authUser.role}
                  </span>
                  <span
                    className={`text-[10px] font-mono uppercase px-1 py-0.5 rounded border ${
                      authUser.plan === 'pro'
                        ? 'bg-pine/15 border-pine/30 text-pine'
                        : 'bg-paper border-hairline text-ink-muted'
                    }`}
                  >
                    {authUser.plan}
                  </span>
                </span>

                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Đăng xuất"
                    aria-label="Đăng xuất"
                    className="p-2 text-ink-muted hover:text-hanko hover:bg-surface-hover rounded-lg transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onStartQuickStudy}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-jp"
              >
                Ôn tập ngay
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              {isOffline && (
                <span
                  title="Máy chủ chưa phản hồi"
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] text-ink-muted bg-subtle border border-hairline rounded-md"
                >
                  <WifiOff className="w-3 h-3" />
                  <span>Offline</span>
                </span>
              )}
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold uppercase tracking-[0.04em] text-indigo-jp bg-paper hover:bg-subtle border-2 border-hairline hover:border-indigo-jp rounded-[12px] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Đăng nhập</span>
                </button>
              )}
              {onOpenRegister && (
                <button
                  type="button"
                  onClick={onOpenRegister}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold uppercase tracking-[0.04em] text-white bg-indigo-jp hover:bg-indigo-jp-hover border-2 border-indigo-jp rounded-[12px] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Đăng ký tài khoản</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 text-ink hover:bg-surface-hover rounded-lg transition-colors cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation dropdown */}
      {mobileMenuOpen && (
        <nav
          aria-label="Điều hướng di động"
          className="md:hidden bg-paper border-b border-hairline px-4 py-2"
        >
          <div className="flex flex-col divide-y divide-hairline">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-3 text-left text-sm font-medium transition-colors cursor-pointer flex items-center justify-between ${
                    isActive ? 'text-indigo-jp' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono rounded-full bg-hanko text-white">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
            <div className="pt-3 pb-1 flex flex-wrap items-center gap-2">
              {!isGuest && authUser ? (
                <>
                  {onOpenByok && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenByok();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-washi border border-hairline rounded-lg cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-indigo-jp" />
                      <span>Cài đặt BYOK ({byokConfigured ? 'Đã có' : 'Chưa có'})</span>
                    </button>
                  )}
                  {onOpenChangePassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenChangePassword();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-washi border border-hairline rounded-lg cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-indigo-jp" />
                      <span>Đổi mật khẩu</span>
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onLogout();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-hanko bg-hanko/10 border border-hanko/30 rounded-lg cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Đăng xuất</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  {onOpenLogin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenLogin();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-washi border border-hairline rounded-lg cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5 text-indigo-jp" />
                      <span>Đăng nhập</span>
                    </button>
                  )}
                  {onOpenRegister && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenRegister();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-jp rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Đăng ký tài khoản</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
