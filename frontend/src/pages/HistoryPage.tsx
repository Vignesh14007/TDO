import React, { useEffect, useMemo, useRef, useState } from 'react';
import { historyService, taskService } from '../services/api';
import { HistoryPeriod, HistorySummary, TaskOccurrence } from '../types';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { TaskRow } from '../components/tasks/TaskRow';
import { useDeleteTask } from '../components/tasks/useDeleteTask';
import { addDaysISO, relativeDayLabel, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';
import { completionDate, occurrenceKey } from '../utils/recurrence';

const PAGE_SIZE = 200;

type Period = HistoryPeriod | 'custom';
type StatusFilter = '' | 'completed' | 'pending' | 'cancelled';

const PERIOD_OPTIONS: SegmentOption<Period>[] = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This week' },
  { value: 'this_month', label: 'This month' },
  { value: 'all', label: 'All time' },
];

const STATUS_OPTIONS: SegmentOption<StatusFilter>[] = [
  { value: '', label: 'All' },
  { value: 'completed', label: 'Done' },
  { value: 'pending', label: 'To do' },
  { value: 'cancelled', label: 'Cancelled' },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const formatMinutes = (mins: number) => {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
};

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

/** "<number> <label>" with the number in Bricolage. */
const Stat: React.FC<{ value: string | number; label: string }> = ({ value, label }) => (
  <li className="whitespace-nowrap">
    <span className="font-display font-semibold tabular-nums">{value}</span> {label}
  </li>
);

export const HistoryPage: React.FC = () => {
  const today = toLocalISODate(new Date());

  const [period, setPeriod] = useState<Period>('this_month');
  const [from, setFrom] = useState(() => addDaysISO(today, -6));
  const [to, setTo] = useState(today);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [tasks, setTasks] = useState<TaskOccurrence[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Deleting reloads from the first page so counts and the summary stay right.
  const { requestDelete, dialog: deleteDialog } = useDeleteTask(() => fetchFirstPage(), setError);
  const [knownCategories, setKnownCategories] = useState<string[]>([]);

  // Ignore responses from queries that have since changed.
  const requestId = useRef(0);

  const rangeInvalid = period === 'custom' && Boolean(from && to && to < from);

  const query = useMemo(() => {
    const base = { status: statusFilter || undefined, category: categoryFilter || undefined };
    if (period === 'custom') {
      return { ...base, start_date: from || undefined, end_date: to || undefined };
    }
    return { ...base, period };
  }, [period, from, to, statusFilter, categoryFilter]);

  const rememberCategories = (list: TaskOccurrence[]) =>
    setKnownCategories((prev) => {
      const next = new Set(prev);
      list.forEach((t) => t.category && next.add(t.category.toLowerCase()));
      return next.size === prev.length ? prev : Array.from(next).sort();
    });

  const fetchFirstPage = async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const res = await historyService.get({ ...query, limit: PAGE_SIZE, offset: 0 });
      if (id !== requestId.current) return;
      setSummary(res.data.summary);
      setTasks(res.data.tasks);
      setHasMore(res.data.tasks.length === PAGE_SIZE);
      rememberCategories(res.data.tasks);
      setError(null);
    } catch (err: unknown) {
      if (id !== requestId.current) return;
      setError(getErrorMessage(err, 'Failed to load history.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  const loadMore = async () => {
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const res = await historyService.get({ ...query, limit: PAGE_SIZE, offset: tasks.length });
      if (id !== requestId.current) return;
      setTasks((prev) => [...prev, ...res.data.tasks]);
      setHasMore(res.data.tasks.length === PAGE_SIZE);
      rememberCategories(res.data.tasks);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load more tasks.'));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (rangeInvalid) return;
    fetchFirstPage();
  }, [query, rangeInvalid]);

  // After a tick: update that row in place, then refresh only the summary so loaded pages stay put.
  const handleToggleTask = async (task: TaskOccurrence) => {
    const key = occurrenceKey(task);
    const date = completionDate(task);
    try {
      const res =
        task.status === 'completed'
          ? await taskService.uncomplete(task.id, date)
          : await taskService.complete(task.id, date);
      // A repeating task answers with its series, so its day's status is set here.
      const updated: TaskOccurrence = task.is_recurring
        ? {
            ...task,
            status: task.status === 'completed' ? 'pending' : 'completed',
            completed_at: task.status === 'completed' ? null : new Date().toISOString(),
          }
        : { ...task, ...res.data };
      setTasks((prev) => prev.map((t) => (occurrenceKey(t) === key ? updated : t)));
      const sum = await historyService.get({ ...query, limit: 1, offset: 0 });
      setSummary(sum.data.summary);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update task.'));
    }
  };

  const groups = useMemo(() => {
    const out: { date: string; tasks: TaskOccurrence[] }[] = [];
    for (const t of tasks) {
      const last = out[out.length - 1];
      if (last && last.date === t.occurrence_date) last.tasks.push(t);
      else out.push({ date: t.occurrence_date, tasks: [t] });
    }
    return out;
  }, [tasks]);

  const showAllTime = () => {
    setPeriod('all');
  };

  return (
    <div className="space-y-6 w-full">
      <h1 className="font-display text-day-2xl font-semibold text-day-ink">History</h1>

      {/* Period */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="-mx-4 px-4 overflow-x-auto max-w-[100vw] sm:mx-0 sm:px-0 sm:overflow-visible">
            <SegmentedControl label="Period" options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
          </div>
          <Button
            variant={period === 'custom' ? 'primary' : 'secondary'}
            aria-pressed={period === 'custom'}
            aria-controls={period === 'custom' ? 'history-custom-range' : undefined}
            onClick={() => setPeriod(period === 'custom' ? 'this_month' : 'custom')}
          >
            Custom range
          </Button>
        </div>

        {period === 'custom' && (
          <div id="history-custom-range" className="flex flex-wrap items-start gap-3">
            <div className="w-[calc(50%-6px)] sm:w-44">
              <Input
                label="From"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="w-[calc(50%-6px)] sm:w-44">
              <Input
                label="To"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
                error={rangeInvalid ? 'To must be on or after From.' : undefined}
              />
            </div>
          </div>
        )}
      </div>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {/* Summary: one sentence-like row, not stat cards */}
      {summary && (
        <ul aria-label="Summary" className="flex flex-wrap gap-x-6 gap-y-1 text-day-md text-day-ink">
          <Stat value={summary.total_tasks} label={summary.total_tasks === 1 ? 'task' : 'tasks'} />
          <Stat value={summary.completed_tasks} label="done" />
          <Stat value={summary.pending_tasks} label="to do" />
          <Stat value={summary.cancelled_tasks} label="cancelled" />
          <Stat value={formatMinutes(summary.total_duration_minutes)} label="of focused time" />
        </ul>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          label="Status"
          options={STATUS_OPTIONS}
          value={statusFilter}
          onChange={setStatusFilter}
          className="w-full sm:w-auto"
        />
        <Select
          label="Category"
          hideLabel
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          wrapperClassName="w-full sm:w-48"
        >
          <option value="">Any category</option>
          {knownCategories.map((c) => (
            <option key={c} value={c}>
              {capitalize(c)}
            </option>
          ))}
        </Select>
      </div>

      {/* Log */}
      {loading && tasks.length === 0 ? (
        <p className="py-10 text-center text-day-sm text-day-muted">Loading history…</p>
      ) : tasks.length === 0 ? (
        <div className="py-12 px-6 text-center bg-day-surface border border-day-line rounded-container">
          <p className="text-day-md text-day-ink">No tasks in this period.</p>
          {period !== 'all' && (
            <Button variant="ghost" className="mt-3" onClick={showAllTime}>
              Show all time
            </Button>
          )}
        </div>
      ) : (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading || undefined}>
          {groups.map((group) => {
            const headingId = `history-${group.date}`;
            return (
              <section key={group.date} aria-labelledby={headingId}>
                <h2 id={headingId} className="font-display text-day-md font-semibold text-day-ink mb-2 px-1">
                  {relativeDayLabel(group.date, today)}
                </h2>
                <ul className="bg-day-surface border border-day-line rounded-container overflow-hidden divide-y divide-day-line">
                  {group.tasks.map((task) => (
                    <TaskRow key={occurrenceKey(task)} task={task} onToggle={handleToggleTask} onDelete={requestDelete} />
                  ))}
                </ul>
              </section>
            );
          })}

          {hasMore && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={loadMore} isLoading={loadingMore}>
                Load more
              </Button>
            </div>
          )}
        </div>
      )}

      {deleteDialog}
    </div>
  );
};
