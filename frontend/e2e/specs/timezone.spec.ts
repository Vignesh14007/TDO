import { test, expect, waitForToday, seedSession } from '../support/fixtures';
import { API_URL, todayIn } from '../support/api';
import { longDate, shortDate } from '../support/dates';

// Runs only in the "tz-new-york" project (browser timezone America/New_York).
test.describe('Timezone (America/New_York)', () => {
  test('the browser really is in New York and tells the server', async ({ page, account }) => {
    expect(account.tz).toBe('America/New_York');
    const headers: string[] = [];
    page.on('request', (r) => r.url().startsWith(API_URL) && headers.push(r.headers()['x-timezone']));
    await seedSession(page, account);
    await page.goto('/#today');
    await waitForToday(page);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe('America/New_York');
    expect(headers.length).toBeGreaterThan(0);
    expect(new Set(headers)).toEqual(new Set(['America/New_York']));
  });

  test('"today" on Today, the planner and quick-add use the New York date', async ({ app: page, account }) => {
    const today = todayIn('America/New_York');
    await expect(page.getByText(longDate(today, ', '), { exact: true })).toBeVisible();
    const plan = await account.get('/planner/today');
    expect(plan.date).toBe(today);
    await page.getByLabel('Add a task for today').fill('NY quick add');
    await page.getByLabel('Add a task for today').press('Enter');
    await expect(page.getByRole('checkbox', { name: 'NY quick add' })).toBeVisible();
    const t = (await account.listTasks()).find((x) => x.title === 'NY quick add');
    expect(t?.task_date).toBe(today);
    // The habit grid's last cell is New York's today
    await expect(page.getByRole('img', { name: `${shortDate(today)}: 0 tasks done` })).toBeVisible();
  });

  test('the calendar highlights the New York date', async ({ app: page }) => {
    const today = todayIn('America/New_York');
    await page.goto('/#calendar');
    const current = page.locator('[aria-current="date"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('data-date', today);
    await expect(page.getByRole('region', { name: longDate(today, ', ') })).toBeVisible();
  });

  test('a task dated New York’s yesterday is a leftover; today’s is not', async ({ app: page, account }) => {
    const today = todayIn('America/New_York');
    await account.createTask({ title: 'NY today task', task_date: today });
    await account.createTask({ title: 'NY yesterday task', task_date: todayIn('America/New_York', -1) });
    await page.reload();
    await waitForToday(page);
    const leftovers = page.getByRole('region', { name: /left over$/ });
    await expect(leftovers.getByText('NY yesterday task')).toBeVisible();
    await expect(leftovers.getByText('NY today task')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'NY today task' })).toBeVisible();
  });
});
