import React, { useEffect, useId, useRef, useState } from 'react';
import { taskService } from '../../services/api';
import { TaskOccurrence } from '../../types';
import { Button } from '../common/Button';
import { formatMinutes } from '../../utils/duration';
import { getErrorMessage } from '../../utils/errors';
import { completionDate } from '../../utils/recurrence';

const IDLE_MS = 12_000;
const SAVED_MS = 2000;
const MAX_MINUTES = 1440;

/** Chips: the estimate, 1.5× and 2× it (to 5 minutes); without one, 15 / 30 / 45 / 60. */
export function actualTimeChoices(estimate?: number | null): number[] {
  if (!estimate) return [15, 30, 45, 60];
  const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
  const choices = [estimate, round5(estimate * 1.5), round5(estimate * 2)].map((n) => Math.min(MAX_MINUTES, n));
  return [...new Set(choices)];
}

interface ActualTimePromptProps {
  task: TaskOccurrence;
  /** Saved (minutes) or dismissed (null); the parent removes the row. */
  onClose: (savedMinutes: number | null) => void;
}

/**
 * "How long did it take?" right after ticking a task. Render as an <li> straight after
 * the task's TaskRow. Hides itself after 12s without interaction, never while focused.
 */
export const ActualTimePrompt: React.FC<ActualTimePromptProps> = ({ task, onClose }) => {
  const questionId = useId();
  const otherId = useId();
  const otherErrorId = useId();
  const rootRef = useRef<HTMLLIElement>(null);

  const [showOther, setShowOther] = useState(false);
  const [other, setOther] = useState('');
  const [otherError, setOtherError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  // Bumped on every interaction: restarts the idle timer.
  const [activity, setActivity] = useState(0);

  /** If focus is inside the row, hand it back to the task's checkbox (the row above). */
  const returnFocus = () => {
    const root = rootRef.current;
    if (!root || !root.contains(document.activeElement)) return;
    root.previousElementSibling?.querySelector<HTMLElement>('[role="checkbox"]')?.focus();
  };

  const close = (savedMinutes: number | null) => {
    returnFocus();
    onClose(savedMinutes);
  };

  useEffect(() => {
    if (focused || saving || saved !== null) return;
    const timer = setTimeout(() => onClose(null), IDLE_MS);
    return () => clearTimeout(timer);
  }, [focused, saving, saved, activity]);

  useEffect(() => {
    if (saved === null) return;
    const timer = setTimeout(() => onClose(saved), SAVED_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  useEffect(() => {
    if (showOther) document.getElementById(otherId)?.focus();
  }, [showOther]);

  const save = async (minutes: number) => {
    // Chips stay enabled while saving: disabling the focused one would drop focus to the page.
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await taskService.setActualTime(task.id, minutes, completionDate(task));
      returnFocus(); // the chips are about to be replaced by "Saved"
      setSaved(minutes);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to save the time.'));
    } finally {
      setSaving(false);
    }
  };

  const handleOther = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(other);
    if (!Number.isInteger(n) || n < 1 || n > MAX_MINUTES) {
      setOtherError('Enter whole minutes, from 1 to 1440.');
      return;
    }
    setOtherError(null);
    save(n);
  };

  const chip =
    'h-9 px-3 rounded-full border border-day-line text-day-sm text-day-ink tabular-nums hover:bg-day-raised transition-colors';

  return (
    <li
      ref={rootRef}
      role="group"
      aria-labelledby={questionId}
      className="pl-5 pr-3 sm:pr-4 py-3 bg-day-raised/60"
      onPointerDown={() => setActivity((n) => n + 1)}
      onKeyDown={() => setActivity((n) => n + 1)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
          setActivity((n) => n + 1);
        }
      }}
    >
      {saved !== null ? (
        <p role="status" className="text-day-sm text-day-ink">
          Saved: {formatMinutes(saved)}
        </p>
      ) : (
        <>
          <p id={questionId} className="text-day-sm text-day-ink">
            How long did it take?<span className="sr-only"> {task.title}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {actualTimeChoices(task.duration).map((m) => (
              <button key={m} type="button" className={chip} onClick={() => save(m)}>
                {formatMinutes(m)}
              </button>
            ))}
            <button
              type="button"
              className={chip}
              aria-expanded={showOther}
             
              onClick={() => setShowOther((v) => !v)}
            >
              Other
            </button>
            <Button variant="ghost" size="sm" onClick={() => close(null)}>
              Skip
            </Button>
          </div>

          {showOther && (
            <form onSubmit={handleOther} className="mt-2 flex flex-wrap items-center gap-2" noValidate>
              <label htmlFor={otherId} className="sr-only">
                Minutes
              </label>
              <input
                id={otherId}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_MINUTES}
                value={other}
                onChange={(e) => setOther(e.target.value)}
                aria-invalid={otherError ? true : undefined}
                aria-describedby={otherError ? otherErrorId : undefined}
                className="w-24 h-9 px-3 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control tabular-nums focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
              />
              <span className="text-day-sm text-day-muted">min</span>
              <Button type="submit" size="sm" isLoading={saving}>
                Save
              </Button>
              {otherError && (
                <p id={otherErrorId} role="alert" className="basis-full text-day-sm text-day-danger">
                  {otherError}
                </p>
              )}
            </form>
          )}

          {error && (
            <p role="alert" className="mt-2 text-day-sm text-day-danger">
              {error}
            </p>
          )}
        </>
      )}
    </li>
  );
};
