import React, { useRef, useState } from 'react';
import { PRIORITY_BAR } from '../tasks/TaskRow';

export interface BreakdownItem {
  key: string;
  label: string;
  done: number;
  total: number;
  /** Shows TaskRow's priority mark before the label. */
  priority?: string;
}

/** The same bar TaskRow draws, at label size: high full height, medium/low half. */
export const PriorityMark: React.FC<{ priority: string }> = ({ priority }) => (
  <span aria-hidden="true" className="relative inline-block w-[3px] h-4 shrink-0">
    <span className={`absolute left-0 w-[3px] rounded-full ${PRIORITY_BAR[priority] ?? PRIORITY_BAR.low}`} />
  </span>
);

const tipText = (item: BreakdownItem) => `${item.label}: ${item.done} done, ${item.total - item.done} not done`;

/**
 * Horizontal bars on a shared scale: full length = the largest total in the group.
 * Done fills in sun; "Not done" (to do and cancelled) is an outlined segment, readable without colour.
 * One tab stop per list; up/down arrows move between rows; one tooltip at a time (latest hover or focus wins).
 */
export const BreakdownList: React.FC<{ items: BreakdownItem[]; scale: number; caption: string }> = ({
  items,
  scale,
  caption,
}) => {
  const [active, setActive] = useState(0);
  const [tip, setTip] = useState<number | null>(null);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const activeIndex = Math.min(active, items.length - 1);

  const move = (e: React.KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(items.length - 1, index + step));
    setActive(next);
    refs.current[next]?.focus();
  };

  return (
    <div>
      <ul className="space-y-4">
        {items.map((item, i) => {
          const donePct = scale > 0 ? (item.done / scale) * 100 : 0;
          const notDonePct = scale > 0 ? ((item.total - item.done) / scale) * 100 : 0;
          return (
            <li key={item.key}>
              <div className="flex items-baseline justify-between gap-3 text-day-sm">
                <span className="flex items-center gap-2 min-w-0 text-day-ink">
                  {item.priority && <PriorityMark priority={item.priority} />}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="shrink-0 text-day-muted tabular-nums">
                  {item.done} of {item.total} done
                </span>
              </div>
              <div
                ref={(el) => {
                  refs.current[i] = el;
                }}
                role="img"
                aria-label={tipText(item)}
                tabIndex={i === activeIndex ? 0 : -1}
                onFocus={(e) => {
                  setActive(i);
                  if (e.currentTarget.matches(':focus-visible')) setTip(i);
                }}
                onBlur={() => setTip((t) => (t === i ? null : t))}
                onMouseEnter={() => setTip(i)}
                onMouseLeave={() => setTip((t) => (t === i ? null : t))}
                onKeyDown={(e) => move(e, i)}
                className="relative mt-1.5 py-1 -my-1 rounded-full focus-visible:outline-offset-1"
              >
                <div className="h-2 rounded-full bg-day-line/60 flex overflow-hidden">
                  {item.done > 0 && <div className="h-full bg-day-sun" style={{ width: `${donePct}%` }} />}
                  {item.total - item.done > 0 && (
                    <div
                      className="h-full border border-day-muted rounded-r-full"
                      style={{ width: `${notDonePct}%`, marginLeft: item.done > 0 ? 2 : 0 }}
                    />
                  )}
                </div>
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-0 bottom-full mb-1 z-20 whitespace-nowrap rounded-control bg-day-ink text-day-surface text-day-sm font-medium px-2.5 py-1.5 transition-opacity ${
                    tip === i ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  {tipText(item)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <ul aria-hidden="true" className="mt-5 flex items-center gap-5 text-day-sm text-day-muted">
        <li className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-[3px] bg-day-sun" />
          Done
        </li>
        <li className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-[3px] border border-day-muted" />
          Not done
        </li>
      </ul>

      {/* Same data for screen readers. The wrapper is sr-only, not the table: tables ignore the 1px height. */}
      <div className="sr-only">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Done</th>
              <th scope="col">Not done</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.key}>
                <th scope="row">{item.label}</th>
                <td>{item.done}</td>
                <td>{item.total - item.done}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
