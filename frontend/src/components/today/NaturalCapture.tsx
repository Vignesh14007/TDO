import React, { useEffect, useId, useRef, useState } from 'react';
import { Repeat, X } from 'lucide-react';
import { captureService, taskService } from '../../services/api';
import { CaptureResult, Priority, TaskCreatePayload } from '../../types';
import { Button } from '../common/Button';
import { SegmentedControl, SegmentOption } from '../common/SegmentedControl';
import { formatShortDate, toLocalISODate } from '../../utils/date';
import { getErrorMessage } from '../../utils/errors';
import { describeRecurrence } from '../../utils/recurrence';

const PRIORITY_OPTIONS: SegmentOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const MAX_CHARS = 500;
const SUBMIT_KEYS = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘+Enter' : 'Ctrl+Enter';
const SLOW_MS = 4000;

const tasksWord = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

interface DraftRow {
  key: number;
  draft: TaskCreatePayload;
  /** Added by "Add"; a likely duplicate starts unticked. */
  checked: boolean;
  /** The user already has this task (same title and day, or same repeat rule). */
  duplicate: boolean;
  /** Why creating it failed, after "Add". */
  error?: string;
}

interface NaturalCaptureProps {
  /** Tasks were created: refresh today. */
  onAdded: () => void;
  /** Back to the one-line quick add. */
  onSwitchMode: () => void;
}

/**
 * "Type naturally": a note in, task drafts out (POST /capture/parse), reviewed and edited
 * inline, then created one by one with POST /tasks. Nothing is saved before "Add".
 */
