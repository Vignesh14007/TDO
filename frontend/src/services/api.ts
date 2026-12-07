import axios, { AxiosError } from 'axios';
import {
  AuthResponse,
  User,
  Goal,
  Task,
  TaskCreatePayload,
  TaskOccurrence,
  TaskSeries,
  DashboardData,
  StreakSummary,
  HistoryResponse,
  AnalyticsData,
  TaskUpdatePayload,
  GoalUpdatePayload,
  HistoryPeriod,
  PlannerToday,
  TriageDecision,
  TriageList,
  TriageResult,
  CaptureResult,
} from '../types';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to attach JWT Bearer token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('tdo_token');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (config.headers) {
    config.headers['X-Timezone'] = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  return config;
});

// Response interceptor to handle 401s gracefully
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('tdo_token');
      localStorage.removeItem('tdo_user');
      window.dispatchEvent(new Event('tdo_auth_reset'));
    }
    return Promise.reject(error);
  }
);

export const authService = {
  register: (data: { email: string; name: string; password: string }) =>
    api.post<AuthResponse>('/auth/register', data),
  login: (data: { email: string; password: string }) =>
    api.post<AuthResponse>('/auth/login', data),
  logout: () => api.post('/auth/logout'),
};

export const userService = {
  getProfile: () => api.get<User>('/users/me'),
  updateProfile: (data: {
    name?: string;
    email?: string;
    password?: string;
    current_password?: string;
    day_start_minute?: number;
    day_end_minute?: number;
  }) =>
    api.put<User>('/users/me', data),
};

export const goalService = {
  list: (status?: string) =>
    api.get<Goal[]>('/goals', { params: { status } }),
  get: (id: number) => api.get<Goal>(`/goals/${id}`),
  create: (data: Partial<Goal>) => api.post<Goal>('/goals', data),
  update: (id: number, data: GoalUpdatePayload) => api.put<Goal>(`/goals/${id}`, data),
  delete: (id: number) => api.delete(`/goals/${id}`),
};

export const taskService = {
  list: (params?: {
    status?: string;
    priority?: string;
    category?: string;
    goal_id?: number;
    date?: string;
    start_date?: string;
    end_date?: string;
    search?: string;
    sort_by?: string;
    sort_order?: string;
    limit?: number;
    offset?: number;
  }) => api.get<TaskOccurrence[]>('/tasks', { params }),
  /** Every repeating task, whatever its dates. */
  series: (params?: { search?: string; priority?: string; category?: string; goal_id?: number }) =>
    api.get<TaskSeries[]>('/tasks/series', { params }),
  get: (id: number) => api.get<Task>(`/tasks/${id}`),
  create: (data: TaskCreatePayload) => api.post<Task>('/tasks', data),
  update: (id: number, data: TaskUpdatePayload) => api.put<Task>(`/tasks/${id}`, data),
  delete: (id: number) => api.delete(`/tasks/${id}`),
  /** For a repeating task, pass the day (YYYY-MM-DD); one-off tasks ignore it. */
  complete: (id: number, date?: string) =>
    api.post<Task>(`/tasks/${id}/complete`, null, { params: date ? { date } : undefined }),
  uncomplete: (id: number, date?: string) =>
    api.post<Task>(`/tasks/${id}/uncomplete`, null, { params: date ? { date } : undefined }),
  /** Minutes a completed task really took (null clears). For a repeating task, pass the day. */
  setActualTime: (id: number, minutes: number | null, date?: string) =>
    api.put<TaskOccurrence>(`/tasks/${id}/actual-time`, { actual_minutes: minutes, date: date ?? null }),
};

export const plannerService = {
  today: () => api.get<PlannerToday>('/planner/today'),
  /** Move pending one-off tasks to another day, all or nothing. */
  move: (taskIds: number[], toDate: string) =>
    api.post<Task[]>('/planner/move', { task_ids: taskIds, to_date: toDate }),
  /** Leftovers: pending one-off tasks dated before today. */
  triage: () => api.get<TriageList>('/planner/triage'),
  /** Apply triage decisions, all or nothing; returns the updated tasks and today's plan. */
  decide: (decisions: TriageDecision[]) => api.post<TriageResult>('/planner/triage', { decisions }),
};

export const captureService = {
  /** Read a typed note into task drafts. Saves nothing. */
  parse: (text: string) => api.post<CaptureResult>('/capture/parse', { text }),
};

export const dashboardService = {
  get: () => api.get<DashboardData>('/dashboard'),
};

export const streakService = {
  get: () => api.get<StreakSummary>('/streaks'),
};

export const historyService = {
  get: (params?: {
    period?: HistoryPeriod;
    start_date?: string;
    end_date?: string;
    status?: string;
    category?: string;
    limit?: number;
    offset?: number;
  }) => api.get<HistoryResponse>('/history', { params }),
};

export const analyticsService = {
  get: (days: number = 30) =>
    api.get<AnalyticsData>('/analytics', { params: { days } }),
};

export default api;
