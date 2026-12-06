import React, { useEffect, useId, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { taskService, goalService } from '../services/api';
import { Task, Goal, Priority, TaskUpdatePayload } from '../types';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { Modal } from '../components/common/Modal';
import { TaskRow } from '../components/tasks/TaskRow';
import { addDaysISO, formatShortDate, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';

type StatusFilter = '' | 'pending' | 'completed' | 'cancelled';

const STATUS_OPTIONS: SegmentOption<StatusFilter>[] = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'To do' },
  { value: 'completed', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
];

const PRIORITY_OPTIONS: SegmentOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface TaskGroup {
  key: string;
  label: string;
  overdue?: boolean;
  tasks: Task[];
}

/** Overdue (pending, before today) first; then today and upcoming days in order; then past days, newest first. */
function groupTasks(tasks: Task[], today: string): TaskGroup[] {
  const overdue: Task[] = [];
  const byDate = new Map<string, Task[]>();
  for (const t of tasks) {
    if (t.status === 'pending' && t.task_date < today) {
      overdue.push(t);
      continue;
    }
    const list = byDate.get(t.task_date) ?? [];
    list.push(t);
    byDate.set(t.task_date, list);
  }

  const dates = Array.from(byDate.keys());
  const upcoming = dates.filter((d) => d >= today).sort();
  const past = dates.filter((d) => d < today).sort().reverse();

  const tomorrow = addDaysISO(today, 1);
  const yesterday = addDaysISO(today, -1);
  const thisYear = today.slice(0, 4);
  const label = (d: string) => {
    if (d === today) return 'Today';
    if (d === tomorrow) return 'Tomorrow';
    if (d === yesterday) return 'Yesterday';
    const short = formatShortDate(d);
    return d.startsWith(thisYear) ? short : `${short} ${d.slice(0, 4)}`;
  };

  const groups: TaskGroup[] = [];
  if (overdue.length > 0) {
    overdue.sort((a, b) => a.task_date.localeCompare(b.task_date));
    groups.push({ key: 'overdue', label: 'Overdue', overdue: true, tasks: overdue });
  }
  for (const d of [...upcoming, ...past]) {
    groups.push({ key: d, label: label(d), tasks: byDate.get(d)! });
  }
  return groups;
}

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

export const TasksPage: React.FC = () => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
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

  // Modal State (Create / Edit)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // Form Fields
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(() => toLocalISODate(new Date()));
  const [formDueDate, setFormDueDate] = useState('');
  const [formPriority, setFormPriority] = useState<Priority>('medium');
  const [formCategory, setFormCategory] = useState('General');
  const [formDuration, setFormDuration] = useState('30');
  const [formGoalId, setFormGoalId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const categoryListId = useId();
  const descriptionId = useId();

  const fetchTasks = async () => {
    try {
      setLoading(true);
      const res = await taskService.list({
        search: searchTerm || undefined,
        status: statusFilter || undefined,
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

  const fetchGoals = async () => {
    try {
      const res = await goalService.list('active');
      setGoals(res.data);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load goals.'));
    }
  };

  useEffect(() => {
    fetchGoals();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchTasks();
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm, statusFilter, priorityFilter, categoryFilter]);

  const today = toLocalISODate(new Date());
  const groups = useMemo(() => groupTasks(tasks, today), [tasks, today]);

  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
  };

  const handleOpenCreate = () => {
    setEditingTask(null);
    setFormTitle('');
    setFormDescription('');
    setFormDate(toLocalISODate(new Date()));
    setFormDueDate('');
    setFormPriority('medium');
    setFormCategory('General');
    setFormDuration('30');
    setFormGoalId('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (task: Task) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDescription(task.description || '');
    setFormDate(task.task_date);
    setFormDueDate(task.due_date || '');
    setFormPriority(task.priority);
    setFormCategory(task.category ? capitalize(task.category) : '');
    setFormDuration(task.duration ? task.duration.toString() : '');
    setFormGoalId(task.goal_id ? task.goal_id.toString() : '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleToggleTask = async (task: Task) => {
    try {
      if (task.status === 'completed') {
        await taskService.uncomplete(task.id);
      } else {
        await taskService.complete(task.id);
      }
      fetchTasks();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update task.'));
    }
  };

  const handleDeleteTask = async (task: Task) => {
    if (!window.confirm(`Delete "${task.title}"?`)) return;
    try {
      await taskService.delete(task.id);
      fetchTasks();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to delete task.'));
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;
    setSubmitting(true);
    setFormError(null);

    try {
      const payload: TaskUpdatePayload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        task_date: formDate,
        due_date: formDueDate || null,
        priority: formPriority,
        category: formCategory.trim() || 'General',
        duration: formDuration ? parseInt(formDuration, 10) : null,
        goal_id: formGoalId ? parseInt(formGoalId, 10) : null,
      };

      if (editingTask) {
        await taskService.update(editingTask.id, payload);
      } else {
        await taskService.create(payload);
      }
      setIsModalOpen(false);
      fetchTasks();
    } catch (err: unknown) {
      setFormError(getErrorMessage(err, 'Failed to save task.'));
    } finally {
      setSubmitting(false);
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
      ) : tasks.length === 0 ? (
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
                  {group.tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={handleToggleTask}
                      onEdit={handleOpenEdit}
                      onDelete={handleDeleteTask}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingTask ? 'Edit task' : 'New task'}
      >
        <form onSubmit={handleSubmitForm} className="space-y-4">
          <Input
            label="Title"
            placeholder="e.g. Finalize project report"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            required
            autoFocus
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Date"
              type="date"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              required
            />
            <div>
              {/* Visible caption; the radiogroup carries its own aria-label */}
              <span aria-hidden="true" className="block text-day-sm font-medium text-day-muted mb-1.5">
                Priority
              </span>
              <SegmentedControl
                label="Priority"
                options={PRIORITY_OPTIONS}
                value={formPriority}
                onChange={setFormPriority}
                className="w-full"
              />
            </div>

            <div>
              <Input
                label="Category"
                placeholder="Work, Study, Personal"
                list={categoryListId}
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
              />
              <datalist id={categoryListId}>
                {knownCategories.map((c) => (
                  <option key={c} value={capitalize(c)} />
                ))}
              </datalist>
            </div>
            <Input
              label="Duration in minutes"
              type="number"
              min="1"
              max="1440"
              inputMode="numeric"
              value={formDuration}
              onChange={(e) => setFormDuration(e.target.value)}
            />

            <Input
              label="Due date"
              type="date"
              value={formDueDate}
              onChange={(e) => setFormDueDate(e.target.value)}
            />
            <Select label="Goal (optional)" value={formGoalId} onChange={(e) => setFormGoalId(e.target.value)}>
              <option value="">None</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor={descriptionId} className="block text-day-sm font-medium text-day-muted mb-1.5">
              Description
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              className="w-full px-3 py-2 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
              placeholder="Notes or subtasks"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
            />
          </div>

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