export const NaturalCapture: React.FC<NaturalCaptureProps> = ({ onAdded, onSwitchMode }) => {
  const textId = useId();
  const hintId = useId();
  const reviewId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const nextKey = useRef(0);

  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<DraftRow[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [source, setSource] = useState<CaptureResult['source']>('llm');
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    textRef.current?.focus();
  }, []);

  // "Reading…" becomes "Still reading…" after 4 seconds.
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [reading]);

  const read = async () => {
    const note = text.trim();
    if (!note || reading) return;
    setReading(true);
    setError(null);
    setAdded(null);
    try {
      const res = await captureService.parse(note);
      setRows(
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        res.data.drafts.map(({ possible_duplicate, duplicate_task_id, ...draft }) => ({
          key: nextKey.current++,
          draft,
          checked: !possible_duplicate,
          duplicate: possible_duplicate,
        }))
      );
      setWarnings(res.data.warnings);
      setSource(res.data.source);
      // Move to the review so keyboard and screen reader users land on the result.
      setTimeout(() => reviewRef.current?.focus(), 0);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to read your tasks.'));
    } finally {
      setReading(false);
    }
  };

  const update = (key: number, patch: Partial<TaskCreatePayload>) =>
    setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, draft: { ...r.draft, ...patch }, error: undefined } : r)) ?? rs);

  const toggle = (key: number) =>
    setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, checked: !r.checked } : r)) ?? rs);

  const remove = (key: number) => {
    setRows((rs) => rs?.filter((r) => r.key !== key) ?? rs);
    reviewRef.current?.focus();
  };

  const cancel = () => {
    setRows(null);
    setWarnings([]);
    setText('');
    setError(null);
    textRef.current?.focus();
  };

  const addAll = async () => {
    const chosen = rows?.filter((r) => r.checked) ?? [];
    if (chosen.length === 0 || adding) return;
    setAdding(true);
    setAdded(null);
    const failed: DraftRow[] = [];
    const created: TaskCreatePayload[] = [];
    // One at a time; a failure never stops the rest and never goes unreported.
    for (const row of chosen) {
      const payload = { ...row.draft, title: row.draft.title.trim() };
      try {
        await taskService.create(payload);
        created.push(payload);
      } catch (err: unknown) {
        failed.push({ ...row, error: getErrorMessage(err, 'Failed to add this task.') });
      }
    }
    setAdding(false);
    if (created.length > 0) onAdded();

    if (failed.length === 0) {
      // Today lists only today's tasks: say where the others went.
      const today = toLocalISODate();
      const elsewhere = created
        .filter((t) => (t.recurrence ?? 'none') === 'none' && t.task_date !== today)
        .map((t) => `${t.title} is on ${formatShortDate(t.task_date)}.`);
      setAdded([`Added ${tasksWord(created.length)}.`, ...elsewhere].join(' '));
      setRows(null);
      setWarnings([]);
      setText('');
      textRef.current?.focus();
    } else {
      const fix = failed.length === 1 ? 'Fix the one below' : 'Fix the ones below';
      setAdded(`Added ${created.length} of ${tasksWord(chosen.length)}. ${fix} and try again.`);
      setRows(failed);
      setTimeout(() => reviewRef.current?.focus(), 0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      read();
    }
  };

  const checkedCount = rows?.filter((r) => r.checked).length ?? 0;

  const field =
    'h-9 px-2.5 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface';

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={textId} className="sr-only">
          Type your tasks
        </label>
        <textarea
          ref={textRef}
          id={textId}
          rows={3}
          maxLength={MAX_CHARS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="e.g. gym mon wed fri, read 20 pages daily till 31 jan, DBMS assignment friday high 2h"
          aria-describedby={hintId}
          className="w-full px-3 py-2 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted resize-y focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
        />
        <p id={hintId} className="mt-1 text-day-xs text-day-muted">
          Separate tasks with commas. {SUBMIT_KEYS} reads them. Nothing is saved until you add them.
          {text.length > MAX_CHARS - 100 && (
            <span className="tabular-nums">
              {' '}
              {text.length}/{MAX_CHARS}
            </span>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={read} isLoading={reading} disabled={!text.trim()}>
          {reading ? (slow ? 'Still reading…' : 'Reading…') : 'Read tasks'}
        </Button>
        <Button type="button" variant="ghost" aria-pressed onClick={onSwitchMode}>
          Type naturally
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-day-sm text-day-danger">
          {error}
        </p>
      )}
      {added && (
        <p role="status" className="text-day-sm text-day-ink">
          {added}
        </p>
      )}

      {rows && (
        <section aria-labelledby={reviewId} className="pt-1">
          <h3 id={reviewId} ref={reviewRef} tabIndex={-1} className="text-day-md font-semibold text-day-ink focus:outline-none">
            {rows.length === 0 ? 'No tasks to add' : `Check ${rows.length === 1 ? 'this task' : `these ${rows.length} tasks`}`}
          </h3>
          {source === 'fallback' && (
            <p className="mt-1 text-day-sm text-day-muted">Read without AI, so check the details.</p>
          )}
          {warnings.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-day-sm text-day-muted">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          {rows.length > 0 && (
            <ul className="mt-3 divide-y divide-day-line border-y border-day-line">
              {rows.map((row, i) => {
                const d = row.draft;
                const n = i + 1;
                const repeat =
                  d.recurrence && d.recurrence !== 'none'
                    ? describeRecurrence({
                        recurrence: d.recurrence,
                        recurrence_days: d.recurrence_days ?? null,
                        recurrence_end_date: d.recurrence_end_date ?? null,
                      })
                    : '';
                // Same meta line as TaskRow: "Mon, Wed, Fri from Mon 7 Dec · at 7:00 · Fitness"
                const meta = [
                  repeat && d.task_date ? `${repeat}, from ${formatShortDate(d.task_date)}` : repeat,
                  d.description ?? '',
                  d.category && d.category !== 'general' ? d.category.charAt(0).toUpperCase() + d.category.slice(1) : '',
                ].filter(Boolean);
                return (
                  <li key={row.key} className="py-3" aria-label={`Draft ${n}: ${d.title}`}>
                    <div className="flex items-start gap-2">
                      <span className="shrink-0 w-9 h-9 inline-flex items-center justify-center">
                        <input
                          id={`draft-add-${row.key}`}
                          type="checkbox"
                          checked={row.checked}
                          onChange={() => toggle(row.key)}
                          aria-label={`Add draft ${n}`}
                          aria-describedby={row.duplicate ? `draft-duplicate-${row.key}` : undefined}
                          className="w-4 h-4 accent-[rgb(var(--day-sun))] focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
                        />
                      </span>
                      <div className="min-w-0 flex-1 space-y-2">
                        <label className="sr-only" htmlFor={`draft-title-${row.key}`}>
                          Title of draft {n}
                        </label>
                        <input
                          id={`draft-title-${row.key}`}
                          type="text"
                          value={d.title}
                          maxLength={255}
                          onChange={(e) => update(row.key, { title: e.target.value })}
                          aria-invalid={row.error || !d.title.trim() ? true : undefined}
                          aria-describedby={row.error ? `draft-error-${row.key}` : undefined}
                          className={`${field} w-full`}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="sr-only" htmlFor={`draft-date-${row.key}`}>
                            {repeat ? 'Starts on' : 'Date'} for draft {n}
                          </label>
                          <input
                            id={`draft-date-${row.key}`}
                            type="date"
                            value={d.task_date}
                            onChange={(e) => e.target.value && update(row.key, { task_date: e.target.value })}
                            className={field}
                          />
                          <SegmentedControl
                            label={`Priority of draft ${n}`}
                            options={PRIORITY_OPTIONS}
                            value={(d.priority ?? 'medium') as Priority}
                            onChange={(p) => update(row.key, { priority: p })}
                          />
                          <span className="inline-flex items-center gap-1.5">
                            <label className="sr-only" htmlFor={`draft-duration-${row.key}`}>
                              Estimate for draft {n}, in minutes
                            </label>
                            <input
                              id={`draft-duration-${row.key}`}
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={1440}
                              placeholder="—"
                              value={d.duration ?? ''}
                              onChange={(e) =>
                                update(row.key, {
                                  duration: e.target.value === '' ? null : Math.min(1440, Math.max(1, Number(e.target.value))),
                                })
                              }
                              className={`${field} w-20 tabular-nums`}
                            />
                            <span className="text-day-sm text-day-muted">min</span>
                          </span>
                        </div>
                        {meta.length > 0 && (
                          <p className="flex flex-wrap items-center gap-x-2 text-day-sm text-day-muted">
                            {meta.map((m, j) => (
                              <React.Fragment key={m}>
                                {j > 0 && <span aria-hidden="true">·</span>}
                                {repeat && j === 0 ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    {m}
                                  </span>
                                ) : (
                                  <span>{m}</span>
                                )}
                              </React.Fragment>
                            ))}
                          </p>
                        )}
                        {row.duplicate && (
                          <p id={`draft-duplicate-${row.key}`} className="text-day-sm text-day-muted">
                            You already have this task.
                          </p>
                        )}
                        {row.error && (
                          <p id={`draft-error-${row.key}`} role="alert" className="text-day-sm text-day-danger">
                            {row.error}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="Remove draft"
                        title="Remove draft"
                        onClick={() => remove(row.key)}
                        className="shrink-0 w-9 h-9 inline-flex items-center justify-center rounded-control text-day-muted hover:text-day-ink hover:bg-day-raised transition-colors"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {rows.length > 0 && (
              <Button
                type="button"
                onClick={addAll}
                isLoading={adding}
                disabled={checkedCount === 0 || rows.some((r) => r.checked && !r.draft.title.trim())}
              >
                Add {tasksWord(checkedCount)}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </section>
      )}
    </div>
  );
};
