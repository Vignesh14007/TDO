export interface User {
  id: number;
  email: string;
  name: string;
  is_active: boolean;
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
  created_at: string;
  updated_at: string;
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
  today_tasks: Task[];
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
  tasks: Task[];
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
