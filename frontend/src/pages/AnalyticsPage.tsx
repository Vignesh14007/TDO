import React, { useEffect, useMemo, useRef, useState } from 'react';
import { analyticsService, plannerService } from '../services/api';
import { AnalyticsData, PlannerToday } from '../types';
import { Button } from '../components/common/Button';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { DailyChart } from '../components/insights/DailyChart';
import { BreakdownItem, BreakdownList } from '../components/insights/Breakdown';
import { getErrorMessage } from '../utils/errors';
import { formatFactor } from '../utils/duration';

type Range = '7' | '14' | '30' | '90';

const RANGE_OPTIONS: SegmentOption<Range>[] = [
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];

const PRIORITY_ORDER = ['high', 'medium', 'low'];
const CATEGORY_LIMIT = 6;

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

const MIN_ESTIMATE_SAMPLES = 5;

/** Numbers in the sentence use tabular figures. */
const Num: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="tabular-nums">{children}</span>
);

const Panel: React.FC<{ title: string; children: React.ReactNode; className?: string }> = ({
  title,
  children,
  className = '',
}) => (
  <section className={`bg-day-surface border border-day-line rounded-container p-5 sm:p-6 ${className}`}>
    <h2 className="font-display text-day-md font-semibold text-day-ink mb-5">{title}</h2>
    {children}
  </section>
);

