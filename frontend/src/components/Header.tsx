import { useState } from 'react';
import { KeyRound, LogIn, LogOut, Menu, User, WifiOff, X } from 'lucide-react';
import { AppView } from '../types/jlpt';
import { type AuthUser } from '../utils/authClient';

interface HeaderProps {
  activeView: AppView;
  authUser?: AuthUser | null;
  byokConfigured?: boolean;
  isOffline?: boolean;
  onNavigate: (view: AppView) => void;
  onStartQuickStudy: () => void;
  onOpenLogin?: () => void;
  onOpenByok?: () => void;
  onLogout?: () => void;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'dashboard', label: 'Tổng quan' },
  { id: 'flashcard', label: 'Flashcard' },
  { id: 'quiz', label: 'Luyện thi' },
  { id: 'generator', label: 'Tạo bài AI' },
  { id: 'library', label: 'Kho từ' },
];

export function Header({
  activeView,
  authUser = null,
  byokConfigured = false,
  isOffline = false,
  onNavigate,
  onStartQuickStudy,
  onOpenLogin,
  onOpenByok,
  onLogout,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (view: AppView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="no-print sticky top-0 z-30 bg-washi/95 backdrop-blur-sm border-b border-hairline">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="font-jp text-lg font-bold tracking-tight text-ink hover:text-indigo-jp transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-jp"
        >
          N2 道場
        </button>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav aria-label="Điều hướng chính" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-jp ${
                  isActive
                    ? 'text-indigo-jp'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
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

        {/* Zone 3: Account / BYOK + Primary action */}
        <div className="flex items-center gap-2 shrink-0">
          {authUser ? (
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

              <span
                title={`${authUser.email} (${authUser.role})`}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-ink-muted bg-subtle border border-hairline rounded-lg max-w-[160px]"
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{authUser.displayName || authUser.email}</span>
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
          ) : (
            <div className="hidden sm:flex items-center gap-1.5">
              {isOffline && (
                <span
                  title="Đang hoạt động ngoại tuyến (lưu cục bộ)"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-ink-muted bg-subtle border border-hairline rounded-md"
                >
                  <WifiOff className="w-3 h-3" />
                  <span>Offline</span>
                </span>
              )}
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink bg-paper hover:bg-surface-hover border border-hairline rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-indigo-jp" />
                  <span>Đăng nhập</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onStartQuickStudy}
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-jp"
          >
            Ôn tập ngay
          </button>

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
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                    isActive ? 'text-indigo-jp' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <div className="pt-3 pb-1 flex flex-wrap items-center gap-2">
              {authUser ? (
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
                onOpenLogin && (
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
                )
              )}
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
