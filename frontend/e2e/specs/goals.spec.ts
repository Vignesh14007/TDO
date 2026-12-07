import { test, expect } from '../support/fixtures';
import type { Page } from '@playwright/test';

async function openGoals(page: Page) {
  await page.goto('/#goals');
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
  await expect(page.getByText('Loading goals…')).toHaveCount(0);
}

const goalRow = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title, exact: true }) });

test.describe('Goals', () => {
  test('create, edit and delete a goal; its tasks are kept and unlinked', async ({ app: page, account }) => {
    await openGoals(page);
    await expect(page.getByText(/^No goals yet\./)).toBeVisible();
    await page.getByRole('button', { name: 'New goal' }).first().click();
    const d = page.getByRole('dialog', { name: 'New goal' });
    await expect(d.getByRole('button', { name: 'Save goal' })).toBeDisabled();
    await d.getByLabel('Title').fill('Learn Rust');
    await d.getByLabel('Description').fill('Finish the book');
    await d.getByLabel('End date').fill(account.today(30));
    await d.getByRole('button', { name: 'Save goal' }).click();
    await expect(d).toBeHidden();
    await expect(goalRow(page, 'Learn Rust')).toBeVisible();
    await expect(goalRow(page, 'Learn Rust')).toContainText('Finish the book');

    const goals = await account.get('/goals');
    const goal = goals[0];
    const task = await account.createTask({ title: 'Rust chapter 1', goal_id: goal.id });

    await page.getByRole('button', { name: 'Edit Learn Rust' }).click();
    const e = page.getByRole('dialog', { name: 'Edit goal' });
    await expect(e.getByLabel('Title')).toHaveValue('Learn Rust');
    await e.getByLabel('Title').fill('Learn Rust well');
    await e.getByRole('button', { name: 'Save goal' }).click();
    await expect(e).toBeHidden();
    await expect(goalRow(page, 'Learn Rust well')).toBeVisible();

    await page.getByRole('button', { name: 'Delete Learn Rust well' }).click();
    const c = page.getByRole('dialog', { name: 'Delete this goal?' });
    await expect(c).toContainText('Its tasks will be kept and unlinked.');
    await c.getByRole('button', { name: 'Delete goal' }).click();
    await expect(c).toBeHidden();
    await expect(page.getByText(/^No goals yet\./)).toBeVisible();
    const after = await account.get(`/tasks/${task.id}`);
    expect(after.goal_id).toBeNull();
  });

  test('end date before start date is refused', async ({ app: page, account }) => {
    await openGoals(page);
    await page.getByRole('button', { name: 'New goal' }).first().click();
    const d = page.getByRole('dialog', { name: 'New goal' });
    await d.getByLabel('Title').fill('Backwards goal');
    await d.getByLabel('Start date').fill(account.today(5));
    await d.getByLabel('End date').fill(account.today(1));
    await expect(d.getByText('End date must be on or after the start date.')).toBeVisible();
    await expect(d.getByRole('button', { name: 'Save goal' })).toBeDisabled();
  });

  test('progress popover saves, and Escape closes it back to its button', async ({ app: page, account }) => {
    const g = await account.createGoal({ title: 'Progress goal' });
    await openGoals(page);
    const trigger = page.getByRole('button', { name: 'Progress 0%. Change progress' });
    await trigger.click();
    const pop = page.getByRole('dialog', { name: 'Update progress for Progress goal' });
    await expect(pop.getByRole('slider')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(pop.locator('output')).toHaveText('10%');
    await pop.getByRole('button', { name: 'Save' }).click();
    await expect(pop).toBeHidden();
    await expect(page.getByRole('button', { name: 'Progress 10%. Change progress' })).toBeFocused();
    expect((await account.get(`/goals/${g.id}`)).progress).toBe(10);

    await page.getByRole('button', { name: 'Progress 10%. Change progress' }).click();
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(page.getByRole('button', { name: 'Progress 10%. Change progress' })).toBeFocused();
  });

  test('filters and their counts', async ({ app: page, account }) => {
    await account.createGoal({ title: 'Active one' });
    await account.createGoal({ title: 'Active two' });
    await account.createGoal({ title: 'Done goal', status: 'completed', progress: 100 });
    await account.createGoal({ title: 'Old goal', status: 'archived' });
    await openGoals(page);
    const filters = page.getByRole('radiogroup', { name: 'Show goals' });
    await expect(filters.getByRole('radio')).toHaveText(['Active 2', 'Completed 1', 'Archived 1', 'All 4']);
    const headings = page.locator('main ul h2');
    await expect(headings).toHaveCount(2);
    await filters.getByRole('radio', { name: /Completed/ }).click();
    await expect(headings).toHaveText(['Done goal']);
    await filters.getByRole('radio', { name: /Archived/ }).click();
    await expect(headings).toHaveText(['Old goal']);
    await filters.getByRole('radio', { name: /All/ }).click();
    await expect(headings).toHaveCount(4);
  });

  test('an active goal past its end date says when it ended', async ({ app: page, account }) => {
    await account.createGoal({ title: 'Ended yesterday goal', start_date: account.today(-20), end_date: account.today(-1) });
    await account.createGoal({ title: 'Ended days ago goal', start_date: account.today(-20), end_date: account.today(-3) });
    await openGoals(page);
    await expect(goalRow(page, 'Ended yesterday goal')).toContainText('Ended yesterday');
    await expect(goalRow(page, 'Ended days ago goal')).toContainText('Ended 3 days ago');
  });

  test('linked task counts (a repeating task counts once)', async ({ app: page, account }) => {
    const g = await account.createGoal({ title: 'Counted goal' });
    const a = await account.createTask({ title: 'Linked A', goal_id: g.id });
    await account.createTask({ title: 'Linked B', goal_id: g.id, task_date: account.today(1) });
    await account.createTask({ title: 'Linked daily', goal_id: g.id, recurrence: 'daily' });
    await account.complete(a.id);
    await openGoals(page);
    await expect(goalRow(page, 'Counted goal')).toContainText('1 of 2 tasks done, 1 repeating');
  });
});
