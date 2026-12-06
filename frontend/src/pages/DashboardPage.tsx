import React, { useEffect, useMemo, useRef, useState } from 'react';
import { analyticsService, dashboardService, goalService, taskService } from '../services/api';
import { DailyMetric, DashboardData, Goal, Priority, Task, TaskStatus } from '../types';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Modal } from '../components/common/Modal';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { TaskRow } from '../components/tasks/TaskRow';
import { DayArc } from '../components/today/DayArc';
import { HabitGrid } from '../components/today/HabitGrid';
import { formatLongDate, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';

const PRIORITY_OPTIONS: SegmentOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const STATUS_RANK: Record<TaskStatus, number> = { pending: 0, cancelled: 1, completed: 2 };
const MAX_GOALS = 4;

/** Pending first (high → low), then cancelled, completed at the bottom. */
const sortTasks = (tasks: Task[]) =>
  [...tasks].sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  );

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

const ghostLink =
  'inline-flex items-center h-10 px-4 -mx-4 rounded-control text-day-sm font-medium text-day-ink hover:bg-day-raised transition-colors';

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<DailyMetric[] | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  // Ticks shown before the server confirms, so the checkbox and counts react at once.
  const [statusOverrides, setStatusOverrides] = useState<Record<number, TaskStatus>>({});

  // Quick add
  const quickInputRef = useRef<HTMLInputElement>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  // "More options" modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<Priority>('medium');
  const [newCategory, setNewCategory] = useState('General');
  const [newDuration, setNewDuration] = useState('30');
  const [newGoalId, setNewGoalId] = useState('');
  const [availableGoals, setAvailableGoals] = useState<Goal[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchDashboard = async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
      const res = await dashboardService.get();
      setData(res.data);
      setStatusOverrides({});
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
  }, []);

  // Order comes from the server data, so a ticked row stays put while its checkbox fills.
  const tasks = useMemo(() => {
    const sorted = sortTasks(data?.today_tasks ?? []);
    return sorted.map((t) => (statusOverrides[t.id] ? { ...t, status: statusOverrides[t.id] } : t));
  }, [data, statusOverrides]);

  const doneCount = tasks.filter((t) => t.status === 'completed').length;
  const plannedCount = tasks.filter((t) => t.status !== 'cancelled').length;

  const handleToggleTask = async (task: Task) => {
    const next: TaskStatus = task.status === 'completed' ? 'pending' : 'completed';
    setStatusOverrides((prev) => ({ ...prev, [task.id]: next }));
    try {
      if (next === 'pending') {
        await taskService.uncomplete(task.id);
      } else {
        await taskService.complete(task.id);
      }
      setActionError(null);
      fetchDashboard(true);
    } catch (err: unknown) {
      setStatusOverrides((prev) => {
        const rest = { ...prev };
        delete rest[task.id];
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
      fetchDashboard(true);
    } catch (err: unknown) {
      setQuickError(getErrorMessage(err, 'Failed to add task.'));
    } finally {
      setQuickSubmitting(false);
    }
  };

  const openCreateModal = async () => {
    // Carry over whatever was typed in the quick-add row.
    setNewTitle(quickTitle);
    setNewPriority(quickPriority);
    setFormError(null);
    setIsModalOpen(true);
    try {
      const res = await goalService.list('active');
      setAvailableGoals(res.data);
    } catch (err: unknown) {
      setFormError(getErrorMessage(err, 'Failed to load goals.'));
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await taskService.create({
        title: newTitle.trim(),
        task_date: toLocalISODate(new Date()),
        priority: newPriority,
        category: newCategory.trim() || 'General',
        duration: newDuration ? parseInt(newDuration, 10) : undefined,
        goal_id: newGoalId ? parseInt(newGoalId, 10) : undefined,
      });
      setIsModalOpen(false);
      setNewTitle('');
      setQuickTitle('');
      fetchDashboard(true);
    } catch (err: unknown) {
      setFormError(getErrorMessage(err, 'Failed to create task.'));
    } finally {
      setSubmitting(false);
    }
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
          <DayArc done={doneCount} total={plannedCount} />
        </section>

        {/* Today's tasks */}
        <section aria-labelledby="today-tasks-heading" className="xl:col-start-1 xl:row-start-2">
          <h2 id="today-tasks-heading" className="sr-only">
            Today’s tasks
          </h2>
          <div className="bg-day-surface border border-day-line rounded-container overflow-hidden">
            <form onSubmit={handleQuickAdd} className="p-3 sm:p-4 border-b border-day-line">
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
                <div className="flex items-center gap-2">
                  <SegmentedControl
                    label="Priority"
                    options={PRIORITY_OPTIONS}
                    value={quickPriority}
                    onChange={setQuickPriority}
                    className="flex-1 sm:flex-none"
                  />
                  <Button type="button" variant="ghost" onClick={openCreateModal} className="shrink-0">
                    More options
                  </Button>
                </div>
              </div>
              {quickError && (
                <p id="today-quick-add-error" role="alert" className="mt-2 text-day-sm text-day-danger">
                  {quickError}
                </p>
              )}
            </form>

            {tasks.length === 0 ? (
              <div className="py-10 px-6 text-center">
                <p className="text-day-md text-day-ink mb-4">Nothing planned for today.</p>
                <Button variant="secondary" onClick={() => quickInputRef.current?.focus()}>
                  Add a task
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-day-line">
                {tasks.map((task) => (
                  <TaskRow key={task.id} task={task} onToggle={handleToggleTask} />
                ))}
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

      {/* More options */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="New task for today">
        <form onSubmit={handleCreateTask} className="space-y-4">
          <Input
            label="Title"
            placeholder="e.g. Complete chapter 3 review"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
            autoFocus
          />

          <div>
            {/* Visible caption; the radiogroup carries its own aria-label */}
            <span aria-hidden="true" className="block text-day-sm font-medium text-day-muted mb-1.5">
              Priority
            </span>
            <SegmentedControl
              label="Priority"
              options={PRIORITY_OPTIONS}
              value={newPriority}
              onChange={setNewPriority}
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Category"
              placeholder="Study, Work, Health"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            />
            <Input
              label="Duration in minutes"
              type="number"
              min="5"
              max="1440"
              inputMode="numeric"
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
            />
          </div>

          <Select label="Goal (optional)" value={newGoalId} onChange={(e) => setNewGoalId(e.target.value)}>
            <option value="">None</option>
            {availableGoals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </Select>

          {formError && <ErrorBanner>{formError}</ErrorBanner>}

          <div className="flex justify-end gap-2 pt-4 border-t border-day-line">
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              Save task
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
