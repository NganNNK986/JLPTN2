import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AppView } from '../types/jlpt';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onStartQuickStudy: () => void;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'dashboard', label: 'Tổng quan' },
  { id: 'flashcard', label: 'Flashcard' },
  { id: 'quiz', label: 'Luyện thi' },
  { id: 'generator', label: 'Tạo bài AI' },
  { id: 'library', label: 'Kho từ' },
];

export function Header({ activeView, onNavigate, onStartQuickStudy }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (view: AppView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 bg-washi/95 backdrop-blur-sm border-b border-hairline">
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

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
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
          </div>
        </nav>
      )}
    </header>
  );
}
