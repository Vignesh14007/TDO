import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { taskService } from '../services/api';
import { TaskOccurrence } from '../types';
import { Button } from '../components/common/Button';
import { Select } from '../components/common/Select';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { Modal } from '../components/common/Modal';
import { TaskRow } from '../components/tasks/TaskRow';
import { TaskFormModal } from '../components/tasks/TaskFormModal';
import { formatShortDate, relativeDayLabel, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';
import { completionDate, occurrenceKey } from '../utils/recurrence';

type StatusFilter = '' | 'pending' | 'completed' | 'cancelled';

const STATUS_OPTIONS: SegmentOption<StatusFilter>[] = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'To do' },
  { value: 'completed', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface TaskGroup {
  key: string;
  label: string;
  overdue?: boolean;
  /** The Repeating group: one row per repeating task, no checkbox. */
  series?: boolean;
  tasks: TaskOccurrence[];
}

/** "Today", else "Tue 8 Dec". */
const nextDayLabel = (iso: string, today: string) => (iso === today ? 'Today' : formatShortDate(iso));

/**
 * Overdue (one-off, pending, before today) first; then Repeating (each repeating task once,
 * by its next day); then today and upcoming days in order; then past days, newest first.
 * Repeating tasks never land in the date groups or in Overdue: they're ticked per day on Today and Calendar.
 */
function groupTasks(tasks: TaskOccurrence[], today: string, status: StatusFilter): TaskGroup[] {
  const overdue: TaskOccurrence[] = [];
  const seriesNext = new Map<number, TaskOccurrence>(); // id -> its earliest upcoming occurrence
  const byDate = new Map<string, TaskOccurrence[]>();
  for (const t of tasks) {
    if (t.is_recurring) {
      const seen = seriesNext.get(t.id);
      if (t.occurrence_date >= today && (!seen || t.occurrence_date < seen.occurrence_date)) seriesNext.set(t.id, t);
      continue;
    }
    // The status filter applies to one-off tasks only.
    if (status && t.status !== status) continue;
    if (t.status === 'pending' && t.occurrence_date < today) {
      overdue.push(t);
      continue;
    }
    const list = byDate.get(t.occurrence_date) ?? [];
    list.push(t);
    byDate.set(t.occurrence_date, list);
  }

  const dates = Array.from(byDate.keys());
  const upcoming = dates.filter((d) => d >= today).sort();
  const past = dates.filter((d) => d < today).sort().reverse();

  const groups: TaskGroup[] = [];
  if (overdue.length > 0) {
    overdue.sort((a, b) => a.occurrence_date.localeCompare(b.occurrence_date));
    groups.push({ key: 'overdue', label: 'Overdue', overdue: true, tasks: overdue });
  }
  if (seriesNext.size > 0) {
    const series = Array.from(seriesNext.values()).sort(
      (a, b) => a.occurrence_date.localeCompare(b.occurrence_date) || a.title.localeCompare(b.title)
    );
    groups.push({ key: 'repeating', label: 'Repeating', series: true, tasks: series });
  }
  for (const d of [...upcoming, ...past]) {
    groups.push({ key: d, label: relativeDayLabel(d, today), tasks: byDate.get(d)! });
  }
  return groups;
}

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

export const TasksPage: React.FC = () => {
  const [tasks, setTasks] = useState<TaskOccurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every category seen this session, so the select doesn't shrink to the one being filtered.
  const [knownCategories, setKnownCategories] = useState<string[]>([]);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const hasFilters = Boolean(searchTerm || statusFilter || priorityFilter || categoryFilter);

  // Create / edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskOccurrence | null>(null);

  // Delete confirmation for repeating tasks
  const [deletingTask, setDeletingTask] = useState<TaskOccurrence | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTasks = async () => {
    try {
      setLoading(true);
      // Status is filtered here, not on the server: it doesn't apply to the Repeating group.
      const res = await taskService.list({
        search: searchTerm || undefined,
        priority: priorityFilter || undefined,
        category: categoryFilter || undefined,
      });
      setTasks(res.data);
      setKnownCategories((prev) => {
        const next = new Set(prev);
        res.data.forEach((t) => t.category && next.add(t.category.toLowerCase()));
        return next.size === prev.length ? prev : Array.from(next).sort();
      });
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load tasks.'));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchTasks();
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm, priorityFilter, categoryFilter]);

  const today = toLocalISODate(new Date());
  const groups = useMemo(() => groupTasks(tasks, today, statusFilter), [tasks, today, statusFilter]);

  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
  };

  const handleOpenCreate = () => {
    setEditingTask(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (task: TaskOccurrence) => {
    setEditingTask(task);
    setIsModalOpen(true);
  };

  const handleToggleTask = async (task: TaskOccurrence) => {
    try {
      if (task.status === 'completed') {
        await taskService.uncomplete(task.id, completionDate(task));
      } else {
        await taskService.complete(task.id, completionDate(task));
      }
      fetchTasks();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update task.'));
    }
  };

  const handleDeleteTask = async (task: TaskOccurrence) => {
    if (task.recurrence !== 'none') {
      setDeletingTask(task);
      return;
    }
    if (!window.confirm(`Delete "${task.title}"?`)) return;
    try {
      await taskService.delete(task.id);
      fetchTasks();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to delete task.'));
    }
  };

  const confirmDeleteSeries = async () => {
    if (!deletingTask) return;
    setDeleting(true);
    try {
      await taskService.delete(deletingTask.id);
      setDeletingTask(null);
      fetchTasks();
    } catch (err: unknown) {
      setDeletingTask(null);
      setError(getErrorMessage(err, 'Failed to delete task.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-day-2xl font-semibold text-day-ink">Tasks</h1>
        <Button onClick={handleOpenCreate}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          New task
        </Button>
      </div>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {/* Filters: straight on the ground, no container */}
      <div role="search" aria-label="Filter tasks" className="flex flex-wrap items-center gap-3">
        <div className="relative basis-full xl:basis-0 xl:flex-1 xl:min-w-[200px]">
          <label htmlFor="task-search" className="sr-only">
            Search tasks
          </label>
          <Search
            className="w-4 h-4 text-day-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="task-search"
            type="search"
            placeholder="Search tasks"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-10 pl-9 pr-3 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-ground"
          />
        </div>

        <SegmentedControl
          label="Status"
          options={STATUS_OPTIONS}
          value={statusFilter}
          onChange={setStatusFilter}
          className="w-full sm:w-auto"
        />

        <Select
          label="Priority"
          hideLabel
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          wrapperClassName="flex-1 min-w-[140px] sm:flex-none sm:w-40"
        >
          <option value="">Any priority</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </Select>

        <Select
          label="Category"
          hideLabel
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          wrapperClassName="flex-1 min-w-[140px] sm:flex-none sm:w-44"
        >
          <option value="">Any category</option>
          {knownCategories.map((c) => (
            <option key={c} value={c}>
              {capitalize(c)}
            </option>
          ))}
        </Select>

        {hasFilters && (
          <Button variant="ghost" onClick={clearFilters}>
            Clear
          </Button>
        )}
      </div>

      {/* Task list, grouped by date */}
      {!hasLoaded && loading ? (
        <p className="py-10 text-center text-day-sm text-day-muted">Loading tasks…</p>
      ) : groups.length === 0 ? (
        <div className="py-12 px-6 text-center bg-day-surface border border-day-line rounded-container">
          {hasFilters ? (
            <>
              <p className="text-day-md text-day-ink mb-4">No tasks match these filters.</p>
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <p className="text-day-md text-day-ink mb-4">No tasks yet. Plan your first one.</p>
              <Button onClick={handleOpenCreate}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                New task
              </Button>
            </>
          )}
        </div>
      ) : (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading || undefined}>
          {groups.map((group) => {
            const headingId = `group-${group.key}`;
            return (
              <section key={group.key} aria-labelledby={headingId}>
                <h2
                  id={headingId}
                  className={`font-display text-day-md font-semibold mb-2 px-1 flex items-baseline gap-2 ${
                    group.overdue ? 'text-day-danger' : 'text-day-ink'
                  }`}
                >
                  {group.label}
                  {group.overdue && (
                    <span className="font-sans text-day-sm font-medium">
                      {group.tasks.length}
                      <span className="sr-only"> tasks</span>
                    </span>
                  )}
                </h2>
                <ul className="bg-day-surface border border-day-line rounded-container overflow-hidden divide-y divide-day-line">
                  {group.tasks.map((task) =>
                    group.series ? (
                      <TaskRow
                        key={task.id}
                        task={task}
                        nextLabel={nextDayLabel(task.occurrence_date, today)}
                        onEdit={handleOpenEdit}
                        onDelete={handleDeleteTask}
                      />
                    ) : (
                      <TaskRow
                        key={occurrenceKey(task)}
                        task={task}
                        onToggle={handleToggleTask}
                        onEdit={handleOpenEdit}
                        onDelete={handleDeleteTask}
                      />
                    )
                  )}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <TaskFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSaved={fetchTasks}
        task={editingTask}
        categories={knownCategories}
      />

      <Modal isOpen={deletingTask !== null} onClose={() => setDeletingTask(null)} title="Delete this repeating task?">
        <p className="text-day-md text-day-ink">All its days and their history will be removed.</p>
        <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-day-line">
          <Button variant="secondary" onClick={() => setDeletingTask(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirmDeleteSeries} isLoading={deleting}>
            Delete task
          </Button>
        </div>
      </Modal>
    </div>
  );
};
