import React, { useEffect, useId, useState } from 'react';
import { goalService, taskService } from '../../services/api';
import { Goal, Priority, Recurrence, Task, TaskUpdatePayload } from '../../types';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Modal } from '../common/Modal';
import { SegmentedControl, SegmentOption } from '../common/SegmentedControl';
import { toLocalISODate } from '../../utils/date';
import { getErrorMessage } from '../../utils/errors';
import { WEEKDAYS, fromMask, toMask, weekdayIndex } from '../../utils/recurrence';

const PRIORITY_OPTIONS: SegmentOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const REPEAT_OPTIONS: SegmentOption<Recurrence>[] = [
  { value: 'none', label: 'Never' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A visible caption for a control group that names itself (radiogroup, group). */
const Caption: React.FC<{ id?: string; children: React.ReactNode }> = ({ id, children }) => (
  <span id={id} className="block text-day-sm font-medium text-day-muted mb-1.5">
    {children}
  </span>
);

interface WeekdayPickerProps {
  days: number[];
  onChange: (days: number[]) => void;
  error?: string;
}

/** Seven toggle buttons, Monday first. */
const WeekdayPicker: React.FC<WeekdayPickerProps> = ({ days, onChange, error }) => {
  const captionId = useId();
  const errorId = useId();
  const toggle = (i: number) => onChange(days.includes(i) ? days.filter((d) => d !== i) : [...days, i].sort());

  return (
    <div>
      <Caption id={captionId}>Repeat on</Caption>
      <div
        role="group"
        aria-labelledby={captionId}
        aria-describedby={error ? errorId : undefined}
        className="flex justify-between sm:justify-start sm:gap-2"
      >
        {WEEKDAYS.map((day, i) => {
          const on = days.includes(i);
          return (
            <button
              key={day.long}
              type="button"
              aria-pressed={on}
              aria-label={day.long}
              onClick={() => toggle(i)}
              className={`w-10 h-10 shrink-0 rounded-full text-day-sm font-medium transition-colors ${
                on
                  ? // Light ink on the sun, legible in both modes.
                    'bg-day-sun text-[rgb(var(--day-l-ink))]'
                  : 'border border-day-line text-day-ink hover:bg-day-raised'
              }`}
            >
              <span aria-hidden="true">{day.initial}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-day-sm text-day-danger">
          {error}
        </p>
      )}
    </div>
  );
};

interface TaskFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after a successful save. */
  onSaved: () => void;
  /** The task being edited (its series); null or omitted to create one. */
  task?: Task | null;
  /** Starting values for a new task. */
  initial?: { title?: string; priority?: Priority; date?: string };
  /** Categories to suggest. */
  categories?: string[];
}

/**
 * Create or edit a task, including how it repeats. Used by Tasks (new and edit),
 * and by "More options" on Today and Calendar.
 */
export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  task = null,
  initial,
  categories = [],
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [repeat, setRepeat] = useState<Recurrence>('none');
  const [days, setDays] = useState<number[]>([]);
  const [ends, setEnds] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [category, setCategory] = useState('General');
  const [duration, setDuration] = useState('30');
  const [goalId, setGoalId] = useState('');
  const [goals, setGoals] = useState<Goal[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDaysError, setShowDaysError] = useState(false);

  const categoryListId = useId();
  const descriptionId = useId();

  // Fill the form each time it opens.
  useEffect(() => {
    if (!isOpen) return;
    if (task) {
      setTitle(task.title);
      setDescription(task.description || '');
      setDate(task.task_date);
      setRepeat(task.recurrence);
      setDays(fromMask(task.recurrence_days));
      setEnds(task.recurrence_end_date || '');
      setDueDate(task.due_date || '');
      setPriority(task.priority);
      setCategory(task.category ? capitalize(task.category) : '');
      setDuration(task.duration ? task.duration.toString() : '');
      setGoalId(task.goal_id ? task.goal_id.toString() : '');
    } else {
      setTitle(initial?.title ?? '');
      setDescription('');
      setDate(initial?.date ?? toLocalISODate(new Date()));
      setRepeat('none');
      setDays([]);
      setEnds('');
      setDueDate('');
      setPriority(initial?.priority ?? 'medium');
      setCategory('General');
      setDuration('30');
      setGoalId('');
    }
    setError(null);
    setShowDaysError(false);

    let cancelled = false;
    goalService
      .list('active')
      .then((res) => !cancelled && setGoals(res.data))
      .catch((err: unknown) => !cancelled && setError(getErrorMessage(err, 'Failed to load goals.')));
    return () => {
      cancelled = true;
    };
    // Only when the dialog opens; edits while open must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const repeats = repeat !== 'none';
  const wasRepeating = Boolean(task && task.recurrence !== 'none');
  const daysError = repeat === 'weekly' && days.length === 0 ? 'Pick at least one day.' : undefined;
  const endsError = repeats && ends && date && ends < date ? 'Ends must be on or after Starts.' : undefined;

  const changeRepeat = (next: Recurrence) => {
    setRepeat(next);
    // Weekly starts on the weekday of the chosen date.
    if (next === 'weekly' && days.length === 0 && date) setDays([weekdayIndex(date)]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (daysError) {
      setShowDaysError(true);
      return;
    }
    if (endsError) return;
    setSubmitting(true);
    setError(null);

    const payload: TaskUpdatePayload = {
      title: title.trim(),
      description: description.trim() || null,
      task_date: date,
      // A due date has no single day to belong to on a repeating task.
      due_date: repeats ? null : dueDate || null,
      priority,
      category: category.trim() || 'General',
      duration: duration ? parseInt(duration, 10) : null,
      goal_id: goalId ? parseInt(goalId, 10) : null,
      recurrence: repeat,
      recurrence_days: repeat === 'weekly' ? toMask(days) : null,
      recurrence_end_date: repeats ? ends || null : null,
    };

    try {
      if (task) {
        await taskService.update(task.id, payload);
      } else {
        await taskService.create({ ...payload, title: payload.title!, task_date: date });
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to save task.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={task ? 'Edit task' : 'New task'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {wasRepeating && <p className="text-day-sm text-day-muted">Changes apply to every day this task repeats.</p>}

        <Input
          label="Title"
          placeholder="e.g. Finalize project report"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          autoFocus
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={repeats ? 'Starts' : 'Date'}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
          <div>
            <Caption>
              <span aria-hidden="true">Repeat</span>
            </Caption>
            <SegmentedControl
              label="Repeat"
              options={REPEAT_OPTIONS}
              value={repeat}
              onChange={changeRepeat}
              className="w-full"
            />
          </div>
        </div>

        {repeat === 'weekly' && (
          <WeekdayPicker
            days={days}
            onChange={(next) => {
              setDays(next);
              if (next.length > 0) setShowDaysError(false);
            }}
            error={showDaysError ? daysError : undefined}
          />
        )}

        {repeats && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Ends (optional)"
              type="date"
              value={ends}
              onChange={(e) => setEnds(e.target.value)}
              error={endsError}
            />
          </div>
        )}

        <div>
          <Caption>
            <span aria-hidden="true">Priority</span>
          </Caption>
          <SegmentedControl
            label="Priority"
            options={PRIORITY_OPTIONS}
            value={priority}
            onChange={setPriority}
            className="w-full"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Input
              label="Category"
              placeholder="Work, Study, Personal"
              list={categoryListId}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <datalist id={categoryListId}>
              {categories.map((c) => (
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
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />

          {!repeats && (
            <Input label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          )}
          <Select label="Goal (optional)" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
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
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t border-day-line">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={submitting}>
            Save task
          </Button>
        </div>
      </form>
    </Modal>
  );
};
