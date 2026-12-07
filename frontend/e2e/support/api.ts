import { APIRequestContext, APIResponse, request } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:8000/api/v1';
export const DEFAULT_PASSWORD = 'QaPassw0rd!';

export interface ApiUser {
  id: number;
  email: string;
  name: string;
  day_start_minute: number;
  day_end_minute: number;
  [k: string]: unknown;
}

export interface ApiTask {
  id: number;
  title: string;
  task_date: string;
  status: string;
  priority: string;
  category: string;
  duration: number | null;
  recurrence: string;
  goal_id: number | null;
  [k: string]: unknown;
}

/** Today (YYYY-MM-DD) in an IANA timezone. */
export function todayIn(tz: string, offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Weekday of an ISO date, Monday = 0. */
export function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

let seq = 0;
/** A unique fake client IP. TEST-ONLY workaround: the backend rate-limits register/login
 *  to 5/min per IP and trusts the client-supplied True-Client-IP header (see BUG_REPORT). */
export function fakeIp(): string {
  seq += 1;
  const r = () => Math.floor(Math.random() * 250) + 1;
  return `10.${r()}.${(process.pid + seq) % 250}.${r()}`;
}

export function uniqueEmail(): string {
  return `qa+${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`;
}

async function json<T>(res: APIResponse, what: string): Promise<T> {
  if (!res.ok()) {
    throw new Error(`${what} failed: ${res.status()} ${await res.text()}`);
  }
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

export class Api {
  constructor(
    readonly ctx: APIRequestContext,
    public token: string,
    public user: ApiUser,
    readonly password: string,
    readonly tz: string,
  ) {}

  private headers() {
    return { Authorization: `Bearer ${this.token}`, 'X-Timezone': this.tz };
  }

  today(offsetDays = 0) {
    return todayIn(this.tz, offsetDays);
  }

  async raw(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, opts: { params?: Record<string, any>; data?: unknown } = {}) {
    return this.ctx.fetch(`${API_URL}${path}`, {
      method,
      headers: this.headers(),
      params: opts.params,
      data: opts.data as any,
    });
  }

  async get<T = any>(path: string, params?: Record<string, any>): Promise<T> {
    return json<T>(await this.raw('GET', path, { params }), `GET ${path}`);
  }
  async post<T = any>(path: string, data?: unknown, params?: Record<string, any>): Promise<T> {
    return json<T>(await this.raw('POST', path, { data, params }), `POST ${path}`);
  }
  async put<T = any>(path: string, data?: unknown): Promise<T> {
    return json<T>(await this.raw('PUT', path, { data }), `PUT ${path}`);
  }
  async del(path: string): Promise<void> {
    await json(await this.raw('DELETE', path), `DELETE ${path}`);
  }

  createTask(t: Partial<ApiTask> & { title: string; [k: string]: unknown }): Promise<ApiTask> {
    return this.post<ApiTask>('/tasks', { task_date: this.today(), priority: 'medium', category: 'general', ...t });
  }

  /** All one-off tasks plus repeating ones for the next 14 days (the API's default window). */
  listTasks(params?: Record<string, any>): Promise<ApiTask[]> {
    return this.get<ApiTask[]>('/tasks', { limit: 500, ...params });
  }

  createGoal(g: { title: string; [k: string]: unknown }) {
    return this.post('/goals', { status: 'active', progress: 0, ...g });
  }

  complete(id: number, date?: string) {
    return this.post(`/tasks/${id}/complete`, undefined, date ? { date } : undefined);
  }

  setActual(id: number, minutes: number, date?: string) {
    return this.put(`/tasks/${id}/actual-time`, { actual_minutes: minutes, date: date ?? null });
  }

  setDayWindow(start: number, end: number) {
    return this.put('/users/me', { day_start_minute: start, day_end_minute: end });
  }

  /** Run async jobs a few at a time (the dev DB is remote; keep the pool happy). */
  static async pool<T>(jobs: (() => Promise<T>)[], size = 8): Promise<T[]> {
    const out: T[] = new Array(jobs.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(size, jobs.length) }, async () => {
        while (next < jobs.length) {
          const i = next++;
          out[i] = await jobs[i]();
        }
      }),
    );
    return out;
  }
}

/** Register a brand-new qa+<timestamp>@example.com account through the API. */
export async function registerAccount(tz = 'Asia/Kolkata', name = 'QA Tester'): Promise<Api> {
  const ctx = await request.newContext();
  const email = uniqueEmail();
  const res = await ctx.post(`${API_URL}/auth/register`, {
    headers: { 'True-Client-IP': fakeIp(), 'X-Timezone': tz },
    data: { email, name, password: DEFAULT_PASSWORD },
  });
  const body = await json<{ user: ApiUser; token: { access_token: string } }>(res, 'register');
  return new Api(ctx, body.token.access_token, body.user, DEFAULT_PASSWORD, tz);
}
