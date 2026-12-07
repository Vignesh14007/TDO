import AxeBuilder from '@axe-core/playwright';
import { test, expect, waitForToday, isMobile } from '../support/fixtures';
import type { Page, TestInfo } from '@playwright/test';
import type { Api } from '../support/api';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function seed(account: Api) {
  const goal = await account.createGoal({ title: 'A11y goal', end_date: account.today(10) });
  const done = await account.createTask({ title: 'A11y done', duration: 30, goal_id: goal.id, category: 'work' });
  await account.complete(done.id);
  await account.createTask({ title: 'A11y pending', priority: 'high', duration: 45 });
  await account.createTask({ title: 'A11y daily', recurrence: 'daily', category: 'study' });
  await account.createTask({ title: 'A11y leftover', task_date: account.today(-1), duration: 20 });
}

async function scan(page: Page, testInfo: TestInfo, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  if (serious.length) {
    await testInfo.attach(`axe-${label}`, { body: JSON.stringify(serious, null, 2), contentType: 'application/json' });
  }
  return serious.map(
    (v) => `${label}: [${v.impact}] ${v.id} — ${v.help} (${v.nodes.length}×: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')})`,
  );
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => localStorage.setItem('tdo_theme', t), theme);
}

const ROUTES = ['today', 'tasks', 'calendar', 'goals', 'history', 'insights', 'profile'];

test.describe('Accessibility (axe, serious + critical)', () => {
  test('sign-in page, light and dark', async ({ page }, testInfo) => {
    const found: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      await page.goto('/');
      await setTheme(page, theme);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
      found.push(...(await scan(page, testInfo, `auth/${theme}`)));
    }
    expect(found, found.join('\n')).toEqual([]);
  });

  for (const route of ROUTES) {
    test(`${route}, light and dark`, async ({ app: page, account }, testInfo) => {
      await seed(account);
      const found: string[] = [];
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await page.goto(`/#${route}`);
        await page.reload();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        found.push(...(await scan(page, testInfo, `${route}/${theme}`)));
      }
      expect(found, found.join('\n')).toEqual([]);
    });
  }

  test('open dialogs and menus pass too', async ({ app: page, account }, testInfo) => {
    await seed(account);
    await page.reload();
    await waitForToday(page);
    const found: string[] = [];
    await page.getByRole('button', { name: 'More options' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    found.push(...(await scan(page, testInfo, 'new-task-dialog')));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Account menu for/ }).click();
    found.push(...(await scan(page, testInfo, 'user-menu')));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Type naturally' }).click();
    found.push(...(await scan(page, testInfo, 'natural-capture')));
    expect(found, found.join('\n')).toEqual([]);
  });

  test('keyboard only: complete a task', async ({ app: page, account }, testInfo) => {
    test.skip(isMobile(testInfo), 'keyboard test on desktop');
    await account.createTask({ title: 'Keyboard task' });
    await page.reload();
    await waitForToday(page);
    const box = page.getByRole('checkbox', { name: 'Keyboard task' });
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await box.evaluate((el) => el === document.activeElement);
    }
    expect(reached, 'Tab reaches the task checkbox').toBe(true);
    await page.keyboard.press('Space');
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(box).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(box).toHaveAttribute('aria-checked', 'false');
  });

  test('keyboard only: open and close a modal, Esc returns focus', async ({ app: page }, testInfo) => {
    test.skip(isMobile(testInfo), 'keyboard test on desktop');
    const more = page.getByRole('button', { name: 'More options' });
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await more.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New task' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Title')).toBeFocused();
    // Focus stays trapped inside
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
  });
});
