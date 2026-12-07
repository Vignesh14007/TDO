import { test, expect } from '../support/fixtures';
import { Api, addDays } from '../support/api';
import { shortDate } from '../support/dates';
import type { Page } from '@playwright/test';

async function openInsights(page: Page) {
  await page.goto('/#insights');
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

const sentence = (page: Page) => page.locator('main div[aria-live="polite"] p').first();

test.describe('Insights', () => {
  test('empty account shows the empty state', async ({ app: page }) => {
    await openInsights(page);
    await expect(page.getByText('Insights appear once you’ve completed a few tasks.')).toBeVisible();
  });

  test('all 4 ranges: the summary sentence matches the API', async ({ app: page, account }) => {
    const today = account.today();
    const offsets = [0, 0, -1, -5, -10, -20, -40, -80];
    const tasks = await Api.pool(offsets.map((o, i) => () => account.createTask({ title: `Ins ${i}`, task_date: addDays(today, o) })));
    // Complete about half of them
    for (const t of tasks.filter((_, i) => i % 2 === 0)) await account.complete(t.id);
    await openInsights(page);
    for (const days of [7, 14, 30, 90]) {
      await page.getByRole('radiogroup', { name: 'Range' }).getByRole('radio', { name: `${days} days` }).click();
      await expect(sentence(page)).toContainText(`in the last ${days} days`);
      await page.waitForLoadState('networkidle');
      const a = await account.get('/analytics', { days });
      const pct = a.total_tasks > 0 ? Math.round((a.completed_tasks / a.total_tasks) * 100) : 0;
      const worked = a.daily_metrics.filter((d: any) => d.completed > 0).length;
      await expect(sentence(page)).toHaveText(
        `You finished ${pct}% of your planned tasks in the last ${days} days, and worked on ${worked} of those ${worked === 1 ? 'day' : 'days'}.`,
      );
      expect(a.daily_metrics.length).toBe(days);
    }
  });

  test('the chart draws a bar for a day with 1 completed task', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Single done' });
    await account.complete(t.id);
    await openInsights(page);
    const col = page.getByRole('img', { name: `${shortDate(account.today())}: 1 done, 0 to do` });
    await expect(col).toBeVisible();
    const bar = col.locator('div.bg-day-sun');
    await expect(bar).toHaveCount(1);
    const box = await bar.boundingBox();
    expect(box!.height).toBeGreaterThan(10);
  });

  test('category and priority breakdowns', async ({ app: page, account }) => {
    const a = await account.createTask({ title: 'W1', category: 'work', priority: 'high' });
    await account.createTask({ title: 'W2', category: 'work', priority: 'low' });
    await account.createTask({ title: 'H1', category: 'home', priority: 'low' });
    await account.complete(a.id);
    await openInsights(page);
    const byCat = page.getByRole('region', { name: 'By category' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'By category' }) }));
    await expect(byCat.getByRole('img', { name: /^work: 1 done, 1 not done$/i })).toBeVisible();
    await expect(byCat.getByRole('img', { name: /^home: 0 done, 1 not done$/i })).toBeVisible();
    const byPri = page.locator('section', { has: page.getByRole('heading', { name: 'By priority' }) });
    await expect(byPri.getByRole('img', { name: 'High: 1 done, 0 not done' })).toBeVisible();
    await expect(byPri.getByRole('img', { name: 'Medium: 0 done, 0 not done' })).toBeVisible();
    await expect(byPri.getByRole('img', { name: 'Low: 0 done, 2 not done' })).toBeVisible();
    // Labels are shown capitalised, like elsewhere in the app
    await expect(byCat.locator('span.truncate', { hasText: /^Work$/ })).toBeVisible();
  });

  test('estimate accuracy: before and after 5 recorded times', async ({ app: page, account }) => {
    const first = await account.createTask({ title: 'Est 0', duration: 30 });
    await account.complete(first.id);
    await openInsights(page);
    const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Estimate accuracy' }) });
    await expect(panel).toContainText('0 of 5 needed.');

    const more = await Api.pool([1, 2, 3, 4].map((i) => () => account.createTask({ title: `Est ${i}`, duration: 30 })));
    for (const t of more) await account.complete(t.id);
    for (const t of [first, ...more]) await account.setActual(t.id, 60);
    await page.reload();
    await openInsights(page);
    await expect(panel).toContainText('Overall, tasks take you 2× your estimate (5 tasks).');
    await expect(panel).toContainText('General: 2× (5 tasks)');
  });
});
