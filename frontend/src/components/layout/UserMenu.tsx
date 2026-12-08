import React, { useEffect, useId, useRef, useState } from 'react';
import { History, LogOut, MoreHorizontal, User as UserIcon } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

interface UserMenuProps {
  onNavigate: (route: string) => void;
  /** rail: opens upward (lg) or to the right (icon rail). topbar: opens downward, right-aligned. */
  placement: 'rail' | 'topbar';
}

const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

const itemClass =
  'w-full flex items-center gap-3 h-10 px-3 rounded-control text-day-sm text-day-ink hover:bg-day-raised transition-colors';

const initialsOf = (name?: string) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || '?';

export const UserMenu: React.FC<UserMenuProps> = ({ onNavigate, placement }) => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    panelRef.current?.querySelector<HTMLElement>('button, a')?.focus();

    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    // Close when focus leaves the menu (e.g. tabbing past the last item).
    const onFocusIn = (e: FocusEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open]);

  // Mobile: while the menu is open, the page under it is inert (like behind a modal), so none of
  // its buttons is a reachable target under the panel. Desktop (the rail) is unchanged.
  useEffect(() => {
    if (!open || placement !== 'topbar' || !window.matchMedia('(max-width: 767px)').matches) return;
    const main = document.getElementById('main-content');
    if (!main) return;
    main.inert = true;
    return () => {
      main.inert = false;
    };
  }, [open, placement]);

  const go = (route: string) => {
    setOpen(false);
    onNavigate(route);
  };

  const isDark = theme === 'dark';

  const panelPosition =
    placement === 'topbar'
      ? 'top-full right-0 mt-2'
      : 'bottom-0 left-full ml-3 lg:left-0 lg:right-0 lg:w-auto lg:ml-0 lg:bottom-full lg:mb-2';

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Account menu for ${user?.name ?? 'you'}`}
        className={
          placement === 'topbar'
            ? 'inline-flex items-center justify-center w-10 h-10 rounded-full bg-day-raised border border-day-line text-day-xs font-semibold text-day-ink hover:border-day-muted transition-colors'
            : 'w-full flex items-center justify-center lg:justify-between gap-2 h-11 px-2 lg:px-3 rounded-control text-day-ink hover:bg-day-raised transition-colors'
        }
      >
        {placement === 'topbar' ? (
          initialsOf(user?.name)
        ) : (
          <>
            <span className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-full bg-day-raised border border-day-line text-day-xs font-semibold">
              {initialsOf(user?.name)}
            </span>
            <span className="hidden lg:block truncate text-day-sm font-medium">{user?.name}</span>
            <MoreHorizontal {...ICON} className="hidden lg:block shrink-0 text-day-muted" />
          </>
        )}
      </button>

      {open && placement === 'topbar' && (
        // Mobile: a transparent full-screen layer under the panel, so nothing beneath the open
        // menu is a reachable target; tapping it (or the avatar under it) closes the menu.
        // Inside rootRef, so the outside-pointerdown handler leaves it to this onClick.
        <div aria-hidden="true" className="md:hidden fixed inset-0 z-40" onClick={() => setOpen(false)} />
      )}

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className={`absolute z-50 w-60 p-1.5 bg-day-surface border border-day-line rounded-container ${panelPosition}`}
        >
          {user?.email && (
            <p className="px-3 pt-2 pb-2.5 text-day-xs text-day-muted truncate">{user.email}</p>
          )}
          <a href="#profile" onClick={() => go('profile')} className={itemClass}>
            <UserIcon {...ICON} className="text-day-muted" />
            Profile
          </a>
          {/* History lives in the tab bar's place on mobile */}
          <a href="#history" onClick={() => go('history')} className={`${itemClass} md:hidden`}>
            <History {...ICON} className="text-day-muted" />
            History
          </a>
          <button
            type="button"
            role="switch"
            aria-checked={isDark}
            onClick={toggleTheme}
            className={`${itemClass} justify-between`}
          >
            <span>Dark mode</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex w-9 h-5 rounded-full border transition-colors ${
                isDark ? 'bg-day-ink border-day-ink' : 'bg-day-raised border-day-line'
              }`}
            >
              <span
                className={`absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full transition-transform ${
                  isDark ? 'translate-x-[18px] bg-day-surface' : 'translate-x-[2px] bg-day-muted'
                }`}
              />
            </span>
          </button>
          <div className="h-1.5" aria-hidden="true" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              logout();
            }}
            className={`${itemClass} text-day-danger`}
          >
            <LogOut {...ICON} />
            Log out
          </button>
        </div>
      )}
    </div>
  );
};
