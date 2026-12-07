import { test as base, expect, Page, TestInfo } from '@playwright/test';
import { Api, API_URL, fakeIp, registerAccount } from './api';

/* ------------------------------------------------------------------ */
/* Console / network guard (test case 16)                              */
/* ------------------------------------------------------------------ */

export interface Problem {
  kind: 'console' | 'pageerror' | 'requestfailed' | 'http';
  text: string;
  url?: string;
}

export class Guard {
  problems: Problem[] = [];
  private allowed: RegExp[] = [];
  private disabled = false;

  /** Expected errors in this test (deliberate 4xx, aborted routes …). */
  allow(...patterns: RegExp[]) {
    this.allowed.push(...patterns);
  }
  /** For the deliberate-failure tests (backend down, etc.). */
  disable() {
    this.disabled = true;
  }

  attach(page: Page) {
    page.on('console', (m) => {
      if (m.type() === 'error') this.problems.push({ kind: 'console', text: m.text(), url: m.location().url });
    });
    page.on('pageerror', (e) => this.problems.push({ kind: 'pageerror', text: `${e.name}: ${e.message}` }));
    page.on('requestfailed', (r) => {
      const err = r.failure()?.errorText ?? '';
      // Requests cancelled by a reload/navigation are not app failures.
      if (err.includes('ERR_ABORTED')) return;
      this.problems.push({ kind: 'requestfailed', text: `${r.method()} ${r.url()} ${err}`, url: r.url() });
    });
    page.on('response', (r) => {
      if (r.url().startsWith(API_URL) && r.status() >= 400) {
        this.problems.push({ kind: 'http', text: `${r.status()} ${r.request().method()} ${r.url()}`, url: r.url() });
      }
    });
  }

  unexpected(): Problem[] {
    if (this.disabled) return [];
    return this.problems.filter((p) => !this.allowed.some((re) => re.test(`${p.text} ${p.url ?? ''}`)));
  }
}

/* ------------------------------------------------------------------ */
/* Session helpers                                                     */
/* ------------------------------------------------------------------ */

/** Put the account's token in localStorage once per tab (reloads and logouts are left alone). */
export async function seedSession(page: Page, api: Api) {
  await page.addInitScript(
    ([token, user]) => {
      if (!sessionStorage.getItem('qa_seeded')) {
        localStorage.setItem('tdo_token', token);
        localStorage.setItem('tdo_user', user);
        sessionStorage.setItem('qa_seeded', '1');
      }
    },
    [api.token, JSON.stringify(api.user)] as const,
  );
}

export async function waitForToday(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByText('Loading today…')).toHaveCount(0);
  // Arc headline is rendered once the dashboard is in.
  await expect(page.getByRole('img', { name: /tasks done|No tasks planned|tasks planned yet/i }).first()).toBeVisible();
}

export async function openRoute(page: Page, route: string) {
  await page.goto(`/#${route}`);
}

export const isMobile = (testInfo: TestInfo) => testInfo.project.name === 'mobile';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

type Fixtures = {
  guard: Guard;
  account: Api;
  /** A page signed in as `account`, on Today, loaded. */
  app: Page;
};

export const test = base.extend<Fixtures>({
  guard: [
    async ({ page }, use, testInfo) => {
      const g = new Guard();
      g.attach(page);
      // Spread the UI's own register/login calls over fake IPs (5/min limit per IP).
      await page.context().setExtraHTTPHeaders({ 'True-Client-IP': fakeIp() });
      await use(g);
      const bad = g.unexpected();
      if (bad.length > 0) {
        await testInfo.attach('console-and-network-problems', {
          body: JSON.stringify(bad, null, 2),
          contentType: 'application/json',
        });
        throw new Error(
          `Console/network problems (case 16):\n${bad.map((p) => `  [${p.kind}] ${p.text}`).join('\n')}`,
        );
      }
    },
    { auto: true },
  ],

  account: async ({}, use, testInfo) => {
    const tz = (testInfo.project.use.timezoneId as string) ?? 'Asia/Kolkata';
    const api = await registerAccount(tz);
    await use(api);
    await api.ctx.dispose();
  },

  app: async ({ page, account }, use) => {
    await seedSession(page, account);
    await page.goto('/#today');
    await waitForToday(page);
    await use(page);
  },
});

export { expect };
