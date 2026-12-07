/** "45 min", "1h", "1h 30m". */
export function formatMinutes(total: number): string {
  const n = Math.max(0, Math.round(total));
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "45m", "1h", "1h 30m": the compact form, for tight labels on the day arc. */
export function formatMinutesShort(total: number): string {
  const n = Math.max(0, Math.round(total));
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "6 hours 20 minutes", "45 minutes", "0 minutes": for screen readers. */
export function formatMinutesLong(total: number): string {
  const n = Math.max(0, Math.round(total));
  const h = Math.floor(n / 60);
  const m = n % 60;
  return [h > 0 ? plural(h, 'hour') : '', m > 0 || h === 0 ? plural(m, 'minute') : ''].filter(Boolean).join(' ');
}

/** "7:00", "23:30", "24:00" for minutes since midnight. */
export function formatClock(minute: number): string {
  return `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`;
}

/** "1.4×" */
export const formatFactor = (f: number): string => `${f.toFixed(2).replace(/\.?0+$/, '')}×`;
