import React, { useEffect, useMemo, useRef, useState } from 'react';
import { analyticsService, dashboardService, plannerService, taskService } from '../services/api';
import { DailyMetric, DashboardData, PlannerToday, Priority, TaskOccurrence, TaskStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/common/Button';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { TaskRow } from '../components/tasks/TaskRow';
import { ActualTimePrompt } from '../components/tasks/ActualTimePrompt';
import { TaskFormModal } from '../components/tasks/TaskFormModal';
import { useDeleteTask } from '../components/tasks/useDeleteTask';
import { DayArc } from '../components/today/DayArc';
import { HabitGrid } from '../components/today/HabitGrid';
import { PlanSummary } from '../components/today/PlanSummary';
import { Leftovers } from '../components/today/Leftovers';
import { NaturalCapture } from '../components/today/NaturalCapture';
import { formatLongDate, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';
import { completionDate, occurrenceKey } from '../utils/recurrence';

const PRIORITY_OPTIONS: SegmentOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const STATUS_RANK: Record<TaskStatus, number> = { pending: 0, cancelled: 1, completed: 2 };
const MAX_GOALS = 4;

/** Pending first (high → low), then cancelled, completed at the bottom. */
const sortTasks = (tasks: TaskOccurrence[]) =>
  [...tasks].sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  );

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

const rowId = (t: TaskOccurrence) => `today-task-${occurrenceKey(t)}`;

const ghostLink =
  'inline-flex items-center h-10 px-4 -mx-4 rounded-control text-day-sm font-medium text-day-ink hover:bg-day-raised transition-colors';

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<DailyMetric[] | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  // Ticks shown before the server confirms, so the checkbox and counts react at once. Keyed by occurrenceKey.
  const [statusOverrides, setStatusOverrides] = useState<Record<string, TaskStatus>>({});

  // Quick add
  const quickInputRef = useRef<HTMLInputElement>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  // The priority control is for the NEXT task, so it shows only while one is being written:
  // the input has text, or focus is in the quick-add row (so Tab can reach the control).
  const [quickFocused, setQuickFocused] = useState(false);
  const showQuickPriority = quickFocused || quickTitle.trim() !== '';
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  // "More options" modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  // "Type naturally": a free-text note read into task drafts
  const [natural, setNatural] = useState(false);

  // Planner: will today fit? Kept on screen while it refreshes.
  const [planner, setPlanner] = useState<PlannerToday | null>(null);
  const [plannerError, setPlannerError] = useState<string | null>(null);
  // "How long did it take?" under the task just ticked (occurrenceKey).
  const [promptKey, setPromptKey] = useState<string | null>(null);
  // The task being edited ("Edit" on a row, or "Add estimates"). A repeating day edits its series.
  const [editTask, setEditTask] = useState<TaskOccurrence | null>(null);
  // Deleting changes the list and the plan; a repeating task asks first and removes its series.
  const { requestDelete, dialog: deleteDialog } = useDeleteTask(() => {
    setActionError(null);
    refreshToday();
  }, setActionError);

  const fetchPlanner = async () => {
    try {
      const res = await plannerService.today();
      setPlanner(res.data);
      setPlannerError(null);
    } catch (err: unknown) {
      setPlannerError(getErrorMessage(err, 'Couldn’t check whether today fits.'));
    }
  };

  /** Today's tasks and the plan both change with any task edit. */
  const refreshToday = () => {
    fetchDashboard(true);
    fetchPlanner();
  };

  const fetchDashboard = async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
      const res = await dashboardService.get();
      setData(res.data);
      // Drop only the ticks this data confirms: a response that started before a tick
      // (e.g. a slow first load) must not undo it.
      setStatusOverrides((prev) => {
        const next: Record<string, TaskStatus> = {};
        for (const t of res.data.today_tasks) {
          const key = occurrenceKey(t);
          if (prev[key] && prev[key] !== t.status) next[key] = prev[key];
        }
        return next;
      });
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load today.'));
    } finally {
      setLoading(false);
    }
  };

  const fetchMetrics = async () => {
    try {
      const res = await analyticsService.get(84);
      setMetrics(res.data.daily_metrics);
      setMetricsError(null);
    } catch (err: unknown) {
      setMetrics([]);
      setMetricsError(getErrorMessage(err, 'Failed to load the last 12 weeks.'));
    }
  };

  useEffect(() => {
    fetchDashboard();
    fetchMetrics();
    fetchPlanner();
  }, []);

  // Order comes from the server data, so a ticked row stays put while its checkbox fills.
  const tasks = useMemo(() => {
    const sorted = sortTasks(data?.today_tasks ?? []);
    return sorted.map((t) => {
      const override = statusOverrides[occurrenceKey(t)];
      return override ? { ...t, status: override } : t;
    });
  }, [data, statusOverrides]);

  const doneCount = tasks.filter((t) => t.status === 'completed').length;
  const plannedCount = tasks.filter((t) => t.status !== 'cancelled').length;

  const handleToggleTask = async (task: TaskOccurrence) => {
    const key = occurrenceKey(task);
    const next: TaskStatus = task.status === 'completed' ? 'pending' : 'completed';
    setStatusOverrides((prev) => ({ ...prev, [key]: next }));
    try {
      if (next === 'pending') {
        await taskService.uncomplete(task.id, completionDate(task));
        setPromptKey((k) => (k === key ? null : k));
      } else {
        await taskService.complete(task.id, completionDate(task));
        setPromptKey(key);
      }
      setActionError(null);
      refreshToday();
    } catch (err: unknown) {
      setStatusOverrides((prev) => {
        const rest = { ...prev };
        delete rest[key];
        return rest;
      });
      setActionError(getErrorMessage(err, 'Failed to update task.'));
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSubmitting) return;
    setQuickSubmitting(true);
    setQuickError(null);
    try {
      await taskService.create({
        title,
        task_date: toLocalISODate(new Date()),
        priority: quickPriority,
        category: 'general',
      });
      setQuickTitle('');
      refreshToday();
    } catch (err: unknown) {
      setQuickError(getErrorMessage(err, 'Failed to add task.'));
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleCreated = () => {
    setQuickTitle('');
    refreshToday();
  };

  /** Scroll to the first pending task without an estimate and open it for editing. */
  const handleAddEstimates = () => {
    const task = tasks.find((t) => t.status === 'pending' && !t.duration);
    if (!task) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(rowId(task))?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    setEditTask(task);
  };

  const header = (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <h1 className="font-display text-day-2xl font-semibold text-day-ink">Today</h1>
      <p className="text-day-md text-day-muted">{formatLongDate(toLocalISODate(new Date()), ', ')}</p>
    </div>
  );

  if (loading && !data) {
    return (
      <div className="space-y-6">
        {header}
        <p role="status" className="py-12 text-center text-day-sm text-day-muted">
          Loading today…
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        {header}
        <div className="py-10 px-6 text-center bg-day-surface border border-day-line rounded-container">
          <p className="text-day-md text-day-danger mb-4">{error || 'Unable to load today.'}</p>
          <Button variant="secondary" onClick={() => fetchDashboard()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const goals = data.active_goals.slice(0, MAX_GOALS);

  return (
    <div className="space-y-8 w-full">
      {header}

      {actionError && <ErrorBanner>{actionError}</ErrorBanner>}

      {/* ≥1280: arc + tasks | grid + goals. Below: arc, tasks, grid, goals. */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-8">
        {/* Day arc */}
        <section aria-label="Your day" className="xl:col-start-1 xl:row-start-1">
          <DayArc
            done={doneCount}
            total={plannedCount}
            dayStartMinute={planner?.day_start_minute ?? user?.day_start_minute}
            dayEndMinute={planner?.day_end_minute ?? user?.day_end_minute}
            plan={
              planner
                ? {
                    adjustedMinutes: planner.adjusted_minutes,
                    minutesLeft: planner.minutes_left,
                    fits: planner.fits,
                    overflowMinutes: planner.overflow_minutes,
                  }
                : undefined
            }
          />
          {planner && <PlanSummary plan={planner} onMoved={refreshToday} onAddEstimates={handleAddEstimates} />}
          {plannerError && !planner && <p className="mt-3 text-day-sm text-day-muted">{plannerError}</p>}
        </section>

        {/* Today's tasks */}
        <section aria-labelledby="today-tasks-heading" className="xl:col-start-1 xl:row-start-2">
          {/* Morning triage: leftovers from earlier days, above today's list */}
          <Leftovers
            today={planner?.date ?? toLocalISODate(new Date())}
            planner={planner}
            onPlanner={(plan) => {
              setPlanner(plan);
              fetchDashboard(true);
            }}
            onChanged={refreshToday}
          />
          <h2 id="today-tasks-heading" className="sr-only">
            Today’s tasks
          </h2>
          <div className="bg-day-surface border border-day-line rounded-container overflow-hidden">
            {natural ? (
              <div className="p-3 sm:p-4 border-b border-day-line">
                <NaturalCapture
                  onAdded={refreshToday}
                  onSwitchMode={() => {
                    setNatural(false);
                    setTimeout(() => quickInputRef.current?.focus(), 0);
                  }}
                />
              </div>
            ) : (
            <form
              onSubmit={handleQuickAdd}
              onFocus={() => setQuickFocused(true)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setQuickFocused(false);
              }}
              className="p-3 sm:p-4 border-b border-day-line"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <label htmlFor="today-quick-add" className="sr-only">
                  Add a task for today
                </label>
                <input
                  ref={quickInputRef}
                  id="today-quick-add"
                  type="text"
                  placeholder="Add a task for today"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  aria-describedby={quickError ? 'today-quick-add-error' : undefined}
                  aria-invalid={quickError ? true : undefined}
                  className="w-full sm:flex-1 min-w-0 h-10 px-3 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
                />
                {/* No focus change on mousedown in this row: focusing a button here would show or
                    hide the priority control and move the buttons before the click lands.
                    Keyboard focus is unaffected. */}
                <div className="flex items-center gap-2" onMouseDown={(e) => e.preventDefault()}>
                  {showQuickPriority && (
                    <div className="flex flex-1 sm:flex-none items-center gap-2">
                      <span aria-hidden="true" className="text-day-sm text-day-muted">
                        Priority
                      </span>
                      <SegmentedControl
                        label="Priority"
                        options={PRIORITY_OPTIONS}
                        value={quickPriority}
                        onChange={setQuickPriority}
                        className="flex-1 sm:flex-none"
                      />
                    </div>
                  )}
                  <Button type="button" variant="ghost" onClick={() => setIsModalOpen(true)} className="shrink-0">
                    More options
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-pressed={false}
                    onClick={() => setNatural(true)}
                    className="shrink-0"
                  >
                    Type naturally
                  </Button>
                </div>
              </div>
              {quickError && (
                <p id="today-quick-add-error" role="alert" className="mt-2 text-day-sm text-day-danger">
                  {quickError}
                </p>
              )}
            </form>
            )}

            {tasks.length === 0 ? (
              <div className="py-10 px-6 text-center">
                <p className="text-day-md text-day-ink mb-4">Nothing planned for today.</p>
                <Button variant="secondary" onClick={() => quickInputRef.current?.focus()}>
                  Add a task
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-day-line">
                {tasks.map((task) => {
                  const key = occurrenceKey(task);
                  return (
                    <React.Fragment key={key}>
                      <TaskRow id={rowId(task)} task={task} onToggle={handleToggleTask} onEdit={setEditTask} onDelete={requestDelete} />
                      {promptKey === key && task.status === 'completed' && (
                        <ActualTimePrompt
                          task={task}
                          onClose={(saved) => {
                            setPromptKey(null);
                            if (saved !== null) refreshToday();
                          }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* 12-week habit grid */}
        <div className="xl:col-start-2 xl:row-start-1 bg-day-surface border border-day-line rounded-container p-5 self-start">
          <HabitGrid
            metrics={metrics}
            todayDone={doneCount}
            currentStreak={data.streak.current_streak}
            longestStreak={data.streak.longest_streak}
            error={metricsError}
          />
        </div>

        {/* Active goals */}
        <section
          aria-labelledby="goals-heading"
          className="xl:col-start-2 xl:row-start-2 bg-day-surface border border-day-line rounded-container p-5 self-start"
        >
          <h2 id="goals-heading" className="font-display text-day-md font-semibold text-day-ink mb-4">
            Goals in progress
          </h2>
          {goals.length === 0 ? (
            <div>
              <p className="text-day-sm text-day-muted">No active goals.</p>
              <a href="#goals" className={`${ghostLink} mt-2`}>
                Add a goal
              </a>
            </div>
          ) : (
            <>
              <ul className="space-y-5">
                {goals.map((goal) => {
                  const pct = Math.max(0, Math.min(100, Math.round(goal.progress)));
                  return (
                    <li key={goal.id}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-day-md text-day-ink min-w-0 break-words">{goal.title}</p>
                        <span className="text-day-sm text-day-muted tabular-nums shrink-0">{pct}%</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={goal.title}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="mt-2 h-1 rounded-full bg-day-line overflow-hidden"
                      >
                        <div className="h-full rounded-full bg-day-sun" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              {data.active_goals.length > MAX_GOALS && (
                <a href="#goals" className={`${ghostLink} mt-4`}>
                  See all goals
                </a>
              )}
            </>
          )}
        </section>
      </div>

      {/* More options: carries over whatever was typed in the quick-add row */}
      <TaskFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSaved={handleCreated}
        initial={{ title: quickTitle, priority: quickPriority, date: toLocalISODate(new Date()) }}
      />

      {/* Edit a task (its series, for a repeating day); also used by "Add estimates" */}
      <TaskFormModal
        isOpen={editTask !== null}
        onClose={() => setEditTask(null)}
        onSaved={refreshToday}
        task={editTask}
      />

      {deleteDialog}
    </div>
  );
};
