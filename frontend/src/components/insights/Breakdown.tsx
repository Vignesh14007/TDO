import React from 'react';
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

/**
 * Horizontal bars on a shared scale: full length = the largest total in the group.
 * Done fills in sun; to do is an outlined segment (readable without colour), like the daily chart.
 */
export const BreakdownList: React.FC<{ items: BreakdownItem[]; scale: number }> = ({ items, scale }) => (
  <ul className="space-y-4">
    {items.map((item) => {
      const donePct = scale > 0 ? (item.done / scale) * 100 : 0;
      const todoPct = scale > 0 ? ((item.total - item.done) / scale) * 100 : 0;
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
          <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-day-line/60 flex overflow-hidden">
            {item.done > 0 && <div className="h-full bg-day-sun" style={{ width: `${donePct}%` }} />}
            {item.total - item.done > 0 && (
              <div
                className="h-full border border-day-muted rounded-r-full"
                style={{ width: `${todoPct}%`, marginLeft: item.done > 0 ? 2 : 0 }}
              />
            )}
          </div>
        </li>
      );
    })}
  </ul>
);
