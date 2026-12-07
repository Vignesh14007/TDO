import { test, expect } from '../support/fixtures';
import { daysInMonth, longDate, monthTitle } from '../support/dates';
import { addDays } from '../support/api';
import type { Page } from '@playwright/test';

const cell = (page: Page, iso: string) => page.locator(`[data-date="${iso}"]`);
const panel = (page: Page) => page.getByRole('region', { name: /^\w+day, \d+ \w+$/ });
const monthHeading = (page: Page) => page.getByRole('heading', { level: 1 });

async function openCalendar(page: Page) {
  await page.goto('/#calendar');
  await expect(monthHeading(page)).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

const addMonths = (iso: string, n: number) => {
  const [y, m] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

test.describe('Calendar', () => {
  test('month navigation and the Today button', async ({ app: page, account }) => {
    const today = account.today();
    await openCalendar(page);
    await expect(monthHeading(page)).toHaveText(`Calendar, ${monthTitle(today)}`);
    await expect(cell(page, today)).toHaveAttribute('aria-current', 'date');
    await expect(cell(page, today)).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(monthHeading(page)).toHaveText(`Calendar, ${monthTitle(addMonths(today, 1))}`);
    await expect(cell(page, addMonths(today, 1))).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(monthHeading(page)).toHaveText(`Calendar, ${monthTitle(addMonths(today, -1))}`);

    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(monthHeading(page)).toHaveText(`Calendar, ${monthTitle(today)}`);
    await expect(cell(page, today)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page).getByRole('heading')).toHaveText(longDate(today, ', '));
  });

  test('arrow keys move the selection (and across months)', async ({ app: page, account }) => {
    const today = account.today();
    await openCalendar(page);
    await cell(page, today).focus();
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, addDays(today, 1))).toBeFocused();
    await expect(cell(page, addDays(today, 1))).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(cell(page, addDays(today, 8))).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(cell(page, addDays(today, 0))).toBeFocused();
    // Walk five weeks forward: ends in another month, which comes into view
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
    const target = addDays(today, 35);
    await expect(monthHeading(page)).toHaveText(`Calendar, ${monthTitle(target)}`);
    await expect(cell(page, target)).toBeFocused();
    await expect(panel(page).getByRole('heading')).toHaveText(longDate(target, ', '));
  });

  test('dots and labels match the tasks, including repeating days', async ({ app: page, account }) => {
    const today = account.today();
    const d2 = addDays(today, 2);
    await account.createTask({ title: 'One-off A', task_date: d2 });
    const b = await account.createTask({ title: 'One-off B', task_date: d2 });
    await account.complete(b.id);
    await account.createTask({ title: 'Daily dot', recurrence: 'daily', task_date: today, recurrence_end_date: addDays(today, 3) });
    await openCalendar(page);

    await expect(cell(page, today)).toHaveAttribute('aria-label', `${longDate(today)}, 1 task, 0 done, today`);
    await expect(cell(page, addDays(today, 1))).toHaveAttribute('aria-label', `${longDate(addDays(today, 1))}, 1 task, 0 done`);
    await expect(cell(page, d2)).toHaveAttribute('aria-label', `${longDate(d2)}, 3 tasks, 1 done`);
    await expect(cell(page, addDays(today, 4))).toHaveAttribute('aria-label', `${longDate(addDays(today, 4))}, no tasks`);
    await expect(cell(page, addDays(today, -1))).toHaveAttribute('aria-label', /no tasks/);
    await expect(cell(page, d2).locator('span.rounded-full.w-1\\.5')).toHaveCount(3);
    await expect(cell(page, addDays(today, 4)).locator('span.rounded-full.w-1\\.5')).toHaveCount(0);
  });

  test('quick-add in the day panel adds to the selected day', async ({ app: page, account }) => {
    const day = addDays(account.today(), 1);
    await openCalendar(page);
    await cell(page, day).click();
    await expect(panel(page).getByRole('heading')).toHaveText(longDate(day, ', '));
    const input = page.getByLabel(`Add a task for ${longDate(day)}`);
    await input.fill('Calendar quick');
    await input.press('Enter');
    await expect(panel(page).getByRole('checkbox', { name: 'Calendar quick' })).toBeVisible();
    await expect(cell(page, day)).toHaveAttribute('aria-label', /1 task, 0 done/);
    const t = (await account.listTasks()).find((x) => x.title === 'Calendar quick');
    expect(t?.task_date).toBe(day);
  });

  test('tick, edit and delete from the day panel', async ({ app: page, account }) => {
    const today = account.today();
    const t = await account.createTask({ title: 'Panel task', duration: 30 });
    await openCalendar(page);
    const box = panel(page).getByRole('checkbox', { name: 'Panel task' });
    await box.click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(cell(page, today)).toHaveAttribute('aria-label', /1 task, 1 done/);
    await panel(page).getByRole('group', { name: /How long did it take/ }).getByRole('button', { name: 'Skip' }).click();
    expect((await account.get(`/tasks/${t.id}`)).status).toBe('completed');

    await panel(page).getByRole('button', { name: 'Edit Panel task' }).click();
    const d = page.getByRole('dialog', { name: 'Edit task' });
    await d.getByLabel('Title').fill('Panel task edited');
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeHidden();
    await expect(panel(page).getByText('Panel task edited')).toBeVisible();

    page.once('dialog', (dlg) => dlg.accept());
    await panel(page).getByRole('button', { name: 'Delete Panel task edited' }).click();
    await expect(panel(page).getByText('Nothing planned yet.')).toBeVisible();
    await expect(cell(page, today)).toHaveAttribute('aria-label', /no tasks/);
  });

  test('a task on the 31st shows in the month view', async ({ app: page, account }) => {
    const today = account.today();
    let first = `${today.slice(0, 7)}-01`;
    let steps = 0;
    while (daysInMonth(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1) !== 31) {
      first = addMonths(first, 1);
      steps++;
    }
    const the31st = `${first.slice(0, 7)}-31`;
    await account.createTask({ title: 'On the 31st', task_date: the31st });
    await openCalendar(page);
    for (let i = 0; i < steps; i++) await page.getByRole('button', { name: 'Next month' }).click();
    await expect(cell(page, the31st)).toHaveAttribute('aria-label', `${longDate(the31st)}, 1 task, 0 done`);
    await cell(page, the31st).click();
    await expect(panel(page).getByRole('checkbox', { name: 'On the 31st' })).toBeVisible();
  });
});
