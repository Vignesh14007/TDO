import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { taskService } from '../services/api';
import { TaskOccurrence } from '../types';
import { Button } from '../components/common/Button';
import { TaskRow } from '../components/tasks/TaskRow';
import { ActualTimePrompt } from '../components/tasks/ActualTimePrompt';
import { TaskFormModal } from '../components/tasks/TaskFormModal';
import { useDeleteTask } from '../components/tasks/useDeleteTask';
import {
  addDaysISO,
  formatLongDate,
  fromLocalISODate,
  MONTH_LONG,
  toLocalISODate,
} from '../utils/date';
import { getErrorMessage } from '../utils/errors';
import { completionDate, occurrenceKey } from '../utils/recurrence';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MAX_DOTS = 3;

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

/** Monday-first weeks covering the whole month, as ISO dates. */
function buildMonthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Mon = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  const start = toLocalISODate(new Date(year, month, 1 - offset));
  return Array.from({ length: weeks * 7 }, (_, i) => addDaysISO(start, i));
}

const monthKey = (iso: string) => iso.slice(0, 7); // "2026-12"

export const CalendarPage: React.FC = () => {
  const todayISO = toLocalISODate(new Date());
  // The month on screen, as its first day.
  const [viewMonth, setViewMonth] = useState(() => `${todayISO.slice(0, 7)}-01`);
  const [selected, setSelected] = useState(todayISO);
  const [tasks, setTasks] = useState<TaskOccurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [quickTitle, setQuickTitle] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  // The task being edited. A repeating day edits its series.
  const [editingTask, setEditingTask] = useState<TaskOccurrence | null>(null);
  const { requestDelete, dialog: deleteDialog } = useDeleteTask(() => fetchTasks(), setError);
  // "How long did it take?" under the task just ticked (occurrenceKey).
  const [promptKey, setPromptKey] = useState<string | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);

  const viewDate = fromLocalISODate(viewMonth);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const cells = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const rangeStart = cells[0];
  const rangeEnd = cells[cells.length - 1];

  const fetchTasks = async () => {
    try {
      setLoading(true);
      // Whole visible grid, so days from the neighbouring months show their dots too.
      const res = await taskService.list({ start_date: rangeStart, end_date: rangeEnd });
      setTasks(res.data);
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load tasks for this month.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [rangeStart, rangeEnd]);

  // After keyboard navigation re-renders the grid, move focus to the new day.
  useEffect(() => {
    if (!pendingFocus.current) return;
    const btn = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${pendingFocus.current}"]`);
    if (btn) {
      btn.focus();
      pendingFocus.current = null;
    }
  });

  const tasksByDate = useMemo(() => {
    // One entry per occurrence: a repeating task counts once on each day it occurs.
    const map: Record<string, TaskOccurrence[]> = {};
    tasks.forEach((t) => {
      (map[t.occurrence_date] ??= []).push(t);
    });
    return map;
  }, [tasks]);

  const selectedTasks = tasksByDate[selected] ?? [];
  const currentMonth = monthKey(viewMonth);

  /** Select a day; if it lies in another month, bring that month into view. */
  const selectDay = (iso: string, focus = false) => {
    setSelected(iso);
    setQuickError(null);
    if (monthKey(iso) !== currentMonth) setViewMonth(`${monthKey(iso)}-01`);
    if (focus) pendingFocus.current = iso;
  };

  /** Prev / next: selection follows to today (if in that month) or the 1st. */
  const shiftMonth = (delta: number) => {
    const first = toLocalISODate(new Date(year, month + delta, 1));
    setViewMonth(first);
    setSelected(monthKey(todayISO) === monthKey(first) ? todayISO : first);
    setQuickError(null);
  };

  const goToToday = () => selectDay(todayISO);

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, iso: string) => {
    const weekdayIndex = (fromLocalISODate(iso).getDay() + 6) % 7;
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekdayIndex,
      End: 6 - weekdayIndex,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    selectDay(addDaysISO(iso, moves[e.key]), true);
  };

  // One tab stop in the grid: the selected day, else today, else the 1st.
  const tabStop = cells.includes(selected)
    ? selected
    : cells.includes(todayISO) && monthKey(todayISO) === currentMonth
      ? todayISO
      : viewMonth;

  const handleToggleTask = async (task: TaskOccurrence) => {
    try {
      const key = occurrenceKey(task);
      if (task.status === 'completed') {
        await taskService.uncomplete(task.id, completionDate(task));
        setPromptKey((k) => (k === key ? null : k));
      } else {
        await taskService.complete(task.id, completionDate(task));
        setPromptKey(key);
      }
      fetchTasks();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update task.'));
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || submitting) return;
    setSubmitting(true);
    setQuickError(null);
    try {
      await taskService.create({
        title,
        task_date: selected,
        priority: 'medium',
        category: 'General',
      });
      setQuickTitle('');
      fetchTasks();
    } catch (err: unknown) {
      setQuickError(getErrorMessage(err, 'Failed to create task.'));
    } finally {
      setSubmitting(false);
    }
  };

  const doneCount = selectedTasks.filter((t) => t.status === 'completed').length;

  return (
    <div className="space-y-6 w-full">
      {error && <ErrorBanner>{error}</ErrorBanner>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6 items-start">
        {/* Month */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-day-xl font-semibold text-day-ink" aria-live="polite">
              <span className="sr-only">Calendar, </span>
              {MONTH_LONG[month]} {year}
            </h1>
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" className="w-10 !px-0" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </Button>
              <Button variant="secondary" className="!px-3" onClick={goToToday}>
                Today
              </Button>
              <Button variant="secondary" className="w-10 !px-0" onClick={() => shiftMonth(1)} aria-label="Next month">
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div
            className={`bg-day-surface border border-day-line rounded-container p-3 sm:p-5 transition-opacity ${
              loading ? 'opacity-70' : ''
            }`}
            aria-busy={loading || undefined}
          >
            <div aria-hidden="true" className="grid grid-cols-7 gap-1 sm:gap-2 mb-2">
              {WEEKDAY_INITIALS.map((d, i) => (
                <div key={i} className="text-center text-day-sm text-day-muted">
                  {d}
                </div>
              ))}
            </div>

            <div
              ref={gridRef}
              role="group"
              aria-label={`${MONTH_LONG[month]} ${year}`}
              className="grid grid-cols-7 gap-1 sm:gap-2"
            >
              {cells.map((iso) => {
                const date = fromLocalISODate(iso);
                const inMonth = monthKey(iso) === currentMonth;
                const isToday = iso === todayISO;
                const isSelected = iso === selected;
                const dayTasks = tasksByDate[iso] ?? [];
                const done = dayTasks.filter((t) => t.status === 'completed').length;
                const extra = dayTasks.length - MAX_DOTS;

                const label = [
                  formatLongDate(iso),
                  dayTasks.length === 0
                    ? 'no tasks'
                    : `${dayTasks.length} ${dayTasks.length === 1 ? 'task' : 'tasks'}, ${done} done`,
                  isToday ? 'today' : '',
                ]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <button
                    key={iso}
                    type="button"
                    data-date={iso}
                    tabIndex={iso === tabStop ? 0 : -1}
                    aria-label={label}
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    onClick={() => selectDay(iso)}
                    onKeyDown={(e) => handleCellKeyDown(e, iso)}
                    className={`aspect-square min-h-11 w-full rounded-control p-1 sm:p-2 flex flex-col items-start justify-between text-left transition-colors ${
                      isSelected ? 'ring-2 ring-inset ring-day-ink' : 'hover:bg-day-raised'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 sm:w-7 sm:h-7 inline-flex items-center justify-center rounded-full text-day-sm tabular-nums ${
                        isToday
                          ? 'bg-day-sun text-[rgb(var(--day-l-ink))] font-semibold'
                          : inMonth
                            ? 'text-day-ink'
                            : 'text-day-muted'
                      }`}
                    >
                      {date.getDate()}
                    </span>

                    {dayTasks.length > 0 && (
                      <span aria-hidden="true" className="flex items-center gap-[2px] sm:gap-[3px] sm:pl-1">
                        {dayTasks.slice(0, MAX_DOTS).map((t) => (
                          <span
                            key={occurrenceKey(t)}
                            className={`w-1.5 h-1.5 rounded-full ${
                              t.status === 'completed'
                                ? 'bg-day-sun'
                                : t.status === 'cancelled'
                                  ? 'border border-day-muted'
                                  : 'border border-day-ink'
                            }`}
                          />
                        ))}
                        {extra > 0 && (
                          <span className="ml-px sm:ml-0.5 text-day-xs leading-none text-day-muted">+{extra}</span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Selected day */}
        <section
          aria-labelledby="day-panel-heading"
          className="bg-day-surface border border-day-line rounded-container overflow-hidden xl:sticky xl:top-8"
        >
          <div className="px-5 pt-5 pb-3">
            <h2 id="day-panel-heading" className="font-display text-day-lg font-semibold text-day-ink">
              {formatLongDate(selected, ', ')}
            </h2>
            <p className="mt-1 text-day-sm text-day-muted">
              {selectedTasks.length === 0
                ? 'Nothing planned yet.'
                : `${selectedTasks.length} ${selectedTasks.length === 1 ? 'task' : 'tasks'}, ${doneCount} done`}
            </p>
          </div>

          {selectedTasks.length > 0 && (
            <ul className="border-t border-day-line divide-y divide-day-line">
              {selectedTasks.map((t) => {
                const key = occurrenceKey(t);
                return (
                  <React.Fragment key={key}>
                    <TaskRow task={t} onToggle={handleToggleTask} onEdit={setEditingTask} onDelete={requestDelete} />
                    {promptKey === key && t.status === 'completed' && (
                      <ActualTimePrompt
                        task={t}
                        onClose={(saved) => {
                          setPromptKey(null);
                          if (saved !== null) fetchTasks();
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </ul>
          )}

          <form onSubmit={handleQuickAdd} className="border-t border-day-line p-3 sm:p-4">
            <label htmlFor="quick-add" className="sr-only">
              Add a task for {formatLongDate(selected)}
            </label>
            <div className="relative">
              <Plus
                className="w-4 h-4 text-day-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="quick-add"
                type="text"
                placeholder="Add a task for this day"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                aria-describedby={quickError ? 'quick-add-error' : undefined}
                aria-invalid={quickError ? true : undefined}
                className="w-full h-10 pl-9 pr-3 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
              />
            </div>
            {quickError && (
              <p id="quick-add-error" role="alert" className="mt-2 text-day-sm text-day-danger">
                {quickError}
              </p>
            )}
            <Button type="button" variant="ghost" className="mt-2 -ml-1" onClick={() => setIsModalOpen(true)}>
              More options
            </Button>
          </form>
        </section>
      </div>

      {/* More options: starts on the selected day, carries over the typed title */}
      <TaskFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSaved={() => {
          setQuickTitle('');
          fetchTasks();
        }}
        initial={{ title: quickTitle, date: selected }}
      />

      {/* Edit a task; for a repeating day this is the whole series */}
      <TaskFormModal
        isOpen={editingTask !== null}
        onClose={() => setEditingTask(null)}
        onSaved={fetchTasks}
        task={editingTask}
      />

      {deleteDialog}
    </div>
  );
};
