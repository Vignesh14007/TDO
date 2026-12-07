import React, { useEffect, useId, useRef, useState } from 'react';
import { plannerService, taskService } from '../../services/api';
import { PlannerToday, TriageDecision, TriageItem, TriageList } from '../../types';
import { Button } from '../common/Button';
import { PRIORITY_BAR } from '../tasks/TaskRow';
import { addDaysISO, formatShortDate } from '../../utils/date';
import { formatMinutes, formatMinutesShort } from '../../utils/duration';
import { getErrorMessage } from '../../utils/errors';

const DONE_KEY = 'tdo_triage_done'; // holds the date leftovers were sorted (or put off) on
const UNDO_MS = 8000;
const LEAVE_MS = 200;

/** Lets "Sort leftovers" on the Tasks page bring the section back today. */
export const showTriageAgain = () => localStorage.removeItem(DONE_KEY);

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Half the estimate, to 5 minutes, within 1 .. estimate − 1. */
const halfEstimate = (duration: number) =>
  Math.min(duration - 1, Math.max(1, Math.round(duration / 2 / 5) * 5));

const tasksWord = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

type Panel = { id: number; kind: 'date' | 'shrink' } | null;

interface LeftoversProps {
  /** Today in the user's timezone (YYYY-MM-DD). */
  today: string;
  /** Today's plan, for the "Do today" preview. */
  planner: PlannerToday | null;
  /** A decision was applied: here is today's plan after it. */
  onPlanner: (plan: PlannerToday) => void;
  /** A decision was undone: refresh today. */
  onChanged: () => void;
}

/**
 * Morning triage above today's tasks: for each leftover (a pending one-off task from an
 * earlier day) do it today, pick a date, shrink it or drop it. Never blocks the page.
 */
