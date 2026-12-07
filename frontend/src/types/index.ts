export interface User {
  id: number;
  email: string;
  name: string;
  is_active: boolean;
  /** The user's planning day, minutes since local midnight (default 360 .. 1440). */
  day_start_minute: number;
  day_end_minute: number;
  created_at: string;
  updated_at: string;
}

export interface AuthResponse {
  user: User;
  token: {
    access_token: string;
    token_type: string;
  };
}

export type Priority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'completed' | 'cancelled';
export type GoalStatus = 'active' | 'completed' | 'archived';
export type HistoryPeriod = 'today' | 'this_week' | 'this_month' | 'all';
export type Recurrence = 'none' | 'daily' | 'weekly';

export interface Goal {
  id: number;
  user_id: number;
  title: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  status: GoalStatus;
  progress: number;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: number;
  user_id: number;
  goal_id?: number | null;
  title: string;
  description?: string | null;
  task_date: string;
  due_date?: string | null;
  priority: Priority;
  category: string;
  duration?: number | null;
  status: TaskStatus;
  completed_at?: string | null;
  /** Minutes it really took, once recorded. For a repeating task, that day's. */
  actual_minutes?: number | null;
  /** For a repeating task, task_date is the day it starts. */
  recurrence: Recurrence;
  /** Weekly only. Weekday bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64. */
  recurrence_days?: number | null;
  /** Last day it can repeat, inclusive. */
  recurrence_end_date?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * A task on one day, as the list endpoints return it. For a repeating task,
 * status and completed_at belong to that day; for a one-off task,
 * occurrence_date is task_date.
 */
export interface TaskOccurrence extends Task {
  occurrence_date: string;
  is_recurring: boolean;
}

/** A repeating task as a whole (GET /tasks/series). */
export interface TaskSeries extends Task {
  /** First day on or after today; null when it has ended or is cancelled. */
  next_occurrence: string | null;
}

export interface TaskCreatePayload {
  title: string;
  description?: string | null;
  task_date: string;
  due_date?: string | null;
  priority?: Priority;
  category?: string;
  duration?: number | null;
  goal_id?: number | null;
  recurrence?: Recurrence;
  recurrence_days?: number | null;
  recurrence_end_date?: string | null;
}

// Update payloads: an omitted field is left unchanged, null clears an optional field.
export interface TaskUpdatePayload {
  title?: string;
  description?: string | null;
  task_date?: string;
  due_date?: string | null;
  priority?: Priority;
  category?: string;
  duration?: number | null;
  goal_id?: number | null;
  status?: TaskStatus;
  recurrence?: Recurrence;
  recurrence_days?: number | null;
  recurrence_end_date?: string | null;
}

export interface GoalUpdatePayload {
  title?: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  status?: GoalStatus;
  progress?: number;
}

export interface TodaySummary {
  total: number;
  completed: number;
  pending: number;
  completion_percentage: number;
}

export interface StreakSummary {
  current_streak: number;
  longest_streak: number;
  consistency_percentage: number;
  total_active_days: number;
}

export interface DashboardData {
  today: TodaySummary;
  streak: StreakSummary;
  today_tasks: TaskOccurrence[];
  active_goals: Goal[];
}

export interface HistorySummary {
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  cancelled_tasks: number;
  total_duration_minutes: number;
}

export interface HistoryResponse {
  summary: HistorySummary;
  tasks: TaskOccurrence[];
}

export interface DailyMetric {
  date: string;
  completed: number;
  pending: number;
  total: number;
  completion_rate: number;
}

export interface CategoryMetric {
  category: string;
  total: number;
  completed: number;
  completion_rate: number;
}

export interface PriorityMetric {
  priority: string;
  total: number;
  completed: number;
  completion_rate: number;
}

export interface AnalyticsData {
  days_analyzed: number;
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  overall_completion_rate: number;
  daily_metrics: DailyMetric[];
  category_breakdown: CategoryMetric[];
  priority_breakdown: PriorityMetric[];
  streak: StreakSummary;
}

export interface EstimationFactor {
  factor: number;
  samples: number;
}

export interface CategoryEstimationFactor extends EstimationFactor {
  category: string;
}

export interface PlannerSuggestion {
  task_id: number;
  title: string;
  priority: Priority;
  adjusted_minutes: number;
}

/** GET /planner/today: will today's pending work fit in what is left of the day? */
export interface PlannerToday {
  date: string;
  day_start_minute: number;
  day_end_minute: number;
  minutes_left: number;
  planned_minutes: number;
  /** Planned minutes x how long the user's tasks usually take. */
  adjusted_minutes: number;
  unestimated_count: number;
  fits: boolean;
  overflow_minutes: number;
  suggestions: PlannerSuggestion[];
  fits_after_suggestions: boolean;
  factors: {
    overall: EstimationFactor;
    by_category: CategoryEstimationFactor[];
  };
}

/** A leftover: a pending one-off task dated before today (GET /planner/triage). */
export interface TriageItem extends Task {
  days_overdue: number;
  /** Estimate x the user's factor; null without an estimate. */
  adjusted_minutes: number | null;
}

export interface TriageList {
  /** Oldest first, at most 20. */
  items: TriageItem[];
  total_count: number;
}

export type TriageAction = 'today' | 'move' | 'shrink' | 'drop';

export interface TriageDecision {
  task_id: number;
  action: TriageAction;
  /** move only: a day after today. */
  to_date?: string;
  /** shrink only: the new, smaller estimate. */
  duration?: number;
}

export interface TriageResult {
  updated: Task[];
  /** Today's plan after the decisions. */
  planner: PlannerToday;
}

/** POST /capture/parse: drafts to review; nothing has been saved yet. */
/** A draft from /capture/parse; the duplicate fields are not sent back to /tasks. */
export interface CaptureDraft extends TaskCreatePayload {
  /** The user already has a task with this title on this day (one-off) or with this repeat rule. */
  possible_duplicate: boolean;
  duplicate_task_id: number | null;
}

export interface CaptureResult {
  drafts: CaptureDraft[];
  warnings: string[];
  /** "fallback": read without AI (no key, or the AI didn't answer). */
  source: 'llm' | 'fallback';
}
