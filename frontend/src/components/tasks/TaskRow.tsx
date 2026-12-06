import React from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { Task } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { formatShortDate } from '../../utils/date';

interface TaskRowProps {
  task: Task;
  onToggle: (task: Task) => void;
  onEdit?: (task: Task) => void;
  onDelete?: (task: Task) => void;
}

// Priority by length and tone: high = full height ink, medium = half ink, low = half muted.
// Muted is ≥ 5.9:1 on the surface in both themes. Red stays reserved for the Overdue heading.
export const PRIORITY_BAR: Record<string, string> = {
  high: 'top-0 bottom-0 bg-day-ink',
  medium: 'top-1/4 bottom-1/4 bg-day-ink',
  low: 'top-1/4 bottom-1/4 bg-day-muted',
};

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * One task in a ruled list. Render inside a <ul className="divide-y divide-day-line">.
 * Shared by Today, Tasks and Calendar.
 */
export const TaskRow: React.FC<TaskRowProps> = ({ task, onToggle, onEdit, onDelete }) => {
  const done = task.status === 'completed';
  const cancelled = task.status === 'cancelled';
  const showDue = Boolean(task.due_date && task.due_date !== task.task_date);
  const hasActions = Boolean(onEdit || onDelete);

  const meta: string[] = [];
  if (task.category) meta.push(capitalize(task.category));
  if (task.duration) meta.push(`${task.duration} min`);
  if (showDue && task.due_date) meta.push(`due ${formatShortDate(task.due_date)}`);

  return (
    <li className="group relative flex items-start gap-3 pl-5 pr-3 sm:pr-4 py-3 transition-colors hover:bg-day-raised/60">
      <span
        aria-hidden="true"
        className={`absolute left-0 w-[3px] rounded-r-full ${PRIORITY_BAR[task.priority] ?? PRIORITY_BAR.low}`}
      />

      {/* 44px hit area around a 22px circle */}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={task.title}
        onClick={() => onToggle(task)}
        className="shrink-0 -my-2.5 -ml-2.5 w-11 h-11 flex items-center justify-center rounded-full group/check"
      >
        <span
          className={`w-[22px] h-[22px] rounded-full border-2 flex items-center justify-center transition-colors duration-[180ms] ease-out ${
            done
              ? 'bg-day-sun border-day-sun'
              : 'border-day-muted group-hover/check:border-day-sun group-hover/check:bg-day-sun-soft'
          }`}
        >
          {done && (
            // Ink of the light palette: legible on the sun in both modes.
            <Check className="w-3.5 h-3.5 text-[rgb(var(--day-l-ink))]" strokeWidth={3} aria-hidden="true" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={`text-day-md line-clamp-2 break-words ${
            done ? 'text-day-muted line-through' : cancelled ? 'text-day-muted' : 'text-day-ink'
          }`}
        >
          {task.title}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-day-sm text-day-muted">
          <span className="sr-only">{capitalize(task.priority)} priority. </span>
          {meta.map((m, i) => (
            <React.Fragment key={m}>
              {i > 0 && <span aria-hidden="true">·</span>}
              <span>{m}</span>
            </React.Fragment>
          ))}
          {cancelled && <StatusBadge type="status" value="cancelled" />}
        </div>
      </div>

      {hasActions && (
        <div className="shrink-0 -my-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(task)}
              aria-label={`Edit ${task.title}`}
              className="w-9 h-9 inline-flex items-center justify-center rounded-control text-day-muted hover:text-day-ink hover:bg-day-raised transition-colors"
            >
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(task)}
              aria-label={`Delete ${task.title}`}
              className="w-9 h-9 inline-flex items-center justify-center rounded-control text-day-muted hover:text-day-danger hover:bg-day-raised transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  );
};
