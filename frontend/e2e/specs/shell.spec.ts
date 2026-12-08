import { test, expect, isMobile, waitForToday } from '../support/fixtures';
import type { Page } from '@playwright/test';

const PAGES = [
  { route: 'today', label: 'Today', h1: /^Today$/ },
  { route: 'tasks', label: 'Tasks', h1: /^Tasks$/ },
  { route: 'calendar', label: 'Calendar', h1: /Calendar,/ },
  { route: 'goals', label: 'Goals', h1: /^Goals$/ },
  { route: 'history', label: 'History', h1: /^History$/ },
  { route: 'insights', label: 'Insights', h1: /^Insights$/ },
] as const;

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

async function clickNav(page: Page, label: string, mobile: boolean) {
  if (mobile && label === 'History') {
    await page.getByRole('button', { name: /^Account menu for/ }).click();
    await page.getByRole('link', { name: 'History' }).click();
    return;
  }
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true }).click();
}

test.describe('Shell', () => {
  test('every nav item opens its page and sets the hash', async ({ app: page }, testInfo) => {
    const mobile = isMobile(testInfo);
    for (const p of [...PAGES.slice(1), PAGES[0]]) {
      await clickNav(page, p.label, mobile);
      await expect(page).toHaveURL(new RegExp(`#${p.route}$`));
      await expect(h1(page)).toHaveText(p.h1);
      // History has no tab on mobile.
      if (!(mobile && p.label === 'History')) {
        await expect(
          page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: p.label, exact: true }),
        ).toHaveAttribute('aria-current', 'page');
      }
    }
    // Profile from the user menu
    await page.getByRole('button', { name: /^Account menu for/ }).click();
    await page.getByRole('link', { name: 'Profile' }).click();
    await expect(page).toHaveURL(/#profile$/);
    await expect(h1(page)).toHaveText('Profile');
  });

  test('back and forward move between pages', async ({ app: page }, testInfo) => {
    const mobile = isMobile(testInfo);
    await clickNav(page, 'Tasks', mobile);
    await expect(h1(page)).toHaveText('Tasks');
    await clickNav(page, 'Goals', mobile);
    await expect(h1(page)).toHaveText('Goals');
    await page.goBack();
    await expect(page).toHaveURL(/#tasks$/);
    await expect(h1(page)).toHaveText('Tasks');
    await page.goBack();
    await expect(page).toHaveURL(/#today$/);
    await expect(h1(page)).toHaveText('Today');
    await page.goForward();
    await expect(h1(page)).toHaveText('Tasks');
  });

  test('refresh keeps the current page', async ({ app: page }) => {
    for (const p of PAGES.slice(1)) {
      await page.goto(`/#${p.route}`);
      await page.reload();
      await expect(page).toHaveURL(new RegExp(`#${p.route}$`));
      await expect(h1(page)).toHaveText(p.h1);
    }
  });

  test('an unknown hash falls back to Today', async ({ app: page }) => {
    await page.goto('/#does-not-exist');
    await expect(page).toHaveURL(/#today$/);
    await expect(h1(page)).toHaveText('Today');
  });

  test('mobile tab bar and user menu', async ({ app: page }, testInfo) => {
    test.skip(!isMobile(testInfo), 'mobile only');
    const tabs = page.getByRole('navigation', { name: 'Main' });
    await expect(tabs.getByRole('link')).toHaveText(['Today', 'Tasks', 'Calendar', 'Goals', 'Insights']);
    const box = await tabs.boundingBox();
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(843); // pinned to the bottom
    const trigger = page.getByRole('button', { name: /^Account menu for/ });
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/^qa\+.*@example\.com$/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    // Tapping outside closes it. The page under the open menu is covered by its backdrop
    // (and inert), so tap where the heading is, as a finger would, rather than click the heading.
    const heading = (await page.getByRole('heading', { level: 1, name: 'Today' }).boundingBox())!;
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.touchscreen.tap(heading.x + heading.width / 2, heading.y + heading.height / 2);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  test('dark mode toggle persists after reload', async ({ app: page }) => {
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole('button', { name: /^Account menu for/ }).click();
    await page.getByRole('switch', { name: 'Dark mode' }).click();
    await expect(html).toHaveClass(/dark/);
    await page.reload();
    await waitForToday(page);
    await expect(html).toHaveClass(/dark/);
    await page.getByRole('button', { name: /^Account menu for/ }).click();
    await expect(page.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute('aria-checked', 'true');
  });

  test('first load does not move focus into the page (Tab reaches the skip link first)', async ({ app: page }) => {
    // Nothing should be focused on first load: a page change moves focus to <main>, a first load must not.
    const active = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    expect(active).toBe('BODY');
  });

  test('skip link moves focus to the main content', async ({ app: page }) => {
    // Start keyboard navigation from the top of the document.
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('afterbegin', '<span id="qa-start" tabindex="-1"></span>');
      document.getElementById('qa-start')!.focus();
    });
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
    await expect(page).toHaveURL(/#today$/);
  });

  test('no horizontal scroll on any page at 390px', async ({ app: page, account }, testInfo) => {
    test.skip(!isMobile(testInfo), 'mobile only');
    // Realistic content, including a long unbroken word.
    const goal = await account.createGoal({ title: 'Ship the thesis draft before the end of the semester' });
    await account.createTask({ title: 'Supercalifragilisticexpialidocious-antidisestablishmentarianism', duration: 45, goal_id: goal.id });
    await account.createTask({ title: 'Read 20 pages', recurrence: 'daily', category: 'study', duration: 20 });
    await account.createTask({ title: 'Yesterday leftover', task_date: account.today(-1), duration: 30 });
    const offenders: string[] = [];
    for (const route of ['today', 'tasks', 'calendar', 'goals', 'history', 'insights', 'profile']) {
      await page.goto(`/#${route}`);
      await expect(h1(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
      const { sw, cw } = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      if (sw > cw) {
        await page.screenshot({ path: testInfo.outputPath(`hscroll-${route}.png`), fullPage: true });
        offenders.push(`${route}: scrollWidth ${sw} > ${cw}`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});
