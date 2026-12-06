export function toLocalISODate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** "2026-12-08" -> local Date at midnight (new Date("2026-12-08") would be UTC). */
export function fromLocalISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Same date shifted by whole days, as an ISO date string. */
export function addDaysISO(iso: string, days: number): string {
  const d = fromLocalISODate(iso);
  d.setDate(d.getDate() + days);
  return toLocalISODate(d);
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "Mon 8 Dec" */
export function formatShortDate(iso: string): string {
  const d = fromLocalISODate(iso);
  return `${WEEKDAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

/** "Monday 8 December" (pass a separator to get "Monday, 8 December") */
export function formatLongDate(iso: string, separator = ' '): string {
  const d = fromLocalISODate(iso);
  return `${WEEKDAY_LONG[d.getDay()]}${separator}${d.getDate()} ${MONTH_LONG[d.getMonth()]}`;
}

/** "6 Dec", with the year when it isn't the current one ("6 Dec 2025"). */
export function formatDayMonth(iso: string): string {
  const d = fromLocalISODate(iso);
  const base = `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
  return d.getFullYear() === new Date().getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** Whole days from a to b (b - a), ignoring time of day. */
export function daysBetweenISO(a: string, b: string): number {
  return Math.round((fromLocalISODate(b).getTime() - fromLocalISODate(a).getTime()) / 86_400_000);
}

/** Group heading for a day: "Today", "Tomorrow", "Yesterday", else "Mon 8 Dec" (+ year if not this year). */
export function relativeDayLabel(iso: string, today: string = toLocalISODate()): string {
  const diff = daysBetweenISO(today, iso);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const short = formatShortDate(iso);
  return iso.slice(0, 4) === today.slice(0, 4) ? short : `${short} ${iso.slice(0, 4)}`;
}
