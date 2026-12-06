import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { goalService, taskService } from '../services/api';
import { Goal, GoalStatus, GoalUpdatePayload, TaskOccurrence, TaskSeries } from '../types';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Modal } from '../components/common/Modal';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { StatusBadge } from '../components/common/StatusBadge';
import { daysBetweenISO, formatDayMonth, toLocalISODate } from '../utils/date';
import { getErrorMessage } from '../utils/errors';

type Filter = GoalStatus | 'all';

const FILTER_EMPTY: Record<Filter, string> = {
  active: 'No active goals.',
  completed: 'No completed goals yet.',
  archived: 'No archived goals.',
  all: 'No goals yet.',
};

const STATUS_OPTIONS: SegmentOption<GoalStatus>[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

const dateRange = (goal: Goal) => {
  const { start_date: s, end_date: e } = goal;
  if (s && e) return `${formatDayMonth(s)} – ${formatDayMonth(e)}`;
  if (e) return `Until ${formatDayMonth(e)}`;
  if (s) return `From ${formatDayMonth(s)}, no end date`;
  return 'No end date';
};

/* ---------- Progress popover ---------- */

interface ProgressPopoverProps {
  goal: Goal;
  onSave: (value: number) => Promise<void>;
  onClose: () => void;
}

const ProgressPopover: React.FC<ProgressPopoverProps> = ({ goal, onSave, onClose }) => {
  const [value, setValue] = useState(() => Math.round(clampPct(goal.progress) / 5) * 5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const sliderId = useId();

  // Latest onClose without re-running the mount effect (which would steal focus back to the slider).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    sliderRef.current?.focus();
    const onPointer = (e: MouseEvent) => {
      // Clicks on the trigger are handled by the trigger itself (it toggles).
      const target = e.target as Node;
      if (ref.current?.contains(target) || ref.current?.parentElement?.contains(target)) return;
      onCloseRef.current();
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update progress.'));
      setSaving(false);
    }
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Update progress for ${goal.title}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className="absolute right-0 top-full mt-2 z-30 w-72 max-w-[calc(100vw-2rem)] p-4 bg-day-surface border border-day-line rounded-container shadow-modal"
    >
      <div className="flex items-baseline justify-between mb-2">
        <label htmlFor={sliderId} className="text-day-sm font-medium text-day-muted">
          Progress
        </label>
        <output htmlFor={sliderId} className="font-display text-day-lg font-semibold text-day-ink tabular-nums">
          {value}%
        </output>
      </div>
      <input
        ref={sliderRef}
        id={sliderId}
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
        }}
        className="w-full h-11 accent-day-sun cursor-pointer"
      />
      {error && <p className="mt-1 text-day-sm text-day-danger">{error}</p>}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} isLoading={saving}>
          Save
        </Button>
      </div>
    </div>
  );
};

/* ---------- Goal row ---------- */

interface LinkedCounts {
  done: number;
  total: number;
  repeating: number;
}

/** "3 of 5 tasks done, 1 repeating"; "2 repeating tasks" when there are no one-off tasks. */
const linkedLabel = ({ done, total, repeating }: LinkedCounts): string => {
  if (total === 0) return `${repeating} repeating ${repeating === 1 ? 'task' : 'tasks'}`;
  const base = `${done} of ${total} ${total === 1 ? 'task' : 'tasks'} done`;
  return repeating > 0 ? `${base}, ${repeating} repeating` : base;
};

interface GoalRowProps {
  goal: Goal;
  /** One-off tasks done of total, plus repeating tasks counted once each. */
  linked?: LinkedCounts;
  today: string;
  editingProgress: boolean;
  onOpenProgress: () => void;
  onCloseProgress: () => void;
  onSaveProgress: (value: number) => Promise<void>;
  onEdit: () => void;
  onDelete: () => void;
}

