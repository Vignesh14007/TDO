import React, { useEffect, useState } from 'react';

/** Waking window, local time, in hours. */
export const DAY_START_HOUR = 6;
export const DAY_END_HOUR = 24;

// SVG geometry (viewBox units). The path is the top half of an ellipse.
const VB_W = 560;
const VB_H = 180;
const CX = VB_W / 2;
const HORIZON_Y = 160;
const RX = 260;
const RY = 140;
const START_X = CX - RX;
const END_X = CX + RX;

interface DayArcProps {
  done: number;
  total: number;
  /** Sample counts on a marketing surface (sign-in): screen readers hear it as an example. */
  demo?: boolean;
}

/** Point on the arc at fraction f (0 = left end, 1 = right end). */
const pointAt = (f: number) => {
  const angle = Math.PI * (1 - f);
  return { x: CX + RX * Math.cos(angle), y: HORIZON_Y - RY * Math.sin(angle) };
};

const minutesNow = (d: Date) => d.getHours() * 60 + d.getMinutes();

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Re-renders on every minute boundary. */
const useMinuteClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const msToNextMinute = 60_000 - (Date.now() % 60_000);
      timer = setTimeout(() => {
        setNow(new Date());
        schedule();
      }, msToNextMinute + 50);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return now;
};

export const DayArc: React.FC<DayArcProps> = ({ done, total, demo = false }) => {
  const now = useMinuteClock();

  const startMin = DAY_START_HOUR * 60;
  const endMin = DAY_END_HOUR * 60;
  const nowMin = minutesNow(now);
  const beforeStart = nowMin < startMin;
  const fraction = beforeStart ? 0 : Math.min(1, (nowMin - startMin) / (endMin - startMin));
  const sun = pointAt(fraction);

  const leftMin = Math.max(0, endMin - nowMin);
  const h = Math.floor(leftMin / 60);
  const m = leftMin % 60;
  const leftShort = h > 0 && m > 0 ? `${h}h ${m}m` : h > 0 ? `${h}h` : `${m}m`;
  const leftLong = [h > 0 ? plural(h, 'hour') : '', m > 0 || h === 0 ? plural(m, 'minute') : '']
    .filter(Boolean)
    .join(' ');

  const tasksText = total === 0 ? 'No tasks planned yet' : `${done} of ${total} tasks done`;
  const headline = beforeStart ? `Your day starts at ${DAY_START_HOUR}:00` : `${leftShort} left`;
  const liveLabel = beforeStart
    ? `Your day starts at ${DAY_START_HOUR}:00, ${tasksText.toLowerCase()}`
    : `${leftLong} left today, ${tasksText.toLowerCase()}`;
  const ariaLabel = demo ? `Example: ${liveLabel}` : liveLabel;

  const fullPath = `M ${START_X} ${HORIZON_Y} A ${RX} ${RY} 0 0 1 ${END_X} ${HORIZON_Y}`;
  const passedPath = `M ${START_X} ${HORIZON_Y} A ${RX} ${RY} 0 0 1 ${sun.x.toFixed(2)} ${sun.y.toFixed(2)}`;

  return (
    <div role="img" aria-label={ariaLabel}>
      {/* SVG scales with the column; the dot and labels are HTML so they stay 12px. */}
      <div className="relative" aria-hidden="true">
        <svg viewBox={`0 0 ${VB_W} ${VB_H}`} className="w-full h-auto block overflow-visible">
          {/* Horizon */}
          <line
            x1={0}
            x2={VB_W}
            y1={HORIZON_Y}
            y2={HORIZON_Y}
            className="stroke-day-line"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          {/* Sun path: remainder, then the part already passed */}
          <path
            d={fullPath}
            fill="none"
            className="stroke-day-line"
            strokeWidth={2}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {!beforeStart && fraction > 0 && (
            <path
              d={passedPath}
              fill="none"
              className="stroke-day-sun"
              strokeWidth={2}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {/* Now: 12px dot, eases to each new minute position */}
        {!beforeStart && (
          <span
            className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-day-sun motion-safe:transition-[left,top] motion-safe:duration-[400ms] motion-safe:ease-out"
            style={{ left: `${(sun.x / VB_W) * 100}%`, top: `${(sun.y / VB_H) * 100}%` }}
          />
        )}

        <span
          className="absolute -translate-x-1/2 mt-1.5 text-day-xs text-day-muted tabular-nums"
          style={{ left: `${(START_X / VB_W) * 100}%`, top: `${(HORIZON_Y / VB_H) * 100}%` }}
        >
          {DAY_START_HOUR}:00
        </span>
        <span
          className="absolute -translate-x-1/2 mt-1.5 text-day-xs text-day-muted tabular-nums"
          style={{ left: `${(END_X / VB_W) * 100}%`, top: `${(HORIZON_Y / VB_H) * 100}%` }}
        >
          {DAY_END_HOUR}:00
        </span>
      </div>

      {/* Extra top margin clears the hour labels hanging under the horizon */}
      <div className="mt-8">
        <p className="font-display text-day-3xl font-semibold text-day-ink tabular-nums">{headline}</p>
        <p className="mt-1 text-day-md text-day-muted">{tasksText}</p>
      </div>
    </div>
  );
};
