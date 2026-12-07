import { test, expect, waitForToday } from '../support/fixtures';

/**
 * Case 16: every test already fails on an unexpected console error or failed request
 * (see the auto `guard` fixture). This walk-through visits every page with real data
 * and does the common actions, so a clean signal exists even if other specs are skipped.
 */
test('walk every page with data: no console errors or failed requests', async ({ app: page, account }) => {
  const goal = await account.createGoal({ title: 'Console goal' });
  await account.createTask({ title: 'Console task', duration: 20, goal_id: goal.id });
  await account.createTask({ title: 'Console daily', recurrence: 'weekly', recurrence_days: 127 });
  await account.createTask({ title: 'Console leftover', task_date: account.today(-1) });
  await page.reload();
  await waitForToday(page);
  await page.getByRole('checkbox', { name: 'Console task' }).click();
  await page.getByRole('group', { name: /How long did it take/ }).getByRole('button', { name: '20 min' }).click();
  await expect(page.getByText('est. 20 min, took 20 min')).toBeVisible();

  for (const route of ['tasks', 'calendar', 'goals', 'history', 'insights', 'profile', 'today']) {
    await page.goto(`/#${route}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  await page.goto('/#insights');
  for (const r of ['7 days', '30 days', '90 days']) {
    await page.getByRole('radiogroup', { name: 'Range' }).getByRole('radio', { name: r }).click();
    await page.waitForLoadState('networkidle');
  }
  await page.goto('/#calendar');
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.waitForLoadState('networkidle');
});
