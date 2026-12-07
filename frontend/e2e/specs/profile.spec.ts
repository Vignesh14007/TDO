import { test, expect } from '../support/fixtures';
import type { Page } from '@playwright/test';

async function openProfile(page: Page) {
  await page.goto('/#profile');
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
}

const section = (page: Page, name: string) => page.getByRole('region', { name });

test.describe('Profile', () => {
  test('change name', async ({ app: page, account }) => {
    await openProfile(page);
    const acc = section(page, 'Account');
    await acc.getByLabel('Name').fill('Renamed Tester');
    await acc.getByRole('button', { name: 'Save changes' }).click();
    await expect(acc.getByRole('status')).toHaveText('Changes saved.');
    await expect(page.getByRole('button', { name: 'Account menu for Renamed Tester' })).toBeVisible();
    expect((await account.get('/users/me')).name).toBe('Renamed Tester');
    // Empty name is refused
    await acc.getByLabel('Name').fill('   ');
    await acc.getByRole('button', { name: 'Save changes' }).click();
    await expect(acc.getByRole('alert')).toHaveText('Enter your name.');
  });

  test('change password: requires the current one, rejects a wrong one, then works', async ({ app: page, account, guard }) => {
    guard.allow(/400 .*\/users\/me/, /status of 400/);
    await openProfile(page);
    const pw = section(page, 'Password');
    await pw.getByLabel('New password').fill('BrandNewPass1');
    await pw.getByRole('button', { name: 'Update password' }).click();
    await expect(pw.getByRole('alert')).toHaveText('Enter your current password.');

    await pw.getByLabel('Current password').fill('not-my-password');
    await pw.getByRole('button', { name: 'Update password' }).click();
    await expect(pw.getByRole('alert')).toHaveText('Current password is incorrect.');

    await pw.getByLabel('Current password').fill(account.password);
    await pw.getByLabel('New password').fill('short');
    await pw.getByRole('button', { name: 'Update password' }).click();
    await expect(pw.getByRole('alert')).toHaveText('New password must be at least 8 characters.');

    await pw.getByLabel('New password').fill('BrandNewPass1');
    await pw.getByRole('button', { name: 'Update password' }).click();
    await expect(pw.getByRole('status')).toHaveText('Password updated.');

    // Log out and back in with the new password
    await section(page, 'Session').getByRole('button', { name: 'Log out' }).click();
    await page.getByLabel('Email').fill(account.user.email);
    await page.getByLabel('Password', { exact: true }).fill('BrandNewPass1');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    // Signed back in (the app returns to the page you logged out from, here Profile)
    await expect(page.getByRole('button', { name: /^Account menu for/ })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('day window validation', async ({ app: page, account }) => {
    await openProfile(page);
    const day = section(page, 'Your day');
    const start = day.getByLabel('Day starts');
    const end = day.getByLabel('Day ends');
    await expect(start).toHaveValue('360');
    await expect(end).toHaveValue('1440');

    await start.selectOption({ label: '10:00' });
    await end.selectOption({ label: '09:00' });
    await expect(day.getByRole('alert')).toHaveText('The day must end after it starts.');
    await expect(day.getByRole('button', { name: 'Save' })).toBeDisabled();

    await end.selectOption({ label: '10:00' });
    await expect(day.getByRole('alert')).toHaveText('The day must end after it starts.');

    await end.selectOption({ label: '11:30' });
    await expect(day.getByRole('alert')).toHaveText('The day must be at least 2 hours long.');
    await expect(day.getByRole('button', { name: 'Save' })).toBeDisabled();

    await end.selectOption({ label: '18:00' });
    await expect(day.getByRole('alert')).toHaveCount(0);
    await day.getByRole('button', { name: 'Save' }).click();
    await expect(day.getByRole('status')).toHaveText('Saved.');
    const me = await account.get('/users/me');
    expect([me.day_start_minute, me.day_end_minute]).toEqual([600, 1080]);
    // Survives a reload
    await page.reload();
    await expect(day.getByLabel('Day starts')).toHaveValue('600');
    await expect(day.getByLabel('Day ends')).toHaveValue('1080');
  });

  test('theme: System, Light, Dark', async ({ app: page }) => {
    await openProfile(page);
    const theme = section(page, 'Appearance').getByRole('radiogroup', { name: 'Theme' });
    const html = page.locator('html');
    await expect(theme.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');

    await theme.getByRole('radio', { name: 'Dark' }).click();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('tdo_theme'))).toBe('dark');

    await theme.getByRole('radio', { name: 'Light' }).click();
    await expect(html).not.toHaveClass(/dark/);
    await page.reload();
    await expect(theme.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    await expect(html).not.toHaveClass(/dark/);

    await page.emulateMedia({ colorScheme: 'dark' });
    await theme.getByRole('radio', { name: 'System' }).click();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem('tdo_theme'))).toBeNull();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html).not.toHaveClass(/dark/);
    await page.reload();
    await expect(theme.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
  });
});
