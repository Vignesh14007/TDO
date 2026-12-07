import { test, expect, waitForToday } from '../support/fixtures';
import { shortDate } from '../support/dates';
import type { Page } from '@playwright/test';
import type { Api } from '../support/api';

const section = (page: Page) => page.getByRole('region', { name: /left over$/ });
const fitLine = (page: Page) => page.getByText(/^Your plan (fits|needs)/);

async function seedLeftover(account: Api, title = 'Old leftover', duration: number | null = 60) {
  const t = await account.createTask({ title, task_date: account.today(-2), duration });
  return t;
}

async function reloadToday(page: Page) {
  await page.reload();
  await waitForToday(page);
}

test.describe('Leftovers (morning triage)', () => {
  test('a past-dated pending task shows in Leftovers', async ({ app: page, account }) => {
    await seedLeftover(account);
    await reloadToday(page);
    await expect(section(page)).toBeVisible();
    await expect(section(page).getByRole('heading')).toHaveText('1 task left over');
    await expect(section(page).getByText(`from ${shortDate(account.today(-2))}`)).toBeVisible();
    await expect(section(page).getByText(/~1h/)).toBeVisible();
  });

  test('Do today moves it to today, updates the fit, and Undo puts it back', async ({ app: page, account }) => {
    const t = await seedLeftover(account);
    await reloadToday(page);
    await expect(fitLine(page)).toHaveCount(0); // nothing planned today yet
    await section(page).getByRole('button', { name: 'Do today: Old leftover' }).click();
    await expect(page.getByRole('status').filter({ hasText: '“Old leftover” moved to today.' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Old leftover' })).toBeVisible();
    await expect(fitLine(page)).toContainText('1h');
    expect((await account.get(`/tasks/${t.id}`)).task_date).toBe(account.today());

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(section(page).getByRole('button', { name: 'Do today: Old leftover' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Old leftover' })).toHaveCount(0);
    expect((await account.get(`/tasks/${t.id}`)).task_date).toBe(account.today(-2));
    await expect(fitLine(page)).toHaveCount(0);
  });

  test('Pick a date moves it to a later day (and rejects today)', async ({ app: page, account, guard }) => {
    const t = await seedLeftover(account);
    await reloadToday(page);
    await section(page).getByRole('button', { name: 'Pick a date: Old leftover' }).click();
    const date = section(page).getByLabel('New date for Old leftover');
    await expect(date).toHaveValue(account.today(1));
    await date.fill(account.today());
    await section(page).getByRole('button', { name: 'Move' }).click();
    await expect(section(page).getByRole('alert')).toHaveText('Pick a day after today.');
    await date.fill(account.today(3));
    await section(page).getByRole('button', { name: 'Move' }).click();
    await expect(page.getByRole('status').filter({ hasText: `moved to ${shortDate(account.today(3))}` })).toBeVisible();
    expect((await account.get(`/tasks/${t.id}`)).task_date).toBe(account.today(3));
    void guard;
  });

  test('Shrink halves the estimate and moves it to today', async ({ app: page, account }) => {
    const t = await seedLeftover(account, 'Shrinkable', 60);
    await reloadToday(page);
    await section(page).getByRole('button', { name: 'Shrink: Shrinkable' }).click();
    const input = section(page).getByLabel(/New estimate for Shrinkable/);
    await expect(input).toHaveValue('30');
    await input.fill('60');
    await section(page).getByRole('button', { name: 'Shrink', exact: true }).click();
    await expect(section(page).getByRole('alert')).toHaveText('Enter 1 to 59 minutes.');
    await input.fill('25');
    await section(page).getByRole('button', { name: 'Shrink', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'shrunk to 25 min and moved to today' })).toBeVisible();
    expect(await account.get(`/tasks/${t.id}`)).toMatchObject({ duration: 25, task_date: account.today() });
    await expect(fitLine(page)).toContainText('25m');
  });

  test('Drop cancels it; Undo restores it', async ({ app: page, account }) => {
    const t = await seedLeftover(account, 'Droppable');
    await reloadToday(page);
    await section(page).getByRole('button', { name: 'Drop: Droppable' }).click();
    await expect(page.getByText('Leftovers sorted.')).toBeVisible();
    expect((await account.get(`/tasks/${t.id}`)).status).toBe('cancelled');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(section(page).getByRole('button', { name: 'Drop: Droppable' })).toBeVisible();
    expect(await account.get(`/tasks/${t.id}`)).toMatchObject({ status: 'pending', task_date: account.today(-2) });
  });

  test('"Later" hides Leftovers for the rest of the day', async ({ app: page, account }) => {
    await seedLeftover(account);
    await reloadToday(page);
    await section(page).getByRole('button', { name: 'Later: hide leftovers for today' }).click();
    await expect(section(page)).toHaveCount(0);
    await reloadToday(page);
    await expect(section(page)).toHaveCount(0);
    // "Sort leftovers" on Tasks brings it back
    await page.goto('/#tasks');
    await page.getByRole('link', { name: 'Sort leftovers' }).click();
    await expect(page).toHaveURL(/#today$/);
    await expect(section(page)).toBeVisible();
  });

  test('a task without an estimate can’t be shrunk and says it isn’t counted', async ({ app: page, account }) => {
    await seedLeftover(account, 'No estimate leftover', null);
    await reloadToday(page);
    await expect(section(page).getByRole('button', { name: 'Shrink: No estimate leftover' })).toHaveCount(0);
    await expect(section(page).locator('span.sr-only', { hasText: 'No estimate, so not counted' })).toBeAttached();
  });
});
