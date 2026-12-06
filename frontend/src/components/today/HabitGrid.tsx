import React, { useMemo, useRef, useState } from 'react';
import { DailyMetric } from '../../types';
import { addDaysISO, formatShortDate, fromLocalISODate, toLocalISODate } from '../../utils/date';

const WEEKS = 12;

interface HabitGridProps {
  /** daily_metrics from GET /analytics?days=84; null while loading. */
  metrics: DailyMetric[] | null;
  /** Live count for today, so the last cell follows ticks on the Today list. */
  todayDone: number;
  currentStreak: number;
  longestStreak: number;
  error?: string | null;
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

const fillFor = (count: number) =>
  count >= 2 ? 'bg-day-sun' : count === 1 ? 'bg-day-sun-soft' : 'bg-day-raised border border-day-line';

export const HabitGrid: React.FC<HabitGridProps> = ({
  metrics,
  todayDone,
  currentStreak,
  longestStreak,
  error,
}) => {
  const today = toLocalISODate(new Date());

  // Columns are Mon–Sun weeks; the last column is this week, cut off at today.
  const cells = useMemo(() => {
    const byDate = new Map((metrics ?? []).map((m) => [m.date, m.completed]));
    const weekday = (fromLocalISODate(today).getDay() + 6) % 7; // Mon = 0
    const start = addDaysISO(today, -weekday - (WEEKS - 1) * 7);
    const out: { iso: string; count: number; col: number }[] = [];
    for (let i = 0; i < WEEKS * 7; i++) {
      const iso = addDaysISO(start, i);
      if (iso > today) break;
      const count = iso === today ? todayDone : byDate.get(iso) ?? 0;
      out.push({ iso, count, col: Math.floor(i / 7) });
    }
    return out;
  }, [metrics, todayDone, today]);

  // One tab stop; arrow keys move between days (up/down = day, left/right = week).
  const [active, setActive] = useState<number | null>(null);
  const activeIndex = active ?? cells.length - 1;
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  // One tooltip at a time: the latest hover or keyboard focus wins.
  const [tip, setTip] = useState<number | null>(null);

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.min(cells.length - 1, Math.max(0, index + step));
    setActive(next);
    refs.current[next]?.focus();
  };

  return (
    <section aria-labelledby="habit-grid-heading">
      <h2 id="habit-grid-heading" className="font-display text-day-md font-semibold text-day-ink mb-4">
        Last 12 weeks
      </h2>

      {error && <p className="mb-3 text-day-sm text-day-danger">{error}</p>}

      <div
        role="group"
        aria-label="Tasks done per day"
        aria-busy={metrics === null || undefined}
        className={`grid grid-rows-7 grid-flow-col gap-[3px] w-max transition-opacity ${
          metrics === null ? 'opacity-50' : ''
        }`}
      >
        {cells.map((cell, i) => {
          const label = `${formatShortDate(cell.iso)}: ${cell.count} ${cell.count === 1 ? 'task' : 'tasks'} done`;
          // Keep tooltips inside the card near the edges.
          const align =
            cell.col <= 2 ? 'left-0' : cell.col >= WEEKS - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2';
          return (
            <span
              key={cell.iso}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="img"
              aria-label={label}
              tabIndex={i === activeIndex ? 0 : -1}
              onFocus={(e) => {
                setActive(i);
                // Only keyboard focus shows a tooltip; a click focuses too, but hover already covers it.
                if (e.currentTarget.matches(':focus-visible')) setTip(i);
              }}
              onBlur={() => setTip((t) => (t === i ? null : t))}
              onMouseEnter={() => setTip(i)}
              onMouseLeave={() => setTip((t) => (t === i ? null : t))}
              onKeyDown={(e) => handleKeyDown(e, i)}
              className={`relative w-3 h-3 rounded-[3px] focus-visible:outline-offset-1 ${fillFor(cell.count)}`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute bottom-full mb-2 z-20 whitespace-nowrap rounded-control bg-day-ink text-day-surface text-day-sm font-medium px-2.5 py-1.5 transition-opacity ${tip === i ? 'opacity-100' : 'opacity-0'} ${align}`}
              >
                {label}
              </span>
            </span>
          );
        })}
      </div>

      <div className="mt-4 space-y-1 text-day-sm text-day-muted">
        <p>
          Current streak: <span className="text-day-ink font-medium tabular-nums">{days(currentStreak)}</span>
        </p>
        <p>
          Best: <span className="text-day-ink font-medium tabular-nums">{days(longestStreak)}</span>
        </p>
      </div>
    </section>
  );
};
