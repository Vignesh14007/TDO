import { Task, TaskOccurrence } from '../types';
import { formatDayMonth, fromLocalISODate } from './date';

/** Monday first, matching the backend bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64. */
export const WEEKDAYS = [
  { short: 'Mon', long: 'Monday', initial: 'M' },
  { short: 'Tue', long: 'Tuesday', initial: 'T' },
  { short: 'Wed', long: 'Wednesday', initial: 'W' },
  { short: 'Thu', long: 'Thursday', initial: 'T' },
  { short: 'Fri', long: 'Friday', initial: 'F' },
  { short: 'Sat', long: 'Saturday', initial: 'S' },
  { short: 'Sun', long: 'Sunday', initial: 'S' },
] as const;

const WEEKDAYS_MASK = 31; // Mon–Fri
const WEEKENDS_MASK = 96; // Sat + Sun
const EVERY_DAY_MASK = 127;

/** Weekday indexes (0 = Monday … 6 = Sunday) -> bitmask. */
export const toMask = (days: number[]): number => days.reduce((mask, d) => mask | (1 << d), 0);

/** Bitmask -> weekday indexes (0 = Monday … 6 = Sunday), in order. */
export const fromMask = (mask: number | null | undefined): number[] =>
  WEEKDAYS.map((_, i) => i).filter((i) => ((mask ?? 0) & (1 << i)) !== 0);

/** Weekday index of an ISO date, Monday = 0. */
export const weekdayIndex = (iso: string): number => (fromLocalISODate(iso).getDay() + 6) % 7;

/** "Daily", "Weekdays", "Weekends", "Mon, Wed, Fri", plus " until 31 Jan" when it ends. Empty for one-off tasks. */
export function describeRecurrence(task: Pick<Task, 'recurrence' | 'recurrence_days' | 'recurrence_end_date'>): string {
  let rule: string;
  if (task.recurrence === 'daily') {
    rule = 'Daily';
  } else if (task.recurrence === 'weekly') {
    const mask = task.recurrence_days ?? 0;
    if (mask === EVERY_DAY_MASK) rule = 'Daily';
    else if (mask === WEEKDAYS_MASK) rule = 'Weekdays';
    else if (mask === WEEKENDS_MASK) rule = 'Weekends';
    else rule = fromMask(mask).map((i) => WEEKDAYS[i].short).join(', ');
  } else {
    return '';
  }
  return task.recurrence_end_date ? `${rule} until ${formatDayMonth(task.recurrence_end_date)}` : rule;
}

/** Stable React key for a task on one day: a repeating task appears once per day. */
export const occurrenceKey = (t: TaskOccurrence): string => `${t.id}-${t.occurrence_date}`;

/** The ?date= to send when ticking: the day for a repeating task, nothing for a one-off task. */
export const completionDate = (t: TaskOccurrence): string | undefined =>
  t.is_recurring ? t.occurrence_date : undefined;
