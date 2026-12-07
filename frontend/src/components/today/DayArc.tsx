import React, { useEffect, useState } from 'react';
import { formatClock, formatMinutesLong, formatMinutesShort } from '../../utils/duration';

/** Default waking window, minutes since local midnight (06:00 .. 24:00). */
export const DEFAULT_DAY_START_MINUTE = 360;
export const DEFAULT_DAY_END_MINUTE = 1440;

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
  /** The user's day window, minutes since local midnight. */
  dayStartMinute?: number;
  dayEndMinute?: number;
  /**
   * Remaining planned work (GET /planner/today): drawn from the now dot along the arc.
   * fits = false marks the end of the arc with a tick and the overflow.
   */
  plan?: { adjustedMinutes: number; minutesLeft: number; fits: boolean; overflowMinutes: number };
  /** Sample counts on a marketing surface (sign-in): screen readers hear it as an example. */
  demo?: boolean;
}

/** Point on the arc at fraction f (0 = left end, 1 = right end). */
const pointAt = (f: number) => {
  const angle = Math.PI * (1 - f);
  return { x: CX + RX * Math.cos(angle), y: HORIZON_Y - RY * Math.sin(angle) };
};

const minutesNow = (d: Date) => d.getHours() * 60 + d.getMinutes();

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

/** Arc segment between fractions a < b of the path. */
const segmentPath = (a: number, b: number) => {
  const p = pointAt(a);
  const q = pointAt(b);
  return `M ${p.x.toFixed(2)} ${p.y.toFixed(2)} A ${RX} ${RY} 0 0 1 ${q.x.toFixed(2)} ${q.y.toFixed(2)}`;
};

export const DayArc: React.FC<DayArcProps> = ({
  done,
  total,
  dayStartMinute = DEFAULT_DAY_START_MINUTE,
  dayEndMinute = DEFAULT_DAY_END_MINUTE,
  plan,
  demo = false,
}) => {
  const now = useMinuteClock();

  const startMin = dayStartMinute;
  const endMin = Math.max(dayEndMinute, startMin + 1);
  const span = endMin - startMin;
  const nowMin = minutesNow(now);
  const beforeStart = nowMin < startMin;
  const fraction = beforeStart ? 0 : Math.min(1, (nowMin - startMin) / span);
  const sun = pointAt(fraction);

  // Planned work runs from the now dot (or the start of the day) and stops at the end of the arc.
  const planMinutes = plan ? Math.max(0, plan.adjustedMinutes) : 0;
  const planEnd = Math.min(1, fraction + planMinutes / span);
  const showPlan = planMinutes > 0 && planEnd > fraction;
  const overflowing = Boolean(plan && !plan.fits && plan.overflowMinutes > 0);

  const leftMin = beforeStart ? span : Math.max(0, endMin - nowMin);
  const leftShort = formatMinutesShort(leftMin);
  const leftLong = formatMinutesLong(leftMin);

  const tasksText = total === 0 ? 'No tasks planned yet' : `${done} of ${total} tasks done`;
  const headline = beforeStart ? `Your day starts at ${formatClock(startMin)}` : `${leftShort} left`;
  const planText =
    plan && planMinutes > 0
      ? ` Plan needs ${formatMinutesLong(planMinutes)}, ${formatMinutesLong(plan.minutesLeft)} left.`
      : '';
  const liveLabel =
    (beforeStart
      ? `Your day starts at ${formatClock(startMin)}, ${tasksText.toLowerCase()}.`
      : `${leftLong} left today, ${tasksText.toLowerCase()}.`) + planText;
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
          {/* Remaining planned work, from now along the arc */}
          {showPlan && (
            <path
              d={segmentPath(fraction, planEnd)}
              fill="none"
              className="stroke-day-ink"
              strokeWidth={4}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {/* It doesn't fit: a short tick where the day runs out */}
          {overflowing && (
            <line
              x1={END_X}
              x2={END_X}
              y1={HORIZON_Y - 12}
              y2={HORIZON_Y + 4}
              className="stroke-day-danger"
              strokeWidth={3}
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
          {formatClock(startMin)}
        </span>
        <span
          className="absolute -translate-x-1/2 mt-1.5 text-day-xs text-day-muted tabular-nums"
          style={{ left: `${(END_X / VB_W) * 100}%`, top: `${(HORIZON_Y / VB_H) * 100}%` }}
        >
          {formatClock(endMin)}
        </span>

        {/* Overflow beside the tick, inside the arc so it never runs off narrow screens */}
        {overflowing && plan && (
          <span
            className="absolute -translate-x-full -translate-y-full -mt-1 -ml-2.5 text-day-xs text-day-muted tabular-nums whitespace-nowrap"
            style={{ left: `${(END_X / VB_W) * 100}%`, top: `${(HORIZON_Y / VB_H) * 100}%` }}
          >
            +{formatMinutesShort(plan.overflowMinutes)}
          </span>
        )}
      </div>

      {/* Extra top margin clears the hour labels hanging under the horizon */}
      <div className="mt-8">
        <p className="font-display text-day-3xl font-semibold text-day-ink tabular-nums">{headline}</p>
        <p className="mt-1 text-day-md text-day-muted">{tasksText}</p>
      </div>
    </div>
  );
};
