import React, { useEffect, useRef } from 'react';
import { NAV_ITEMS, TAB_ITEMS, WIDE_ROUTES, type NavItem, type Route } from './routes';
import { UserMenu } from './UserMenu';

interface AppShellProps {
  activeRoute: Route;
  onNavigate: (route: string) => void;
  children: React.ReactNode;
}

const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

const Wordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`font-display text-day-xl font-semibold text-day-ink ${className}`}>TDO</span>
);

const SunDot: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full bg-day-sun ${className}`} />
);

/** Rail row: full label at ≥1024px, icon + tooltip at 768–1023px. */
const RailLink: React.FC<{ item: NavItem; active: boolean }> = ({ item, active }) => {
  const Icon = item.icon;
  return (
    <li>
      <a
        href={`#${item.id}`}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex items-center justify-center lg:justify-start gap-3 h-10 px-3 rounded-control text-day-sm font-medium transition-colors ${
          active ? 'bg-day-raised text-day-ink' : 'text-day-muted hover:text-day-ink'
        }`}
      >
        <Icon {...ICON} className="shrink-0" />
        <span className="sr-only lg:not-sr-only">{item.label}</span>
        {active && <SunDot className="absolute right-1.5 lg:static lg:ml-auto" />}
        {/* Tooltip for the icon-only rail; also shows on keyboard focus */}
        <span
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 whitespace-nowrap rounded-control bg-day-ink text-day-surface text-day-xs font-medium px-2.5 py-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          {item.label}
        </span>
      </a>
    </li>
  );
};

const TabLink: React.FC<{ item: NavItem; active: boolean }> = ({ item, active }) => {
  const Icon = item.icon;
  return (
    <li className="flex-1">
      <a
        href={`#${item.id}`}
        aria-current={active ? 'page' : undefined}
        className={`flex flex-col items-center justify-center gap-1 h-16 text-day-xs font-medium transition-colors ${
          active ? 'text-day-ink' : 'text-day-muted'
        }`}
      >
        {/* Fixed slot so icons don't shift when the dot appears */}
        <span className="h-1.5 flex items-center">{active && <SunDot />}</span>
        <Icon {...ICON} />
        <span>{item.label}</span>
      </a>
    </li>
  );
};

export const AppShell: React.FC<AppShellProps> = ({ activeRoute, onNavigate, children }) => {
  const mainRef = useRef<HTMLElement>(null);
  const prevRoute = useRef(activeRoute);

  // On a real page change: back to the top, and move focus to the new page for screen readers.
  // Comparing routes (not a first-render flag) also holds when StrictMode runs the effect twice.
  useEffect(() => {
    if (prevRoute.current === activeRoute) return;
    prevRoute.current = activeRoute;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [activeRoute]);

  const skipToContent = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Don't touch location.hash: it drives routing.
    e.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <div className="min-h-screen bg-day-ground text-day-ink">
      <a
        href="#main-content"
        onClick={skipToContent}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-control focus:bg-day-ink focus:text-day-surface focus:text-day-sm focus:font-medium"
      >
        Skip to content
      </a>

      {/* Rail: 72px icons at 768–1023px, 240px with labels at ≥1024px */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 z-40 w-[72px] lg:w-60 flex-col bg-day-ground border-r border-day-line px-3 lg:px-4 py-6">
        <div className="px-0 lg:px-3 mb-8 text-center lg:text-left">
          <a href="#today" className="inline-block rounded-control" aria-label="TDO, go to Today">
            <Wordmark />
          </a>
          <p className="hidden lg:block text-day-sm text-day-muted mt-0.5">Task, do, optimize</p>
        </div>

        <nav aria-label="Main">
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <RailLink key={item.id} item={item} active={activeRoute === item.id} />
            ))}
          </ul>
        </nav>

        <div className="mt-auto">
          <UserMenu placement="rail" onNavigate={onNavigate} />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-40 h-14 flex items-center justify-between px-4 bg-day-ground border-b border-day-line">
        <a href="#today" className="rounded-control" aria-label="TDO, go to Today">
          <Wordmark />
        </a>
        <UserMenu placement="topbar" onNavigate={onNavigate} />
      </header>

      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        className="md:pl-[72px] lg:pl-60 pb-[calc(64px+env(safe-area-inset-bottom)+24px)] md:pb-0 focus:outline-none"
      >
        {/* Centered in the space right of the rail; wide pages 1440px, list/form pages 1120px */}
        <div
          className={`w-full ${
            WIDE_ROUTES.has(activeRoute) ? 'max-w-[1440px]' : 'max-w-[1120px]'
          } mx-auto px-4 md:px-10 pt-6 md:pt-8 pb-10`}
        >
          {children}
        </div>
      </main>

      {/* Mobile tab bar */}
      <nav
        aria-label="Main"
        className="md:hidden fixed inset-x-0 bottom-0 z-40 bg-day-surface border-t border-day-line pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="flex">
          {TAB_ITEMS.map((item) => (
            <TabLink key={item.id} item={item} active={activeRoute === item.id} />
          ))}
        </ul>
      </nav>
    </div>
  );
};