/** How the user's real times compare with their estimates (from the planner's factors). */
const EstimateAccuracy: React.FC<{ factors: PlannerToday['factors'] | null; error: string | null }> = ({
  factors,
  error,
}) => {
  if (!factors) {
    return error ? <p className="text-day-sm text-day-muted">{error}</p> : null;
  }
  const { factor, samples } = factors.overall;
  if (samples < MIN_ESTIMATE_SAMPLES) {
    return (
      <p className="text-day-md text-day-ink max-w-[70ch]">
        Record how long tasks take (after ticking them) and TDO will learn your estimates.{' '}
        <span className="text-day-muted">
          <Num>{samples}</Num> of <Num>{MIN_ESTIMATE_SAMPLES}</Num> needed.
        </span>
      </p>
    );
  }
  const categories = factors.by_category
    .filter((c) => c.samples >= MIN_ESTIMATE_SAMPLES)
    .sort((a, b) => b.factor - a.factor);
  return (
    <div className="space-y-4">
      <p className="text-day-md text-day-ink max-w-[70ch]">
        Overall, tasks take you <Num>{formatFactor(factor)}</Num> your estimate (<Num>{samples}</Num>{' '}
        {plural(samples, 'task')}).
      </p>
      {categories.length > 0 && (
        <ul className="space-y-1.5">
          {categories.map((c) => (
            <li key={c.category} className={`text-day-sm ${c.factor < 1 ? 'text-day-muted' : 'text-day-ink'}`}>
              {c.category.charAt(0).toUpperCase() + c.category.slice(1)}: <Num>{formatFactor(c.factor)}</Num> (
              <Num>{c.samples}</Num> {plural(c.samples, 'task')})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Raised blocks in the shape of the final layout. */
const Skeleton: React.FC = () => (
  <div aria-hidden="true" className="space-y-8 animate-pulse">
    <div className="space-y-3 max-w-[70ch]">
      <div className="h-7 rounded-control bg-day-raised w-full" />
      <div className="h-7 rounded-control bg-day-raised w-2/3" />
      <div className="h-5 rounded-control bg-day-raised w-1/3 mt-4" />
    </div>
    <div className="h-[330px] rounded-container bg-day-raised" />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="h-64 rounded-container bg-day-raised" />
      <div className="h-64 rounded-container bg-day-raised" />
    </div>
  </div>
);

export const AnalyticsPage: React.FC = () => {
  const [range, setRange] = useState<Range>('14');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const requestId = useRef(0);
  const [factors, setFactors] = useState<PlannerToday['factors'] | null>(null);
  const [factorsError, setFactorsError] = useState<string | null>(null);

  useEffect(() => {
    plannerService
      .today()
      .then((res) => setFactors(res.data.factors))
      .catch((err: unknown) => setFactorsError(getErrorMessage(err, 'Failed to load estimate accuracy.')));
  }, []);

  const days = Number(range);

  const fetchAnalytics = async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const res = await analyticsService.get(days);
      if (id !== requestId.current) return;
      setData(res.data);
      setError(null);
    } catch (err: unknown) {
      if (id !== requestId.current) return;
      setError(getErrorMessage(err, 'Failed to load insights.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, [range]);

  const categories = useMemo<BreakdownItem[]>(
    () =>
      (data?.category_breakdown ?? [])
        .filter((c) => c.total > 0)
        .sort((a, b) => b.total - a.total)
        .map((c) => ({ key: c.category.toLowerCase(), label: c.category, done: c.completed, total: c.total })),
    [data]
  );

  const priorities = useMemo<BreakdownItem[]>(() => {
    const byKey = new Map((data?.priority_breakdown ?? []).map((p) => [p.priority.toLowerCase(), p]));
    return PRIORITY_ORDER.map((p) => {
      const m = byKey.get(p);
      return {
        key: p,
        label: p.charAt(0).toUpperCase() + p.slice(1),
        done: m?.completed ?? 0,
        total: m?.total ?? 0,
        priority: p,
      };
    });
  }, [data]);

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="font-display text-day-2xl font-semibold text-day-ink">Insights</h1>
      <SegmentedControl label="Range" options={RANGE_OPTIONS} value={range} onChange={setRange} />
    </div>
  );

  const errorBox = error && (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 p-3 pl-4 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger"
    >
      <span>{error}</span>
      <Button variant="secondary" onClick={fetchAnalytics}>
        Try again
      </Button>
    </div>
  );

  if (!data) {
    return (
      <div className="space-y-8 w-full">
        {header}
        {errorBox}
        {loading && <Skeleton />}
      </div>
    );
  }

  // Nothing completed ever and nothing planned in range: no report to write yet.
  if (data.total_tasks === 0 && data.streak.total_active_days === 0) {
    return (
      <div className="space-y-8 w-full">
        {header}
        {errorBox}
        <div className="py-12 px-6 text-center bg-day-surface border border-day-line rounded-container">
          <p className="text-day-md text-day-ink mb-4">Insights appear once you’ve completed a few tasks.</p>
          <a
            href="#today"
            className="inline-flex items-center h-10 px-4 rounded-control bg-day-ink text-day-surface text-day-sm font-medium hover:bg-day-ink/90 transition-colors"
          >
            Go to Today
          </a>
        </div>
      </div>
    );
  }

  const workedDays = data.daily_metrics.filter((d) => d.completed > 0).length;
  const pctDone = data.total_tasks > 0 ? Math.round((data.completed_tasks / data.total_tasks) * 100) : 0;
  const { current_streak: current, longest_streak: best } = data.streak;
  const visibleCategories = showAllCategories ? categories : categories.slice(0, CATEGORY_LIMIT);
  const categoryScale = Math.max(0, ...categories.map((c) => c.total));
  const priorityScale = Math.max(0, ...priorities.map((p) => p.total));

  return (
    <div className="space-y-8 w-full">
      {header}
      {errorBox}

      <div className={`space-y-8 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading || undefined}>
        {/* The report's first paragraph */}
        <div aria-live="polite">
          <p className="font-display text-day-xl font-semibold text-day-ink max-w-[70ch]">
            {data.total_tasks === 0 ? (
              <>
                No tasks in the last <Num>{days}</Num> days yet.
              </>
            ) : (
              <>
                You finished <Num>{pctDone}%</Num> of your planned tasks in the last <Num>{days}</Num> days, and worked
                on <Num>{workedDays}</Num> of those {plural(workedDays, 'day')}.
              </>
            )}
          </p>
          <p className="mt-3 text-day-md text-day-muted">
            Current streak <Num>{current}</Num> {plural(current, 'day')}. Best <Num>{best}</Num> {plural(best, 'day')}.
          </p>
        </div>

        <Panel title="Estimate accuracy">
          <EstimateAccuracy factors={factors} error={factorsError} />
        </Panel>

        <Panel title="Done and to do, by day">
          <DailyChart metrics={data.daily_metrics} days={days} />
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Panel title="By category">
            {categories.length === 0 ? (
              <p className="text-day-sm text-day-muted">No tasks in this range.</p>
            ) : (
              <>
                <BreakdownList items={visibleCategories} scale={categoryScale} caption="Tasks done and not done by category" />
                {categories.length > CATEGORY_LIMIT && (
                  <Button
                    variant="ghost"
                    className="mt-4 -ml-4"
                    aria-expanded={showAllCategories}
                    onClick={() => setShowAllCategories((v) => !v)}
                  >
                    {showAllCategories ? 'Show fewer' : `Show all ${categories.length}`}
                  </Button>
                )}
              </>
            )}
          </Panel>

          <Panel title="By priority">
            <BreakdownList items={priorities} scale={priorityScale} caption="Tasks done and not done by priority" />
          </Panel>
        </div>
      </div>
    </div>
  );
};