const GoalRow: React.FC<GoalRowProps> = ({
  goal,
  linked,
  today,
  editingProgress,
  onOpenProgress,
  onCloseProgress,
  onSaveProgress,
  onEdit,
  onDelete,
}) => {
  const pct = clampPct(goal.progress);
  const archived = goal.status === 'archived';
  const completed = goal.status === 'completed';
  const overdueDays = goal.status === 'active' && goal.end_date ? daysBetweenISO(goal.end_date, today) : 0;
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeProgress = () => {
    onCloseProgress();
    triggerRef.current?.focus();
  };

  return (
    <li className="group relative px-5 py-4 transition-colors hover:bg-day-raised/60 first:rounded-t-container last:rounded-b-container">
      <div className="flex items-center justify-between gap-3">
        <h2
          className={`min-w-0 break-words font-display text-day-lg font-semibold ${archived ? 'text-day-muted' : 'text-day-ink'}`}
        >
          {goal.title}
        </h2>

        <div className="shrink-0 flex items-center gap-1">
          {completed ? (
            <StatusBadge value="completed" />
          ) : (
            <div className="relative">
              <button
                ref={triggerRef}
                type="button"
                onClick={() => (editingProgress ? closeProgress() : onOpenProgress())}
                aria-haspopup="dialog"
                aria-expanded={editingProgress}
                aria-label={`Progress ${pct}%. Change progress`}
                className={`h-9 px-2 rounded-control text-day-md font-medium tabular-nums transition-colors hover:bg-day-raised ${
                  archived ? 'text-day-muted' : 'text-day-ink'
                }`}
              >
                {pct}%
              </button>
              {editingProgress && (
                <ProgressPopover
                  goal={goal}
                  onSave={async (value) => {
                    await onSaveProgress(value);
                    triggerRef.current?.focus();
                  }}
                  onClose={closeProgress}
                />
              )}
            </div>
          )}

          <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${goal.title}`}
              className="w-9 h-9 inline-flex items-center justify-center rounded-control text-day-muted hover:text-day-ink hover:bg-day-raised transition-colors"
            >
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete ${goal.title}`}
              className="w-9 h-9 inline-flex items-center justify-center rounded-control text-day-muted hover:text-day-danger hover:bg-day-raised transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label={`${goal.title} progress`}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-2 h-1.5 rounded-full bg-day-line overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${archived ? 'bg-day-muted' : 'bg-day-sun'}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-day-sm text-day-muted">
        <span>{dateRange(goal)}</span>
        {linked && (linked.total > 0 || linked.repeating > 0) && <span>{linkedLabel(linked)}</span>}
        {overdueDays > 0 && (
          <span className="text-day-danger">
            {overdueDays === 1 ? 'Ended yesterday' : `Ended ${overdueDays} days ago`}
          </span>
        )}
      </div>

      {goal.description && (
        <p className="mt-1 text-day-sm text-day-muted line-clamp-2 break-words">{goal.description}</p>
      )}
    </li>
  );
};

/* ---------- Page ---------- */

