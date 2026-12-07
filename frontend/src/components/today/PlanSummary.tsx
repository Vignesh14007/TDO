import React, { useEffect, useMemo, useState } from 'react';
import { plannerService } from '../../services/api';
import { PlannerToday } from '../../types';
import { Button } from '../common/Button';
import { PRIORITY_BAR } from '../tasks/TaskRow';
import { addDaysISO } from '../../utils/date';
import { formatFactor, formatMinutes, formatMinutesShort } from '../../utils/duration';
import { getErrorMessage } from '../../utils/errors';

const KEPT_KEY = 'tdo_planner_kept'; // holds the date "Keep my plan" was chosen on
const UNDO_MS = 8000;
const MIN_SAMPLES = 5;

const tasksWord = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

/** Numbers in the danger colour, inside an ink sentence. */
const Danger: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-day-danger tabular-nums">{children}</span>
);

interface PlanSummaryProps {
  plan: PlannerToday;
  /** Refresh today and the plan after tasks were moved. */
  onMoved: () => void;
  /** Scroll to the first task without an estimate and open it for editing. */
  onAddEstimates: () => void;
}

/**
 * Under the day arc: does today's plan fit, how the user's history shaped the estimate,
 * and (when it doesn't fit) which tasks to move to tomorrow.
 */
export const PlanSummary: React.FC<PlanSummaryProps> = ({ plan, onMoved, onAddEstimates }) => {
  const [kept, setKept] = useState(() => localStorage.getItem(KEPT_KEY) === plan.date);
  const [checked, setChecked] = useState<Set<number>>(() => new Set(plan.suggestions.map((s) => s.task_id)));
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<number[] | null>(null);
  const [undoing, setUndoing] = useState(false);

  // New suggestions start all checked.
  const suggestionIds = plan.suggestions.map((s) => s.task_id).join(',');
  useEffect(() => {
    setChecked(new Set(plan.suggestions.map((s) => s.task_id)));
  }, [suggestionIds]);

  useEffect(() => {
    setKept(localStorage.getItem(KEPT_KEY) === plan.date);
  }, [plan.date]);

  // The confirmation (and its Undo) stays for 8 seconds.
  useEffect(() => {
    if (!moved) return;
    const timer = setTimeout(() => setMoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [moved]);

  const selected = useMemo(() => plan.suggestions.filter((s) => checked.has(s.task_id)), [plan.suggestions, checked]);
  const freed = selected.reduce((sum, s) => sum + s.adjusted_minutes, 0);
  const stillOver = plan.adjusted_minutes - freed - plan.minutes_left;

  const { factor, samples } = plan.factors.overall;
  const showHistory = samples >= MIN_SAMPLES && factor.toFixed(2) !== '1.00';
  const showPanel = !plan.fits && plan.suggestions.length > 0 && !kept;

  const toggle = (id: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleMove = async () => {
    if (selected.length === 0 || moving) return;
    const ids = selected.map((s) => s.task_id);
    setMoving(true);
    setError(null);
    try {
      await plannerService.move(ids, addDaysISO(plan.date, 1));
      setMoved(ids);
      onMoved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to move tasks.'));
    } finally {
      setMoving(false);
    }
  };

  const handleUndo = async () => {
    if (!moved || undoing) return;
    setUndoing(true);
    setError(null);
    try {
      await plannerService.move(moved, plan.date);
      setMoved(null);
      onMoved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to move tasks back.'));
    } finally {
      setUndoing(false);
    }
  };

  const handleKeep = () => {
    localStorage.setItem(KEPT_KEY, plan.date);
    setKept(true);
  };

  const hasWork = plan.adjusted_minutes > 0;

  return (
    <div className="mt-3 space-y-3">
      {hasWork && (
        <div className="space-y-1">
          {plan.fits ? (
            <p className="text-day-md text-day-ink">
              Your plan fits: <span className="tabular-nums">{formatMinutesShort(plan.adjusted_minutes)}</span> of work,{' '}
              <span className="tabular-nums">{formatMinutesShort(plan.minutes_left)}</span> left.
            </p>
          ) : (
            <p className="text-day-md text-day-ink">
              Your plan needs <Danger>{formatMinutesShort(plan.adjusted_minutes)}</Danger>, but{' '}
              <Danger>{formatMinutesShort(plan.minutes_left)}</Danger> is left.
            </p>
          )}
          {showHistory && (
            <p className="text-day-sm text-day-muted">
              {factor > 1
                ? `Based on your history, tasks take you ${formatFactor(factor)} your estimate.`
                : `Based on your history, you finish in ${formatFactor(factor)} your estimate.`}
            </p>
          )}
        </div>
      )}

      {plan.unestimated_count > 0 && (
        <p className="text-day-sm text-day-muted">
          {plan.unestimated_count === 1
            ? '1 task has no time estimate, so it isn’t counted.'
            : `${plan.unestimated_count} tasks have no time estimate, so they aren’t counted.`}{' '}
          <Button variant="ghost" size="sm" className="-my-1 -ml-1" onClick={onAddEstimates}>
            Add estimates
          </Button>
        </p>
      )}

      {error && (
        <p role="alert" className="text-day-sm text-day-danger">
          {error}
        </p>
      )}

      {moved && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-day-sm text-day-ink">
          <span>Moved {tasksWord(moved.length)} to tomorrow.</span>
          <Button variant="ghost" size="sm" onClick={handleUndo} isLoading={undoing}>
            Undo
          </Button>
        </div>
      )}

      {showPanel && (
        <section
          aria-labelledby="make-today-fit"
          className="bg-day-surface border border-day-line rounded-container p-4 sm:p-5"
        >
          <h3 id="make-today-fit" className="text-day-md font-semibold text-day-ink">
            Make today fit
          </h3>
          <p id="make-today-fit-hint" className="mt-1 text-day-sm text-day-muted">
            Move these to tomorrow:
          </p>

          <ul className="mt-3 divide-y divide-day-line">
            {plan.suggestions.map((s) => {
              const inputId = `plan-move-${s.task_id}`;
              return (
                <li key={s.task_id} className="relative pl-4">
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 w-[3px] rounded-r-full ${PRIORITY_BAR[s.priority] ?? PRIORITY_BAR.low}`}
                  />
                  <label htmlFor={inputId} className="flex items-center gap-3 min-h-11 py-2 cursor-pointer">
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={checked.has(s.task_id)}
                      onChange={() => toggle(s.task_id)}
                      className="w-4 h-4 shrink-0 accent-[rgb(var(--day-ink))]"
                    />
                    <span className="min-w-0 flex-1 text-day-sm text-day-ink break-words">
                      {s.title}
                      <span className="sr-only">, {s.priority} priority</span>
                    </span>
                    <span className="shrink-0 text-day-sm text-day-muted tabular-nums">
                      ~{formatMinutes(s.adjusted_minutes)}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          <p aria-live="polite" className="mt-3 text-day-sm text-day-ink">
            {selected.length === 0
              ? 'Pick the tasks to move.'
              : `Moving ${tasksWord(selected.length)} frees ${formatMinutesShort(freed)}. ${
                  stillOver > 0 ? `Still ${formatMinutesShort(stillOver)} over.` : 'Your day will fit.'
                }`}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={handleMove} isLoading={moving} disabled={selected.length === 0}>
              Move {tasksWord(selected.length)} to tomorrow
            </Button>
            <Button variant="ghost" onClick={handleKeep}>
              Keep my plan
            </Button>
          </div>
        </section>
      )}
    </div>
  );
};
