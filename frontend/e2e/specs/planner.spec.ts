import { test, expect, waitForToday } from '../support/fixtures';
import type { Page } from '@playwright/test';

const fitPanel = (page: Page) => page.getByRole('region', { name: 'Make today fit' });

async function seedOverfull(account: import('../support/api').Api) {
  // 1500 min of work: more than any day window can hold.
  const high = await account.createTask({ title: 'Big high task', priority: 'high', duration: 600 });
  const lowA = await account.createTask({ title: 'Low task A', priority: 'low', duration: 500 });
  const lowB = await account.createTask({ title: 'Low task B', priority: 'low', duration: 400 });
  return { high, lowA, lowB };
}

test.describe('Planner', () => {
  test('overfull day: fit line, Make today fit, move, Undo', async ({ app: page, account }) => {
    const { lowA, lowB } = await seedOverfull(account);
    await page.reload();
    await waitForToday(page);
    await expect(page.getByText(/^Your plan needs 25h, but .+ is left\.$/)).toBeVisible();
    const panel = fitPanel(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('checkbox', { name: /Low task A/ })).toBeChecked();

    const plan = await account.get('/planner/today');
    const suggested: number[] = plan.suggestions.map((s: any) => s.task_id);
    expect(suggested.slice(0, 2)).toEqual([lowA.id, lowB.id]); // low first, longest first

    const moveBtn = panel.getByRole('button', { name: /^Move \d+ tasks? to tomorrow$/ });
    const n = suggested.length;
    await expect(moveBtn).toHaveText(`Move ${n} ${n === 1 ? 'task' : 'tasks'} to tomorrow`);
    await moveBtn.click();
    await expect(page.getByRole('status').filter({ hasText: /Moved \d+ tasks? to tomorrow\./ })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Low task A', exact: true })).toHaveCount(0);
    const tomorrow = account.today(1);
    expect((await account.get(`/tasks/${lowA.id}`)).task_date).toBe(tomorrow);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('checkbox', { name: 'Low task A', exact: true })).toBeVisible();
    expect((await account.get(`/tasks/${lowA.id}`)).task_date).toBe(account.today());
  });

  test('unticking a suggestion updates the preview and moves only the ticked ones', async ({ app: page, account }) => {
    const { lowA, lowB } = await seedOverfull(account);
    await page.reload();
    await waitForToday(page);
    const panel = fitPanel(page);
    await panel.getByRole('checkbox', { name: /Low task B/ }).uncheck();
    await expect(panel.getByText(/^Moving \d+ tasks? frees/)).toBeVisible();
    await panel.getByRole('button', { name: /^Move \d+ tasks? to tomorrow$/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /Moved/ })).toBeVisible();
    expect((await account.get(`/tasks/${lowA.id}`)).task_date).toBe(account.today(1));
    expect((await account.get(`/tasks/${lowB.id}`)).task_date).toBe(account.today());
  });

  test('"Keep my plan" hides the suggestions and persists after reload', async ({ app: page, account }) => {
    await seedOverfull(account);
    await page.reload();
    await waitForToday(page);
    await fitPanel(page).getByRole('button', { name: 'Keep my plan' }).click();
    await expect(fitPanel(page)).toHaveCount(0);
    await page.reload();
    await waitForToday(page);
    await expect(page.getByText(/^Your plan needs/)).toBeVisible();
    await expect(fitPanel(page)).toHaveCount(0);
  });

  test('actual-time prompt: chip saves and the row shows "est., took"', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Timed task', duration: 30 });
    await page.reload();
    await waitForToday(page);
    await page.getByRole('checkbox', { name: 'Timed task' }).click();
    const prompt = page.getByRole('group', { name: /How long did it take\?/ });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('button')).toHaveText(['30 min', '45 min', '1h', 'Other', 'Skip']);
    await prompt.getByRole('button', { name: '45 min' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved: 45 min' })).toBeVisible();
    await expect(page.getByText('est. 30 min, took 45 min')).toBeVisible();
    expect((await account.get(`/tasks/${t.id}`)).actual_minutes).toBe(45);
  });

  test('actual-time prompt: Other validates and saves', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Other time task', duration: 20 });
    await page.reload();
    await waitForToday(page);
    await page.getByRole('checkbox', { name: 'Other time task' }).click();
    const prompt = page.getByRole('group', { name: /How long did it take\?/ });
    await prompt.getByRole('button', { name: 'Other' }).click();
    const minutes = prompt.getByLabel('Minutes');
    await expect(minutes).toBeFocused();
    await minutes.fill('0');
    await prompt.getByRole('button', { name: 'Save' }).click();
    await expect(prompt.getByRole('alert')).toHaveText('Enter whole minutes, from 1 to 1440.');
    await minutes.fill('50');
    await prompt.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('est. 20 min, took 50 min')).toBeVisible();
    expect((await account.get(`/tasks/${t.id}`)).actual_minutes).toBe(50);
  });

  test('actual-time prompt: Skip closes it and records nothing', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Skip time task', duration: 15 });
    await page.reload();
    await waitForToday(page);
    const box = page.getByRole('checkbox', { name: 'Skip time task' });
    await box.click();
    const prompt = page.getByRole('group', { name: /How long did it take\?/ });
    await prompt.getByRole('button', { name: 'Skip' }).click();
    await expect(prompt).toHaveCount(0);
    expect((await account.get(`/tasks/${t.id}`)).actual_minutes).toBeNull();
    await expect(page.getByText(/took/)).toHaveCount(0);
  });

  test('actual-time for a repeating task is stored on that day', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Daily timed', recurrence: 'daily', duration: 10 });
    await page.reload();
    await waitForToday(page);
    await page.getByRole('checkbox', { name: 'Daily timed' }).click();
    await page.getByRole('group', { name: /How long did it take\?/ }).getByRole('button', { name: '15 min' }).click();
    await expect(page.getByText('est. 10 min, took 15 min')).toBeVisible();
    const day = (await account.listTasks({ date: account.today() })).find((x) => x.id === t.id)!;
    expect(day.actual_minutes).toBe(15);
  });

  test('unestimated tasks line and "Add estimates"', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'No estimate task', duration: null });
    await account.createTask({ title: 'Estimated task', duration: 30 });
    await page.reload();
    await waitForToday(page);
    await expect(page.getByText('1 task has no time estimate, so it isn’t counted.')).toBeVisible();
    await page.getByRole('button', { name: 'Add estimates' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit task' });
    await expect(dialog.getByLabel('Title')).toHaveValue('No estimate task');
    await dialog.getByLabel('Duration in minutes').fill('20');
    await dialog.getByRole('button', { name: 'Save task' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/has no time estimate/)).toHaveCount(0);
    expect((await account.get(`/tasks/${t.id}`)).duration).toBe(20);
    await expect(page.getByText(/^Your plan fits: 50m of work/)).toBeVisible();
  });
});
