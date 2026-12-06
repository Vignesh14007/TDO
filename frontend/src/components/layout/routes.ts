import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  History,
  Sun,
  Target,
  type LucideIcon,
} from 'lucide-react';

export type Route = 'today' | 'tasks' | 'calendar' | 'goals' | 'history' | 'insights' | 'profile';

const ROUTES: readonly Route[] = ['today', 'tasks', 'calendar', 'goals', 'history', 'insights', 'profile'];
const DEFAULT_ROUTE: Route = 'today';

export interface NavItem {
  id: Route;
  label: string;
  icon: LucideIcon;
}

/** Rail order (desktop / tablet). */
export const NAV_ITEMS: NavItem[] = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'history', label: 'History', icon: History },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
];

/** Pages with multi-column layouts get the wide content column (1440px); the rest stay at 1120px. */
export const WIDE_ROUTES: ReadonlySet<Route> = new Set<Route>(['today', 'calendar', 'insights']);

/** Mobile tab bar: History moves into the user menu. */
export const TAB_ITEMS: NavItem[] = NAV_ITEMS.filter((item) => item.id !== 'history');

const isRoute = (value: string): value is Route => (ROUTES as readonly string[]).includes(value);

const readHash = (): Route | null => {
  const value = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  return isRoute(value) ? value : null;
};

/**
 * Keeps the active page in sync with location.hash (#today, #tasks, ...).
 * Unknown or missing hashes are replaced with #today without adding a history entry.
 */
export const useHashRoute = (): [Route, (route: string) => void] => {
  const [route, setRoute] = useState<Route>(() => readHash() ?? DEFAULT_ROUTE);

  useEffect(() => {
    const sync = () => {
      const next = readHash();
      if (next) {
        setRoute(next);
      } else {
        const { pathname, search } = window.location;
        window.history.replaceState(null, '', `${pathname}${search}#${DEFAULT_ROUTE}`);
        setRoute(DEFAULT_ROUTE);
      }
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const navigate = useCallback((next: string) => {
    const target = isRoute(next) ? next : DEFAULT_ROUTE;
    if (window.location.hash === `#${target}`) return;
    window.location.hash = target; // fires hashchange -> sync
  }, []);

  return [route, navigate];
};