export const Leftovers: React.FC<LeftoversProps> = ({ today, planner, onPlanner, onChanged }) => {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [hidden, setHidden] = useState(() => localStorage.getItem(DONE_KEY) === today);
  const [list, setList] = useState<TriageList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sorted, setSorted] = useState(false);

  const [leaving, setLeaving] = useState<Set<number>>(new Set());
  const [busyId, setBusyId] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [dateValue, setDateValue] = useState('');
  const [shrinkValue, setShrinkValue] = useState('');
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [undo, setUndo] = useState<{ item: TriageItem; message: string } | null>(null);
  const [undoing, setUndoing] = useState(false);

  const tomorrow = addDaysISO(today, 1);

  const fetchList = async () => {
    try {
      const res = await plannerService.triage();
      setList(res.data);
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load leftovers.'));
    }
  };

  useEffect(() => {
    if (!hidden) fetchList();
  }, [hidden]);

  // Set once a decision went through: an empty list then means "sorted", not "none to sort".
  const handledAny = useRef(false);

  // The visible ones are all handled: load the next batch, or call it sorted (for today).
  useEffect(() => {
    if (!list || list.items.length > 0 || !handledAny.current) return;
    if (list.total_count > 0) {
      fetchList();
    } else {
      setSorted(true);
      localStorage.setItem(DONE_KEY, today);
    }
  }, [list]);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const removeRow = (id: number) => {
    setList((l) => (l ? { items: l.items.filter((i) => i.id !== id), total_count: l.total_count - 1 } : l));
    setLeaving((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  };

  const decide = async (item: TriageItem, decision: Omit<TriageDecision, 'task_id'>, message: string) => {
    if (busyId !== null) return;
    setBusyId(item.id);
    setRowError(null);
    try {
      const res = await plannerService.decide([{ task_id: item.id, ...decision }]);
      handledAny.current = true;
      onPlanner(res.data.planner);
      setUndo({ item, message });
      setPanel(null);
      setPreviewId(null);
      // The row's buttons go away: keep keyboard users in the section.
      headingRef.current?.focus();
      if (reducedMotion()) {
        removeRow(item.id);
      } else {
        setLeaving((s) => new Set(s).add(item.id));
        setTimeout(() => removeRow(item.id), LEAVE_MS);
      }
    } catch (err: unknown) {
      setRowError({ id: item.id, message: getErrorMessage(err, 'Failed to apply that.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleUndo = async () => {
    if (!undo || undoing) return;
    const { item } = undo;
    setUndoing(true);
    try {
      await taskService.update(item.id, {
        task_date: item.task_date,
        duration: item.duration ?? null,
        status: 'pending',
      });
      setUndo(null);
      setSorted(false);
      localStorage.removeItem(DONE_KEY);
      await fetchList();
      onChanged();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to undo.'));
    } finally {
      setUndoing(false);
    }
  };

  const handleLater = () => {
    localStorage.setItem(DONE_KEY, today);
    setHidden(true);
  };

  const openPanel = (item: TriageItem, kind: 'date' | 'shrink') => {
    setRowError(null);
    if (panel?.id === item.id && panel.kind === kind) {
      setPanel(null);
      return;
    }
    setPanel({ id: item.id, kind });
    if (kind === 'date') setDateValue(tomorrow);
    else setShrinkValue(String(halfEstimate(item.duration ?? 2)));
  };

  const submitDate = (item: TriageItem) => (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateValue || dateValue <= today) {
      setRowError({ id: item.id, message: 'Pick a day after today.' });
      return;
    }
    decide(item, { action: 'move', to_date: dateValue }, `“${item.title}” moved to ${formatShortDate(dateValue)}.`);
  };

  const submitShrink = (item: TriageItem) => (e: React.FormEvent) => {
    e.preventDefault();
    const max = (item.duration ?? 2) - 1;
    const n = Number(shrinkValue);
    if (!Number.isInteger(n) || n < 1 || n > max) {
      setRowError({ id: item.id, message: `Enter 1 to ${max} minutes.` });
      return;
    }
    decide(item, { action: 'shrink', duration: n }, `“${item.title}” shrunk to ${formatMinutes(n)} and moved to today.`);
  };

  /** What "Do today" would do to today's fit. */
  const preview = (item: TriageItem): { text: string; danger: boolean } | null => {
    if (!planner) return null;
    if (item.adjusted_minutes === null) return { text: 'No estimate, so not counted', danger: false };
    const over = planner.adjusted_minutes + item.adjusted_minutes - planner.minutes_left;
    return over > 0 ? { text: `Puts you ${formatMinutesShort(over)} over`, danger: true } : { text: 'Still fits', danger: false };
  };

  if (hidden) return null;
  if (!list) {
    return error ? <p className="mb-4 text-day-sm text-day-muted">{error}</p> : null;
  }

  const undoNote = undo && (
    <div role="status" className="flex flex-wrap items-center gap-2 text-day-sm text-day-ink">
      <span>{undo.message}</span>
      <Button variant="ghost" size="sm" onClick={handleUndo} isLoading={undoing}>
        Undo
      </Button>
    </div>
  );

  if (list.items.length === 0) {
    if (!sorted) return null; // nothing left over (or the next batch is loading)
    return (
      <div className="mb-6 space-y-2">
        <p ref={headingRef} tabIndex={-1} className="text-day-sm text-day-muted focus:outline-none">
          Leftovers sorted.
        </p>
        {undoNote}
      </div>
    );
  }

  const field =
    'h-8 px-2.5 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control tabular-nums focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface';

  return (
    <section
      aria-labelledby={headingId}
      className="mb-6 bg-day-surface border border-day-line rounded-container p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="text-day-md font-semibold text-day-ink focus:outline-none"
          >
            {tasksWord(list.total_count)} left over
          </h2>
          <p className="mt-1 text-day-sm text-day-muted">Decide what happens to each one.</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2"
          aria-label="Later: hide leftovers for today"
          onClick={handleLater}
        >
          Later
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-day-sm text-day-danger">
          {error}
        </p>
      )}
      {undoNote && <div className="mt-3">{undoNote}</div>}

      <ul className="mt-3 divide-y divide-day-line">
        {list.items.map((item) => {
          const isLeaving = leaving.has(item.id);
          const busy = busyId === item.id;
          const open = panel?.id === item.id ? panel.kind : null;
          const canShrink = (item.duration ?? 0) >= 2;
          const fit = preview(item);
          const previewTextId = `leftover-preview-${item.id}`;
          const errorId = `leftover-error-${item.id}`;
          return (
            <li
              key={item.id}
              className={`relative pl-4 py-3 motion-safe:transition-[opacity,transform] motion-safe:duration-200 ${
                isLeaving ? 'opacity-0 -translate-x-2' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-0 w-[3px] rounded-r-full ${PRIORITY_BAR[item.priority] ?? PRIORITY_BAR.low}`}
              />
              <p className="text-day-md text-day-ink break-words">
                {item.title}
                <span className="sr-only">, {item.priority} priority</span>
              </p>
              <p className="mt-0.5 text-day-sm text-day-muted">
                from {formatShortDate(item.task_date)}
                <span className="sr-only">, {item.days_overdue} {item.days_overdue === 1 ? 'day' : 'days'} ago</span>
                {item.adjusted_minutes !== null && (
                  <>
                    <span aria-hidden="true"> · </span>~{formatMinutes(item.adjusted_minutes)}
                  </>
                )}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || isLeaving}
                  aria-label={`Do today: ${item.title}`}
                  aria-describedby={fit ? previewTextId : undefined}
                  onClick={() => decide(item, { action: 'today' }, `“${item.title}” moved to today.`)}
                  onMouseEnter={() => setPreviewId(item.id)}
                  onMouseLeave={() => setPreviewId((p) => (p === item.id ? null : p))}
                  onFocus={() => setPreviewId(item.id)}
                  onBlur={() => setPreviewId((p) => (p === item.id ? null : p))}
                >
                  Do today
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Pick a date: ${item.title}`}
                  aria-expanded={open === 'date'}
                  disabled={busy || isLeaving}
                  onClick={() => openPanel(item, 'date')}
                >
                  Pick a date
                </Button>
                {canShrink && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Shrink: ${item.title}`}
                    aria-expanded={open === 'shrink'}
                    disabled={busy || isLeaving}
                    onClick={() => openPanel(item, 'shrink')}
                  >
                    Shrink
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Drop: ${item.title}`}
                  disabled={busy || isLeaving}
                  onClick={() => decide(item, { action: 'drop' }, `“${item.title}” dropped.`)}
                >
                  Drop
                </Button>
                {fit && (
                  <>
                    {/* Always there for screen readers; shown while "Do today" is hovered or focused */}
                    <span id={previewTextId} className="sr-only">
                      {fit.text}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`ml-2 text-day-sm ${fit.danger ? 'text-day-danger' : 'text-day-muted'} ${
                        previewId === item.id ? '' : 'invisible'
                      }`}
                    >
                      {fit.text}
                    </span>
                  </>
                )}
              </div>

              {open === 'date' && (
                <form onSubmit={submitDate(item)} className="mt-2 flex flex-wrap items-center gap-2" noValidate>
                  <label htmlFor={`leftover-date-${item.id}`} className="sr-only">
                    New date for {item.title}
                  </label>
                  <input
                    id={`leftover-date-${item.id}`}
                    type="date"
                    min={tomorrow}
                    value={dateValue}
                    onChange={(e) => setDateValue(e.target.value)}
                    autoFocus
                    aria-invalid={rowError?.id === item.id ? true : undefined}
                    aria-describedby={rowError?.id === item.id ? errorId : undefined}
                    className={field}
                  />
                  <Button type="submit" size="sm" isLoading={busy}>
                    Move
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(null)}>
                    Cancel
                  </Button>
                </form>
              )}

              {open === 'shrink' && (
                <form onSubmit={submitShrink(item)} className="mt-2 flex flex-wrap items-center gap-2" noValidate>
                  <label htmlFor={`leftover-shrink-${item.id}`} className="sr-only">
                    New estimate for {item.title}, in minutes
                  </label>
                  <input
                    id={`leftover-shrink-${item.id}`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={(item.duration ?? 2) - 1}
                    value={shrinkValue}
                    onChange={(e) => setShrinkValue(e.target.value)}
                    autoFocus
                    aria-invalid={rowError?.id === item.id ? true : undefined}
                    aria-describedby={rowError?.id === item.id ? errorId : undefined}
                    className={`${field} w-20`}
                  />
                  <span className="text-day-sm text-day-muted">min, moves to today</span>
                  <Button type="submit" size="sm" isLoading={busy}>
                    Shrink
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(null)}>
                    Cancel
                  </Button>
                </form>
              )}

              {rowError?.id === item.id && (
                <p id={errorId} role="alert" className="mt-2 text-day-sm text-day-danger">
                  {rowError.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {list.total_count > list.items.length && (
        <p className="mt-3 text-day-sm text-day-muted">
          Showing {list.items.length} of {list.total_count}.{' '}
          <a href="#tasks" className="font-medium text-day-ink underline underline-offset-2 hover:no-underline">
            Show the rest on the Tasks page
          </a>
        </p>
      )}
    </section>
  );
};
