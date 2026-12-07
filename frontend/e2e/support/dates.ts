const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MON_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const parts = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { y, m: m - 1, d, wd: dt.getUTCDay() };
};

/** "Mon 7 Dec" (same as the app's formatShortDate) */
export const shortDate = (iso: string) => {
  const p = parts(iso);
  return `${WD_SHORT[p.wd]} ${p.d} ${MON_SHORT[p.m]}`;
};

/** "Monday 7 December" */
export const longDate = (iso: string, sep = ' ') => {
  const p = parts(iso);
  return `${WD_LONG[p.wd]}${sep}${p.d} ${MON_LONG[p.m]}`;
};

export const monthTitle = (iso: string) => {
  const p = parts(iso);
  return `${MON_LONG[p.m]} ${p.y}`;
};

/** "45m", "1h 30m" (formatMinutesShort) */
export const minutesShort = (n: number) => {
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

/** "45 min", "1h", "1h 30m" (formatMinutes) */
export const minutesLabel = (n: number) => {
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

export const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** Next date (strictly after `from`) that falls on weekday `wd` (0 = Sunday). */
export const nextWeekday = (from: string, wd: number) => {
  const p = parts(from);
  let delta = (wd - p.wd + 7) % 7;
  if (delta === 0) delta = 7;
  const dt = new Date(Date.UTC(p.y, p.m, p.d + delta));
  return dt.toISOString().slice(0, 10);
};

/** "6 Dec", with the year when it isn't the current one (the app's formatDayMonth). */
export const formatDayMonthLike = (iso: string) => {
  const p = parts(iso);
  const base = `${p.d} ${MON_SHORT[p.m]}`;
  return p.y === new Date().getFullYear() ? base : `${base} ${p.y}`;
};
