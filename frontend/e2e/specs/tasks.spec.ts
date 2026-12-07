import { test, expect } from '../support/fixtures';
import { formatDayMonthLike, shortDate } from '../support/dates';
import type { Page } from '@playwright/test';
import type { Api } from '../support/api';

async function openTasks(page: Page) {
  await page.goto('/#tasks');
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await expect(page.getByText('Loading tasks…')).toHaveCount(0);
}

const group = (page: Page, name: string | RegExp) => page.getByRole('region', { name });
const newTaskDialog = (page: Page) => page.getByRole('dialog', { name: 'New task' });

async function openNewTask(page: Page) {
  await page.getByRole('button', { name: 'New task' }).first().click();
  await expect(newTaskDialog(page)).toBeVisible();
  return newTaskDialog(page);
}

test.describe('Tasks', () => {
  test('create a task with every field through the modal', async ({ app: page, account }) => {
    const goal = await account.createGoal({ title: 'Linked goal' });
    await openTasks(page);
    const d = await openNewTask(page);
    await d.getByLabel('Title').fill('Full task');
    await d.getByLabel('Date', { exact: true }).fill(account.today(1));
    await d.getByRole('radio', { name: 'High' }).click();
    await d.getByLabel('Category').fill('Work');
    await d.getByLabel('Duration in minutes').fill('90');
    await d.getByLabel('Due date').fill(account.today(3));
    await d.getByLabel('Goal (optional)').selectOption({ label: 'Linked goal' });
    await d.getByLabel('Description').fill('All the fields');
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeHidden();
    const row = group(page, 'Tomorrow').getByRole('listitem').filter({ hasText: 'Full task' });
    await expect(row).toContainText('Work');
    await expect(row).toContainText('90 min');
    await expect(row).toContainText(`due ${shortDate(account.today(3))}`);
    const t = (await account.listTasks()).find((x) => x.title === 'Full task');
    expect(t).toMatchObject({
      task_date: account.today(1),
      due_date: account.today(3),
      priority: 'high',
      category: 'work',
      duration: 90,
      goal_id: goal.id,
      description: 'All the fields',
      recurrence: 'none',
    });
  });

  test('create a weekly repeating task with an end date', async ({ app: page, account }) => {
    await openTasks(page);
    const d = await openNewTask(page);
    await d.getByLabel('Title').fill('Weekly gym');
    await d.getByRole('radiogroup', { name: 'Repeat' }).getByRole('radio', { name: 'Weekly' }).click();
    // Starts' weekday is preselected
    await expect(d.getByRole('group', { name: 'Repeat on' }).getByRole('button', { pressed: true })).toHaveCount(1);
    await d.getByRole('button', { name: 'Friday' }).click();
    await d.getByLabel('Ends (optional)').fill(account.today(30));
    await expect(d.getByLabel('Due date')).toHaveCount(0);
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeHidden();
    await expect(group(page, 'Repeating').getByText('Weekly gym')).toBeVisible();
    const s = (await account.get('/tasks/series'))[0];
    expect(s.recurrence).toBe('weekly');
    expect(s.recurrence_end_date).toBe(account.today(30));
  });

  test('validation: empty title, due before date, weekly with no days, end before start', async ({ app: page, account, guard }) => {
    guard.allow(/422 .*\/tasks/, /status of 422/);
    await openTasks(page);
    let posts = 0;
    page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/tasks') && posts++);
    const d = await openNewTask(page);

    // Empty title
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeVisible();
    expect(await d.getByLabel('Title').evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
    // Whitespace-only title
    await d.getByLabel('Title').fill('   ');
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeVisible();
    expect(posts).toBe(0);

    // Due date before the date
    await d.getByLabel('Title').fill('Bad due');
    await d.getByLabel('Date', { exact: true }).fill(account.today(2));
    await d.getByLabel('Due date').fill(account.today(1));
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d.getByRole('alert')).toHaveText(/Due date cannot be before the task date\./);
    await d.getByLabel('Due date').fill('');

    // Weekly with no days
    await d.getByRole('radiogroup', { name: 'Repeat' }).getByRole('radio', { name: 'Weekly' }).click();
    const pressed = d.getByRole('group', { name: 'Repeat on' }).getByRole('button', { pressed: true });
    await pressed.first().click();
    await expect(pressed).toHaveCount(0);
    const before = posts;
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d.getByRole('alert').filter({ hasText: 'Pick at least one day.' })).toBeVisible();
    expect(posts).toBe(before);

    // End before start
    await d.getByRole('radiogroup', { name: 'Repeat' }).getByRole('radio', { name: 'Daily' }).click();
    await d.getByLabel('Ends (optional)').fill(account.today(1));
    await expect(d.getByText('Ends must be on or after Starts.')).toBeVisible();
    await d.getByRole('button', { name: 'Save task' }).click();
    expect(posts).toBe(before);
    expect(await account.listTasks()).toHaveLength(0);
  });

  test('filters: search, status, priority, category, Clear', async ({ app: page, account }) => {
    await account.createTask({ title: 'Alpha report', priority: 'high', category: 'work' });
    await account.createTask({ title: 'Beta groceries', priority: 'low', category: 'personal' });
    const g = await account.createTask({ title: 'Gamma review', priority: 'medium', category: 'work' });
    await account.complete(g.id);
    await openTasks(page);
    const rows = page.locator('main li').filter({ has: page.getByRole('checkbox') });
    await expect(rows).toHaveCount(3);

    await page.getByLabel('Search tasks').fill('alpha');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Alpha report');
    await page.getByLabel('Search tasks').fill('');
    await expect(rows).toHaveCount(3);

    await page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: 'Done' }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Gamma review');
    await page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio', { name: 'All' }).click();

    await page.getByLabel('Priority').selectOption('low');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Beta groceries');
    await page.getByLabel('Priority').selectOption('');

    await page.getByLabel('Category').selectOption('work');
    await expect(rows).toHaveCount(2);

    await page.getByLabel('Search tasks').fill('zzz-nothing');
    await expect(page.getByText('No tasks match these filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(rows).toHaveCount(3);
    await expect(page.getByLabel('Category')).toHaveValue('');
    await expect(page.getByLabel('Search tasks')).toHaveValue('');
  });

  test('Overdue group lists past pending one-off tasks', async ({ app: page, account }) => {
    await account.createTask({ title: 'Late one', task_date: account.today(-3) });
    const done = await account.createTask({ title: 'Late but done', task_date: account.today(-3) });
    await account.complete(done.id);
    await openTasks(page);
    const overdue = group(page, /^Overdue/);
    await expect(overdue.getByRole('heading')).toHaveText(/^Overdue\s*1/);
    await expect(overdue.getByText('Late one')).toBeVisible();
    await expect(overdue.getByText('Late but done')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sort leftovers' })).toBeVisible();
  });

  test('Repeating group shows Next / Starts / Ended', async ({ app: page, account }) => {
    await account.createTask({ title: 'Daily now', recurrence: 'daily' });
    await account.createTask({ title: 'Starts later', recurrence: 'daily', task_date: account.today(5) });
    await account.createTask({
      title: 'Already ended',
      recurrence: 'daily',
      task_date: account.today(-10),
      recurrence_end_date: account.today(-2),
    });
    await openTasks(page);
    const rep = group(page, 'Repeating');
    await expect(rep.getByRole('listitem').filter({ hasText: 'Daily now' })).toContainText('Next: Today');
    await expect(rep.getByRole('listitem').filter({ hasText: 'Starts later' })).toContainText(`Starts ${shortDate(account.today(5))}`);
    await expect(rep.getByRole('listitem').filter({ hasText: 'Already ended' })).toContainText(`Ended ${formatDayMonthLike(account.today(-2))}`);
    // Series rows have no checkbox; their days are not in the date groups
    await expect(rep.getByRole('checkbox')).toHaveCount(0);
    await expect(group(page, 'Today').getByText('Daily now')).toHaveCount(0);
  });

  test('edit and delete a one-off task', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'One-off to edit', task_date: account.today(1) });
    await openTasks(page);
    await page.getByRole('button', { name: 'Edit One-off to edit' }).click();
    const d = page.getByRole('dialog', { name: 'Edit task' });
    await d.getByLabel('Title').fill('One-off edited');
    await d.getByLabel('Date', { exact: true }).fill(account.today(2));
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText('One-off edited')).toBeVisible();
    expect((await account.get(`/tasks/${t.id}`)).task_date).toBe(account.today(2));

    page.once('dialog', (dlg) => dlg.accept());
    await page.getByRole('button', { name: 'Delete One-off edited' }).click();
    await expect(page.getByText('One-off edited')).toHaveCount(0);
    expect((await account.raw('GET', `/tasks/${t.id}`)).status()).toBe(404);
  });

  test('edit and delete a repeating task (series confirmation)', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Series to edit', recurrence: 'daily' });
    await openTasks(page);
    await page.getByRole('button', { name: 'Edit Series to edit' }).click();
    const d = page.getByRole('dialog', { name: 'Edit task' });
    await expect(d.getByText('Changes apply to every day this task repeats.')).toBeVisible();
    await d.getByLabel('Title').fill('Series edited');
    await d.getByRole('button', { name: 'Save task' }).click();
    await expect(d).toBeHidden();
    await expect(group(page, 'Repeating').getByText('Series edited')).toBeVisible();

    await page.getByRole('button', { name: 'Delete Series edited' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this repeating task?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(group(page, 'Repeating').getByText('Series edited')).toBeVisible();
    await page.getByRole('button', { name: 'Delete Series edited' }).click();
    await confirm.getByRole('button', { name: 'Delete task' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByText('Series edited')).toHaveCount(0);
    expect((await account.raw('GET', `/tasks/${t.id}`)).status()).toBe(404);
  });

  test('one-off tasks are grouped by date in order', async ({ app: page, account }) => {
    await account.createTask({ title: 'In three days', task_date: account.today(3) });
    await account.createTask({ title: 'For today' });
    await account.createTask({ title: 'For tomorrow', task_date: account.today(1) });
    const past = await account.createTask({ title: 'Done last week', task_date: account.today(-6) });
    await account.complete(past.id);
    await openTasks(page);
    const headings = page.locator('main section h2');
    await expect(headings).toHaveText(['Today', 'Tomorrow', shortDate(account.today(3)), shortDate(account.today(-6))]);
  });
});
