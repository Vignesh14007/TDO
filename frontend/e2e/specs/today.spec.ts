import { test, expect, isMobile, waitForToday } from '../support/fixtures';
import { minutesShort, shortDate } from '../support/dates';
import type { Page } from '@playwright/test';

const arc = (page: Page) => page.getByRole('region', { name: 'Your day' });
const headline = (page: Page) => arc(page).locator('p.font-display');

const browserMinute = (page: Page) =>
  page.evaluate(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

async function quickAdd(page: Page, title: string, priority?: 'Low' | 'Medium' | 'High') {
  // The priority control appears once a task is being written (UX-01), so type first.
  const input = page.getByLabel('Add a task for today');
  await input.fill(title);
  if (priority) {
    await page.getByRole('radiogroup', { name: 'Priority' }).getByRole('radio', { name: priority }).click();
  }
  await input.press('Enter');
  await expect(page.getByRole('checkbox', { name: title })).toBeVisible();
  await expect(input).toHaveValue('');
}

test.describe('Today', () => {
  test('quick-add creates a task for today with each priority', async ({ app: page, account }) => {
    for (const p of ['Low', 'Medium', 'High'] as const) {
      await quickAdd(page, `Quick ${p}`, p);
    }
    const tasks = await account.listTasks({ date: account.today() });
    for (const p of ['low', 'medium', 'high']) {
      const t = tasks.find((x) => x.title === `Quick ${p[0].toUpperCase()}${p.slice(1)}`);
      expect(t, `task for ${p}`).toBeTruthy();
      expect(t!.priority).toBe(p);
      expect(t!.task_date).toBe(account.today());
    }
    // High sorts first
    await expect(page.getByRole('checkbox').first()).toHaveAccessibleName('Quick High');
  });

  test('ticking and unticking updates "x of y" and the arc', async ({ app: page, account }) => {
    await account.createTask({ title: 'Tick me' });
    await account.createTask({ title: 'Leave me' });
    await page.reload();
    await waitForToday(page);
    await expect(arc(page).getByText('0 of 2 tasks done', { exact: true })).toBeVisible();
    const box = page.getByRole('checkbox', { name: 'Tick me' });
    await box.click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(arc(page).getByText('1 of 2 tasks done', { exact: true })).toBeVisible();
    await expect(arc(page).getByRole('img')).toHaveAttribute('aria-label', /1 of 2 tasks done/);
    // Survives a reload (the server agrees)
    await page.reload();
    await waitForToday(page);
    await expect(page.getByRole('checkbox', { name: 'Tick me' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('checkbox', { name: 'Tick me' }).click();
    await expect(page.getByRole('checkbox', { name: 'Tick me' })).toHaveAttribute('aria-checked', 'false');
    await expect(arc(page).getByText('0 of 2 tasks done', { exact: true })).toBeVisible();
  });

  test('edit a task from its row', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Edit me today', duration: 25 });
    await page.reload();
    await waitForToday(page);
    await page.getByRole('button', { name: 'Edit Edit me today' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit task' });
    await expect(dialog.getByLabel('Title')).toHaveValue('Edit me today');
    await dialog.getByLabel('Title').fill('Edited today');
    await dialog.getByRole('radio', { name: 'High' }).click();
    await dialog.getByRole('button', { name: 'Save task' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('checkbox', { name: 'Edited today' })).toBeVisible();
    const after = await account.get(`/tasks/${t.id}`);
    expect(after).toMatchObject({ title: 'Edited today', priority: 'high', duration: 25 });
  });

  test('delete a task from its row', async ({ app: page, account }) => {
    const t = await account.createTask({ title: 'Delete me today' });
    await page.reload();
    await waitForToday(page);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Delete Delete me today' }).click();
    await expect(page.getByRole('checkbox', { name: 'Delete me today' })).toHaveCount(0);
    const res = await account.raw('GET', `/tasks/${t.id}`);
    expect(res.status()).toBe(404);
  });

  test('cancelling the delete confirmation keeps the task', async ({ app: page, account }) => {
    await account.createTask({ title: 'Keep me today' });
    await page.reload();
    await waitForToday(page);
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Delete Keep me today' }).click();
    await expect(page.getByRole('checkbox', { name: 'Keep me today' })).toBeVisible();
  });

  test('"More options" opens the full form with the typed title and saves', async ({ app: page, account }) => {
    await page.getByLabel('Add a task for today').fill('From more options');
    await page.getByRole('radiogroup', { name: 'Priority' }).getByRole('radio', { name: 'High' }).click();
    await page.getByRole('button', { name: 'More options' }).click();
    const dialog = page.getByRole('dialog', { name: 'New task' });
    await expect(dialog.getByLabel('Title')).toHaveValue('From more options');
    await expect(dialog.getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(account.today());
    await dialog.getByLabel('Duration in minutes').fill('45');
    await dialog.getByLabel('Category').fill('Work');
    await dialog.getByRole('button', { name: 'Save task' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('checkbox', { name: 'From more options' })).toBeVisible();
    await expect(page.getByLabel('Add a task for today')).toHaveValue('');
    const t = (await account.listTasks()).find((x) => x.title === 'From more options');
    expect(t).toMatchObject({ priority: 'high', duration: 45, category: 'work', task_date: account.today() });
  });

  test('empty state offers to add a task', async ({ app: page }) => {
    await expect(page.getByText('Nothing planned for today.')).toBeVisible();
    await expect(arc(page).getByText('No tasks planned yet', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Add a task' }).click();
    await expect(page.getByLabel('Add a task for today')).toBeFocused();
  });

  test('habit grid shows a tooltip and counts today’s ticks', async ({ app: page, account }, testInfo) => {
    await account.createTask({ title: 'Grid task' });
    await page.reload();
    await waitForToday(page);
    await page.getByRole('checkbox', { name: 'Grid task' }).click();
    const label = `${shortDate(account.today())}: 1 task done`;
    const cell = page.getByRole('img', { name: label });
    await expect(cell).toBeVisible();
    if (isMobile(testInfo)) {
      await cell.tap();
    } else {
      await cell.hover();
    }
    const tip = cell.locator('span[aria-hidden="true"]');
    await expect(tip).toHaveText(label);
    await expect(tip).toHaveCSS('opacity', '1');
    // The tooltip must stay inside the viewport
    const tb = await tip.boundingBox();
    const vw = page.viewportSize()!.width;
    expect(tb!.x).toBeGreaterThanOrEqual(0);
    expect(tb!.x + tb!.width).toBeLessThanOrEqual(vw);
  });

  test('habit grid has exactly 12 week columns ending with today (UX-02)', async ({ app: page, account }) => {
    const cells = page.getByRole('group', { name: 'Tasks done per day' }).getByRole('img');
    await expect(cells.last()).toHaveAccessibleName(new RegExp(`^${shortDate(account.today())}:`));
    const boxes = await cells.evaluateAll((els) =>
      els.map((e) => ({ x: Math.round(e.getBoundingClientRect().x), y: Math.round(e.getBoundingClientRect().y), name: e.getAttribute('aria-label')! })),
    );
    const cols = [...new Set(boxes.map((b) => b.x))].sort((a, b) => a - b);
    const rows = [...new Set(boxes.map((b) => b.y))].sort((a, b) => a - b);
    expect(cols).toHaveLength(12);
    expect(rows).toHaveLength(7);

    // Mon–Sun columns: the first cell is the Monday 11 weeks before this week's Monday,
    // every cell is one day after the previous, and the last is today (no future days).
    const today = new Date(`${account.today()}T00:00:00Z`);
    const weekday = (today.getUTCDay() + 6) % 7; // Mon = 0
    const first = new Date(today.getTime() - (weekday + 77) * 86_400_000);
    expect(boxes).toHaveLength(77 + weekday + 1);
    boxes.forEach((b, i) => {
      const iso = new Date(first.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      expect(b.name, `cell ${i}`).toMatch(new RegExp(`^${shortDate(iso)}: \\d+ tasks? done$`));
      expect(b.x, `cell ${i} column`).toBe(cols[Math.floor(i / 7)]);
      expect(b.y, `cell ${i} row`).toBe(rows[i % 7]);
    });
    expect(boxes.at(-1)!.x).toBe(cols[11]);
  });

  test('quick-add priority shows only while writing a task, with a visible label (UX-01)', async ({ app: page }) => {
    const input = page.getByLabel('Add a task for today');
    const group = page.getByRole('radiogroup', { name: 'Priority' });
    await expect(group).toHaveCount(0);

    await input.focus();
    await expect(group).toBeVisible();
    const label = page.locator('form').getByText('Priority', { exact: true });
    await expect(label).toBeVisible();
    await expect(label).toHaveCSS('font-size', '14px');

    // Keyboard: Tab reaches the control, arrows change it, focus stays in the row.
    await page.keyboard.press('Tab');
    await expect(group.getByRole('radio', { name: 'Medium' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: 'High' })).toBeFocused();
    await expect(group.getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true');

    // Leaving the empty row hides it; text keeps it shown after blur.
    await page.getByRole('heading', { level: 1, name: 'Today' }).click();
    await expect(group).toHaveCount(0);
    await input.fill('Write report');
    await page.getByRole('heading', { level: 1, name: 'Today' }).click();
    await expect(group).toBeVisible();
    await expect(group.getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true');
  });

  test('the day arc uses the Profile day window and shows a plausible time left', async ({ app: page, account }) => {
    // Default window 06:00 – 24:00
    let now = await browserMinute(page);
    await expect(arc(page).getByText('6:00', { exact: true })).toBeVisible();
    await expect(arc(page).getByText('24:00', { exact: true })).toBeVisible();
    if (now >= 360) {
      const expected = [minutesShort(1440 - now), minutesShort(1440 - now - 1)];
      expect(expected).toContain((await headline(page).textContent())!.replace(/ left$/, ''));
    }

    // A window that contains now: 2 hours either side (clamped)
    now = await browserMinute(page);
    const start = Math.max(0, Math.floor((now - 120) / 30) * 30);
    const end = Math.min(1440, Math.ceil((now + 120) / 30) * 30);
    await account.setDayWindow(start, end);
    await page.reload();
    await waitForToday(page);
    const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    await expect(arc(page).getByText(clock(start), { exact: true })).toBeVisible();
    await expect(arc(page).getByText(clock(end), { exact: true })).toBeVisible();
    now = await browserMinute(page);
    const left = (await headline(page).textContent())!;
    expect([`${minutesShort(end - now)} left`, `${minutesShort(end - now + 1)} left`]).toContain(left);

    // Server and client agree on minutes left (within a minute)
    const plan = await account.get('/planner/today');
    expect(plan.day_start_minute).toBe(start);
    expect(plan.day_end_minute).toBe(end);
    expect(Math.abs(plan.minutes_left - (end - now))).toBeLessThanOrEqual(1);
  });

  test('a day that has not started yet says when it starts', async ({ app: page, account }) => {
    const now = await browserMinute(page);
    test.skip(now > 1440 - 150, 'too late in the day to set a future window');
    const start = Math.ceil((now + 30) / 30) * 30;
    await account.setDayWindow(start, Math.min(1440, start + 120));
    await page.reload();
    await waitForToday(page);
    const clock = `${Math.floor(start / 60)}:${String(start % 60).padStart(2, '0')}`;
    await expect(headline(page)).toHaveText(`Your day starts at ${clock}`);
  });
});