export const GoalsPage: React.FC = () => {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [tasks, setTasks] = useState<TaskOccurrence[]>([]);
  const [series, setSeries] = useState<TaskSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('active');
  const [progressGoalId, setProgressGoalId] = useState<number | null>(null);

  // Create / edit modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [formStatus, setFormStatus] = useState<GoalStatus>('active');
  const [formProgress, setFormProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const descriptionId = useId();
  const progressId = useId();

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // All goals at once: the filter and its counts are worked out here.
  const fetchGoals = async () => {
    try {
      const res = await goalService.list();
      setGoals(res.data);
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load goals.'));
    } finally {
      setLoading(false);
    }
  };

  // Linked-task counts, best effort: a failure here just hides them.
  // One-off tasks come from the list; repeating tasks from /tasks/series, once each
  // (the list holds a repeating task once per upcoming day).
  const fetchTasks = async () => {
    try {
      const [res, seriesRes] = await Promise.all([taskService.list({ limit: 500 }), taskService.series()]);
      setTasks(res.data.filter((t) => !t.is_recurring));
      setSeries(seriesRes.data);
    } catch {
      setTasks([]);
      setSeries([]);
    }
  };

  useEffect(() => {
    fetchGoals();
    fetchTasks();
  }, []);

  const today = toLocalISODate(new Date());

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { active: 0, completed: 0, archived: 0, all: goals.length };
    goals.forEach((g) => (c[g.status] += 1));
    return c;
  }, [goals]);

  const linkedByGoal = useMemo(() => {
    const map = new Map<number, LinkedCounts>();
    const entry = (goalId: number) => map.get(goalId) ?? { done: 0, total: 0, repeating: 0 };
    tasks.forEach((t) => {
      if (t.goal_id == null) return;
      const e = entry(t.goal_id);
      e.total += 1;
      if (t.status === 'completed') e.done += 1;
      map.set(t.goal_id, e);
    });
    series.forEach((s) => {
      if (s.goal_id == null) return;
      const e = entry(s.goal_id);
      e.repeating += 1;
      map.set(s.goal_id, e);
    });
    return map;
  }, [tasks, series]);

  const visibleGoals = filter === 'all' ? goals : goals.filter((g) => g.status === filter);

  const filterOptions: SegmentOption<Filter>[] = (
    [
      ['active', 'Active'],
      ['completed', 'Completed'],
      ['archived', 'Archived'],
      ['all', 'All'],
    ] as [Filter, string][]
  ).map(([value, text]) => ({
    value,
    label: (
      <>
        {text} <span className="opacity-70 tabular-nums">{counts[value]}</span>
      </>
    ),
  }));

  const handleOpenCreate = () => {
    setEditingGoal(null);
    setFormTitle('');
    setFormDescription('');
    setFormStartDate(today);
    setFormEndDate('');
    setFormStatus('active');
    setFormProgress(0);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (goal: Goal) => {
    setProgressGoalId(null);
    setEditingGoal(goal);
    setFormTitle(goal.title);
    setFormDescription(goal.description || '');
    setFormStartDate(goal.start_date || '');
    setFormEndDate(goal.end_date || '');
    setFormStatus(goal.status);
    setFormProgress(clampPct(goal.progress));
    setFormError(null);
    setIsModalOpen(true);
  };

  const endBeforeStart = Boolean(formStartDate && formEndDate && formEndDate < formStartDate);

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || endBeforeStart) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: GoalUpdatePayload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        start_date: formStartDate || null,
        end_date: formEndDate || null,
        status: formStatus,
        progress: formProgress,
      };
      if (editingGoal) {
        await goalService.update(editingGoal.id, payload);
      } else {
        await goalService.create(payload);
      }
      setIsModalOpen(false);
      fetchGoals();
    } catch (err: unknown) {
      setFormError(getErrorMessage(err, 'Failed to save goal.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProgress = async (goal: Goal, value: number) => {
    // Errors propagate to the popover, which shows them inline.
    const res = await goalService.update(goal.id, { progress: value });
    setGoals((prev) => prev.map((g) => (g.id === goal.id ? res.data : g)));
    setProgressGoalId(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await goalService.delete(deleteTarget.id);
      setDeleteTarget(null);
      fetchGoals();
      fetchTasks();
    } catch (err: unknown) {
      setDeleteError(getErrorMessage(err, 'Failed to delete goal.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-day-2xl font-semibold text-day-ink">Goals</h1>
        <Button onClick={handleOpenCreate}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          New goal
        </Button>
      </div>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {loading ? (
        <p className="py-10 text-center text-day-sm text-day-muted">Loading goals…</p>
      ) : goals.length === 0 ? (
        <div className="py-12 px-6 text-center bg-day-surface border border-day-line rounded-container">
          <p className="text-day-md text-day-ink mb-4 max-w-md mx-auto">
            No goals yet. A goal groups related tasks so you can see progress.
          </p>
          <Button onClick={handleOpenCreate}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            New goal
          </Button>
        </div>
      ) : (
        <>
          {/* Scrolls sideways on narrow screens rather than squashing the labels */}
          <div className="-mx-4 px-4 overflow-x-auto sm:mx-0 sm:px-0 sm:overflow-visible">
            <SegmentedControl label="Show goals" options={filterOptions} value={filter} onChange={setFilter} />
          </div>

          {visibleGoals.length === 0 ? (
            <div className="py-12 px-6 text-center bg-day-surface border border-day-line rounded-container">
              <p className="text-day-md text-day-ink">{FILTER_EMPTY[filter]}</p>
            </div>
          ) : (
            <ul className="bg-day-surface border border-day-line rounded-container divide-y divide-day-line">
              {visibleGoals.map((goal) => (
                <GoalRow
                  key={goal.id}
                  goal={goal}
                  linked={linkedByGoal.get(goal.id)}
                  today={today}
                  editingProgress={progressGoalId === goal.id}
                  onOpenProgress={() => setProgressGoalId(goal.id)}
                  onCloseProgress={() => setProgressGoalId(null)}
                  onSaveProgress={(value) => handleSaveProgress(goal, value)}
                  onEdit={() => handleOpenEdit(goal)}
                  onDelete={() => {
                    setProgressGoalId(null);
                    setDeleteError(null);
                    setDeleteTarget(goal);
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {/* Create / edit */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingGoal ? 'Edit goal' : 'New goal'}>
        <form onSubmit={handleSubmitForm} className="space-y-4" noValidate>
          <Input
            label="Title"
            placeholder="e.g. Ship TDO v1"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            required
            autoFocus
          />

          <div>
            <label htmlFor={descriptionId} className="block text-day-sm font-medium text-day-muted mb-1.5">
              Description
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              className="w-full px-3 py-2 text-day-sm bg-day-surface text-day-ink border border-day-line rounded-control placeholder:text-day-muted focus:outline-none focus:ring-2 focus:ring-day-focus focus:ring-offset-2 focus:ring-offset-day-surface"
              placeholder="What does done look like?"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Start date"
              type="date"
              value={formStartDate}
              onChange={(e) => setFormStartDate(e.target.value)}
            />
            <Input
              label="End date"
              type="date"
              value={formEndDate}
              min={formStartDate || undefined}
              onChange={(e) => setFormEndDate(e.target.value)}
              error={endBeforeStart ? 'End date must be on or after the start date.' : undefined}
            />
          </div>

          <div>
            <span aria-hidden="true" className="block text-day-sm font-medium text-day-muted mb-1.5">
              Status
            </span>
            <SegmentedControl
              label="Status"
              options={STATUS_OPTIONS}
              value={formStatus}
              onChange={setFormStatus}
              className="w-full"
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor={progressId} className="text-day-sm font-medium text-day-muted">
                Progress
              </label>
              <output htmlFor={progressId} className="text-day-md font-medium text-day-ink tabular-nums">
                {formProgress}%
              </output>
            </div>
            <input
              id={progressId}
              type="range"
              min={0}
              max={100}
              step={5}
              value={formProgress}
              onChange={(e) => setFormProgress(Number(e.target.value))}
              className="w-full h-11 accent-day-sun cursor-pointer"
            />
          </div>

          {formError && <ErrorBanner>{formError}</ErrorBanner>}

          <div className="flex justify-end gap-2 pt-4 border-t border-day-line">
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting} disabled={!formTitle.trim() || endBeforeStart}>
              Save goal
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete confirmation */}
      <Modal isOpen={deleteTarget !== null} onClose={() => setDeleteTarget(null)} title="Delete this goal?">
        <p className="text-day-md text-day-ink">
          {deleteTarget && <span className="font-medium">{deleteTarget.title}. </span>}
          Its tasks will be kept and unlinked.
        </p>
        {deleteError && (
          <div className="mt-4">
            <ErrorBanner>{deleteError}</ErrorBanner>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-4 mt-5 border-t border-day-line">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleConfirmDelete} isLoading={deleting}>
            Delete goal
          </Button>
        </div>
      </Modal>
    </div>
  );
};
