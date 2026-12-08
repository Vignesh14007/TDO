import { test, expect, waitForToday } from '../support/fixtures';
import { API_URL } from '../support/api';
import type { Page } from '@playwright/test';

const CANNOT_REACH = 'Cannot reach the server. It may be waking up, please retry in a few seconds.';

async function backendDown(page: Page) {
  await page.route(`${API_URL}/**`, (r) => r.abort('connectionrefused'));
}

async function slowBackend(page: Page, ms = 2000) {
  await page.route(`${API_URL}/**`, async (r) => {
    await new Promise((res) => setTimeout(res, ms));
    await r.continue();
  });
}

test.describe('Errors and resilience', () => {
  const PAGES: { route: string; h1: RegExp }[] = [
    { route: 'tasks', h1: /^Tasks$/ },
    { route: 'calendar', h1: /Calendar/ },
    { route: 'goals', h1: /^Goals$/ },
    { route: 'history', h1: /^History$/ },
    { route: 'insights', h1: /^Insights$/ },
    { route: 'today', h1: /^Today$/ },
  ];

  for (const p of PAGES) {
    test(`backend down: ${p.route} shows a readable error, not a blank screen`, async ({ app: page, guard }) => {
      guard.disable();
      if (p.route === 'today') {
        await page.goto('/#tasks');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tasks');
      }
      await backendDown(page);
      await page.goto(`/#${p.route}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
      await expect(page.getByText(CANNOT_REACH).first()).toBeVisible();
      // still signed in, shell still there
      await expect(page.getByRole('button', { name: /^Account menu for/ })).toBeVisible();
    });
  }

  test('backend down: Today offers Retry and recovers when it is back', async ({ app: page, guard }) => {
    guard.disable();
    await page.goto('/#tasks');
    await backendDown(page);
    await page.goto('/#today');
    await expect(page.getByText(CANNOT_REACH).first()).toBeVisible();
    await page.unroute(`${API_URL}/**`);
    await page.getByRole('button', { name: 'Retry' }).click();
    await waitForToday(page);
  });

  test('backend down during a reload keeps you signed in', async ({ app: page, guard }) => {
    guard.disable();
    await backendDown(page);
    await page.reload();
    // A network failure is not "your session expired".
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toHaveCount(0);
    await page.unroute(`${API_URL}/**`);
    await page.reload();
    await waitForToday(page);
  });

  test('backend down: actions show an error instead of failing silently', async ({ app: page, account, guard }) => {
    guard.disable();
    await account.createTask({ title: 'Offline tick' });
    await page.reload();
    await waitForToday(page);
    await backendDown(page);
    const box = page.getByRole('checkbox', { name: 'Offline tick' });
    await box.click();
    await expect(page.getByRole('alert').filter({ hasText: CANNOT_REACH })).toBeVisible();
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await page.getByLabel('Add a task for today').fill('Offline add');
    await page.getByLabel('Add a task for today').press('Enter');
    await expect(page.locator('#today-quick-add-error')).toHaveText(CANNOT_REACH);
    await expect(page.getByLabel('Add a task for today')).toHaveValue('Offline add');
  });

  test('slow API (2 s) shows loading states on every page', async ({ app: page }) => {
    await slowBackend(page);
    await page.goto('/#tasks');
    await expect(page.getByText('Loading tasks…')).toBeVisible();
    await expect(page.getByText('No tasks yet. Plan your first one.')).toBeVisible();

    await page.goto('/#goals');
    await expect(page.getByText('Loading goals…')).toBeVisible();
    await expect(page.getByText(/^No goals yet/)).toBeVisible();

    await page.goto('/#history');
    await expect(page.getByText('Loading history…')).toBeVisible();
    await expect(page.getByText('No tasks in this period.')).toBeVisible();

    await page.goto('/#insights');
    await expect(page.locator('.animate-pulse')).toBeVisible();
    await expect(page.getByText('Insights appear once you’ve completed a few tasks.')).toBeVisible();

    await page.goto('/#calendar');
    await expect(page.locator('[aria-busy="true"]')).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

    await page.goto('/#today');
    await expect(page.getByText('Loading today…')).toBeVisible();
    await waitForToday(page);
  });

  test('slow API: the sign-in button shows progress', async ({ page, guard }) => {
    guard.allow(/401 .*\/auth\/login/, /status of 401/);
    await slowBackend(page);
    await page.goto('/');
    await page.getByLabel('Email').fill('qa-nobody@example.com');
    await page.getByLabel('Password', { exact: true }).fill('whatever-123');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Logging in…' })).toBeDisabled();
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('double-clicking Save does not create duplicate tasks', async ({ app: page, account }) => {
    await slowBackend(page, 800);
    await page.goto('/#tasks');
    await expect(page.getByText('No tasks yet. Plan your first one.')).toBeVisible();
    await page.getByRole('button', { name: 'New task' }).first().click();
    const d = page.getByRole('dialog', { name: 'New task' });
    await d.getByLabel('Title').fill('Double save');
    await d.getByRole('button', { name: 'Save task' }).dblclick();
    await expect(d).toBeHidden();
    await page.waitForLoadState('networkidle');
    expect((await account.listTasks()).filter((t) => t.title === 'Double save')).toHaveLength(1);
  });

  test('double-clicking Save goal does not create duplicate goals', async ({ app: page, account }) => {
    await slowBackend(page, 800);
    await page.goto('/#goals');
    await expect(page.getByText(/^No goals yet/)).toBeVisible();
    await page.getByRole('button', { name: 'New goal' }).first().click();
    const d = page.getByRole('dialog', { name: 'New goal' });
    await d.getByLabel('Title').fill('Double goal');
    await d.getByRole('button', { name: 'Save goal' }).dblclick();
    await expect(d).toBeHidden();
    await page.waitForLoadState('networkidle');
    expect((await account.get('/goals')).filter((g: any) => g.title === 'Double goal')).toHaveLength(1);
  });

  test('pressing Enter twice in quick-add does not create duplicates', async ({ app: page, account }) => {
    await slowBackend(page, 800);
    const input = page.getByLabel('Add a task for today');
    await input.fill('Double enter');
    await input.press('Enter');
    await input.press('Enter');
    await expect(page.getByRole('checkbox', { name: 'Double enter' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect((await account.listTasks()).filter((t) => t.title === 'Double enter')).toHaveLength(1);
  });

  test('rapid ticking on Today ends in the right state', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Rapid tick', duration: 10 });
    await page.reload();
    await waitForToday(page);
    // Real network jitter: responses come back in a different order than sent.
    let n = 0;
    await page.route(`${API_URL}/tasks/*/*complete*`, async (r) => {
      const delay = [600, 50, 400, 10, 200][n++ % 5];
      await new Promise((res) => setTimeout(res, delay));
      await r.continue();
    });
    const box = page.getByRole('checkbox', { name: 'Rapid tick' });
    for (let i = 0; i < 5; i++) await box.click({ delay: 0 });
    await page.waitForLoadState('networkidle');
    const server = (await account.get(`/tasks/${t.id}`)).status;
    const ui = await box.getAttribute('aria-checked');
    expect({ server, ui }).toEqual({ server: 'completed', ui: 'true' });
  });

  test('rapid ticking on Tasks ends in the right state', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Rapid tasks tick' });
    await page.goto('/#tasks');
    const box = page.getByRole('checkbox', { name: 'Rapid tasks tick' });
    await expect(box).toBeVisible();
    await expect(page.getByText('Loading tasks…')).toHaveCount(0);

    // Network jitter: without ordering, later clicks would land before earlier ones.
    let n = 0;
    await page.route(`${API_URL}/tasks/${t.id}/*complete*`, async (r) => {
      const delay = [400, 10, 150][n++ % 3];
      await new Promise((res) => setTimeout(res, delay));
      await r.continue();
    });

    // Wait on the network, not the UI: the 3 toggle responses, then the list refetch after them.
    const toggles: string[] = [];
    let listRefetched!: () => void;
    const refetched = new Promise<void>((resolve) => (listRefetched = resolve));
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname;
      const toggle = path.match(new RegExp(`/tasks/${t.id}/(complete|uncomplete)$`));
      if (toggle && r.request().method() === 'POST') {
        toggles.push(`${toggle[1]} ${r.status()}`);
      } else if (toggles.length === 3 && r.request().method() === 'GET' && path.endsWith('/tasks')) {
        listRefetched();
      }
    });

    for (let i = 0; i < 3; i++) await box.click({ delay: 0 });
    await refetched;
    // Sent and applied in click order.
    expect(toggles).toEqual(['complete 200', 'uncomplete 200', 'complete 200']);
    // 3 clicks = ticked; UI and server must agree
    expect((await account.get(`/tasks/${t.id}`)).status).toBe('completed');
    await expect(box).toHaveAttribute('aria-checked', 'true');
  });
});
