import { test, expect } from '../support/fixtures';
import { Api, addDays, weekdayIndex } from '../support/api';
import type { Page } from '@playwright/test';

async function openHistory(page: Page) {
  await page.goto('/#history');
  await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  await expect(page.getByText('Loading history…')).toHaveCount(0);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

const rows = (page: Page) => page.locator('main section li');
const summary = (page: Page) => page.getByRole('list', { name: 'Summary' });

async function readSummary(page: Page) {
  const items = await summary(page).getByRole('listitem').allTextContents();
  const n = (i: number) => Number(items[i].trim().split(/\s/)[0]);
  return { total: n(0), done: n(1), todo: n(2), cancelled: n(3), focused: items[4] };
}

async function waitSettled(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

test.describe('History', () => {
  test('periods: Today, This week, This month, All time', async ({ app: page, account }) => {
    const today = account.today();
    const dates = [today, addDays(today, -3), addDays(today, -10), addDays(today, -40)];
    for (const [i, d] of dates.entries()) await account.createTask({ title: `Hist ${i}`, task_date: d });
    const weekStart = addDays(today, -weekdayIndex(today));
    const monthStart = `${today.slice(0, 7)}-01`;
    const expected = {
      Today: dates.filter((d) => d === today).length,
      'This week': dates.filter((d) => d >= weekStart && d <= today).length,
      'This month': dates.filter((d) => d >= monthStart && d <= today).length,
      'All time': dates.length,
    };
    await openHistory(page);
    for (const [label, count] of Object.entries(expected)) {
      await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: label }).click();
      await waitSettled(page);
      if (count === 0) {
        await expect(page.getByText('No tasks in this period.')).toBeVisible();
      } else {
        await expect(rows(page)).toHaveCount(count);
        expect((await readSummary(page)).total).toBe(count);
      }
    }
  });

  test('custom range, including an invalid one', async ({ app: page, account }) => {
    const today = account.today();
    await account.createTask({ title: 'In range', task_date: addDays(today, -5) });
    await account.createTask({ title: 'Out of range', task_date: addDays(today, -20) });
    await openHistory(page);
    await page.getByRole('button', { name: 'Custom range' }).click();
    await page.getByLabel('From', { exact: true }).fill(addDays(today, -7));
    await page.getByLabel('To', { exact: true }).fill(addDays(today, -1));
    await waitSettled(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('In range');
    await page.getByLabel('To', { exact: true }).fill(addDays(today, -30));
    await expect(page.getByText('To must be on or after From.')).toBeVisible();
  });

  test('summary numbers match the listed tasks', async ({ app: page, account }) => {
    const ids = await Api.pool(
      ['S1', 'S2', 'S3', 'S4', 'S5'].map((t, i) => () => account.createTask({ title: t, task_date: account.today(-i), duration: 30 })),
    );
    await account.complete(ids[0].id);
    await account.complete(ids[1].id);
    await account.put(`/tasks/${ids[2].id}`, { status: 'cancelled' });
    await openHistory(page);
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'All time' }).click();
    await waitSettled(page);
    const s = await readSummary(page);
    const listed = await rows(page).count();
    const checked = await page.locator('main section [role="checkbox"][aria-checked="true"]').count();
    const cancelled = await rows(page).filter({ hasText: 'Cancelled' }).count();
    expect(s.total).toBe(listed);
    expect(s.done).toBe(checked);
    expect(s.cancelled).toBe(cancelled);
    expect(s.todo).toBe(listed - checked - cancelled);
    expect(s.focused).toContain('1h of focused time');
  });

  test('status and category filters', async ({ app: page, account }) => {
    const a = await account.createTask({ title: 'Work done', category: 'work' });
    await account.createTask({ title: 'Work todo', category: 'work' });
    await account.createTask({ title: 'Home todo', category: 'home' });
    await account.complete(a.id);
    await openHistory(page);
    await expect(rows(page)).toHaveCount(3);
    await page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: 'Done' }).click();
    await waitSettled(page);
    await expect(rows(page)).toHaveCount(1);
    expect((await readSummary(page)).total).toBe(1);
    await page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: 'All' }).click();
    await page.getByLabel('Category').selectOption('home');
    await waitSettled(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Home todo');
  });

  test('Load more (210 tasks)', async ({ app: page, account }) => {
    test.setTimeout(240_000);
    const today = account.today();
    await Api.pool(
      Array.from({ length: 210 }, (_, i) => () => account.createTask({ title: `Bulk ${i}`, task_date: addDays(today, -(i % 20)) })),
      10,
    );
    await openHistory(page);
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'All time' }).click();
    await waitSettled(page);
    await expect(rows(page)).toHaveCount(200);
    expect((await readSummary(page)).total).toBe(210);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(rows(page)).toHaveCount(210);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    // No duplicates across pages
    const titles = await page.locator('main section li p.text-day-md').allTextContents();
    expect(new Set(titles).size).toBe(210);
  });

  test('repeating days appear only up to today', async ({ app: page, account }) => {
    const today = account.today();
    await account.createTask({ title: 'Daily history', recurrence: 'daily', task_date: addDays(today, -3) });
    await openHistory(page);
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'All time' }).click();
    await waitSettled(page);
    await expect(rows(page).filter({ hasText: 'Daily history' })).toHaveCount(4);
    const headings = await page.locator('main section h2').allTextContents();
    expect(headings).not.toContain('Tomorrow');
    expect(headings[0]).toBe('Today');
  });
});
