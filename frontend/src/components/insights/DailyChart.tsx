import React, { useRef, useState } from 'react';
import { DailyMetric } from '../../types';
import { formatShortDate, fromLocalISODate, toLocalISODate } from '../../utils/date';

interface DailyChartProps {
  metrics: DailyMetric[];
  days: number;
}

const PLOT_H = 200; // px

/** Round up to a "nice", even number so the half gridline is a whole number too. */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  const mag = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 4, 6, 8, 10]) {
    const candidate = m * mag;
    if (candidate >= value && candidate % 2 === 0) return candidate;
  }
  return 10 * mag;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Which x labels to draw, and how: all for 7/14, every 3rd for 30, Mondays for 90. */
const xLabel = (iso: string, index: number, count: number, days: number): string | null => {
  const d = fromLocalISODate(iso);
  if (days <= 7) return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
  if (days <= 14) return String(d.getDate());
  if (days <= 30) return (count - 1 - index) % 3 === 0 ? String(d.getDate()) : null; // keeps today labelled
  return d.getDay() === 1 ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : null;
};

const tipText = (m: DailyMetric) => `${formatShortDate(m.date)}: ${m.completed} done, ${m.pending} to do`;

export const DailyChart: React.FC<DailyChartProps> = ({ metrics, days }) => {
  const today = toLocalISODate(new Date());
  const max = niceMax(Math.max(0, ...metrics.map((m) => m.completed + m.pending)));
  const pct = (n: number) => `${(n / max) * 100}%`;

  // Roving focus + one tooltip at a time (latest hover or keyboard focus wins).
  const [active, setActive] = useState<number | null>(null);
  const [tip, setTip] = useState<number | null>(null);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const activeIndex = active ?? metrics.length - 1;

  const move = (e: React.KeyboardEvent, index: number) => {
    const next =
      e.key === 'ArrowLeft' ? index - 1 : e.key === 'ArrowRight' ? index + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? metrics.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const clamped = Math.max(0, Math.min(metrics.length - 1, next));
    setActive(clamped);
    refs.current[clamped]?.focus();
  };

  // Narrow columns get a minimum width; the plot scrolls sideways on small screens instead of crushing them.
  const colMin = days >= 90 ? 'min-w-[6px]' : days >= 30 ? 'min-w-[8px]' : 'min-w-[14px]';
  const gap = days >= 90 ? 'gap-px' : days >= 30 ? 'gap-0.5' : 'gap-1 sm:gap-2';

  return (
    <div>
      <div className="flex">
        {/* Y axis labels */}
        <div aria-hidden="true" className="relative w-8 shrink-0 text-day-xs text-day-muted tabular-nums" style={{ height: PLOT_H }}>
          {[max, max / 2, 0].map((v, i) => (
            <span key={i} className="absolute right-2 -translate-y-1/2 leading-none" style={{ top: `${(i * 50)}%` }}>
              {v}
            </span>
          ))}
        </div>

        <div className="relative flex-1 min-w-0 overflow-x-auto overflow-y-visible pt-10 -mt-10">
          {/* pt/-mt leave room above the plot for tooltips inside the scroll box */}
          <div className="relative min-w-full w-max">
            {/* Gridlines: max, half, 0 */}
            <div aria-hidden="true" className="absolute inset-x-0 top-0" style={{ height: PLOT_H }}>
              {[0, 50, 100].map((top) => (
                <div key={top} className="absolute inset-x-0 border-t border-day-line" style={{ top: `${top}%` }} />
              ))}
            </div>

            {/* Columns */}
            <div role="group" aria-label="Done and to do per day" className={`relative flex items-end ${gap}`} style={{ height: PLOT_H }}>
              {metrics.map((m, i) => {
                const both = m.completed > 0 && m.pending > 0;
                const align = i < 2 ? 'left-0' : i > metrics.length - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2';
                return (
                  <div
                    key={m.date}
                    ref={(el) => {
                      refs.current[i] = el;
                    }}
                    role="img"
                    aria-label={tipText(m)}
                    tabIndex={i === activeIndex ? 0 : -1}
                    onFocus={(e) => {
                      setActive(i);
                      if (e.currentTarget.matches(':focus-visible')) setTip(i);
                    }}
                    onBlur={() => setTip((t) => (t === i ? null : t))}
                    onMouseEnter={() => setTip(i)}
                    onMouseLeave={() => setTip((t) => (t === i ? null : t))}
                    onKeyDown={(e) => move(e, i)}
                    className={`relative flex-1 ${colMin} h-full flex flex-col justify-end rounded-t-[4px] hover:bg-day-raised/70 focus-visible:outline-offset-0`}
                  >
                    {m.pending > 0 && (
                      <div
                        className="w-full border border-day-muted rounded-t-[4px] bg-transparent"
                        style={{ height: pct(m.pending), marginBottom: both ? 2 : 0 }}
                      />
                    )}
                    {m.completed > 0 && (
                      <div
                        className={`w-full bg-day-sun ${m.pending > 0 ? '' : 'rounded-t-[4px]'}`}
                        style={{ height: pct(m.completed) }}
                      />
                    )}

                    <span
                      aria-hidden="true"
                      // Sits just above the column's own top, wherever that is.
                      className={`pointer-events-none absolute z-20 whitespace-nowrap rounded-control bg-day-ink text-day-surface text-day-sm font-medium px-2.5 py-1.5 transition-opacity ${
                        tip === i ? 'opacity-100' : 'opacity-0'
                      } ${align}`}
                      style={{ bottom: `calc(${pct(m.completed + m.pending)} + 4px)` }}
                    >
                      {tipText(m)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* X axis: today's dot, then labels */}
            <div aria-hidden="true" className={`flex ${gap} pt-1.5 h-9`}>
              {metrics.map((m, i) => {
                const isToday = m.date === today;
                const label = xLabel(m.date, i, metrics.length, days);
                return (
                  <div key={m.date} className={`relative flex-1 ${colMin}`}>
                    {isToday && <span className="absolute left-1/2 -translate-x-1/2 top-0 w-1.5 h-1.5 rounded-full bg-day-sun" />}
                    {label && (
                      <span
                        className={`absolute top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap text-day-xs tabular-nums ${
                          isToday ? 'text-day-ink font-medium' : 'text-day-muted'
                        }`}
                      >
                        {label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Legend */}
      <ul className="mt-3 flex items-center gap-5 text-day-sm text-day-muted">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="w-3 h-3 rounded-[3px] bg-day-sun" />
          Done
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="w-3 h-3 rounded-[3px] border border-day-muted" />
          To do
        </li>
      </ul>

      {/* Same data for screen readers. The wrapper is sr-only, not the table: tables ignore the 1px height. */}
      <div className="sr-only">
        <table>
          <caption>Tasks done and to do per day</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Done</th>
              <th scope="col">To do</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.date}>
                <th scope="row">{formatShortDate(m.date)}</th>
                <td>{m.completed}</td>
                <td>{m.pending}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
