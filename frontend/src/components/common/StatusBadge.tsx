import React from 'react';

interface StatusBadgeProps {
  type: 'status' | 'priority';
  value: string;
}

// "in_progress" -> "In progress"
const toSentenceCase = (raw: string) => {
  const text = raw.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const base = 'inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-day-xs font-medium whitespace-nowrap';

const statusStyles: Record<string, string> = {
  // The one warm state: done.
  completed: 'bg-day-sun-soft text-day-ink border-transparent',
  pending: 'bg-transparent text-day-ink border-day-line',
  active: 'bg-transparent text-day-ink border-day-line',
  cancelled: 'bg-transparent text-day-muted border-transparent line-through',
  archived: 'bg-transparent text-day-muted border-day-line',
};

const priorityStyles: Record<string, string> = {
  high: 'bg-transparent text-day-danger border-day-danger/40',
  medium: 'bg-transparent text-day-ink border-day-line',
  low: 'bg-transparent text-day-muted border-day-line',
};

const fallback = 'bg-transparent text-day-muted border-day-line';

export const StatusBadge: React.FC<StatusBadgeProps> = ({ type, value }) => {
  const normalized = value.toLowerCase();
  const styles = (type === 'status' ? statusStyles : priorityStyles)[normalized] ?? fallback;
  const isDone = type === 'status' && normalized === 'completed';

  return (
    <span className={`${base} ${styles}`}>
      {isDone && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-day-sun" />}
      {toSentenceCase(value)}
    </span>
  );
};
