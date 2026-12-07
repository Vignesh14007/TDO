import { test, expect, waitForToday } from '../support/fixtures';
import { API_URL, DEFAULT_PASSWORD, registerAccount, uniqueEmail } from '../support/api';
import type { Page } from '@playwright/test';

async function openRegister(page: Page) {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Create account' }).click();
}

async function fillRegister(page: Page, name: string, email: string, password: string) {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
}

async function logIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

async function openUserMenu(page: Page) {
  await page.getByRole('button', { name: /^Account menu for/ }).click();
}

test.describe('Auth', () => {
  test('register with valid details lands on Today', async ({ page }) => {
    await openRegister(page);
    await fillRegister(page, 'QA Register', uniqueEmail(), DEFAULT_PASSWORD);
    await waitForToday(page);
    await expect(page).toHaveURL(/#today$/);
  });

  test('register with a short password shows an error and sends nothing', async ({ page }) => {
    await openRegister(page);
    let sent = false;
    page.on('request', (r) => r.url().includes('/auth/register') && (sent = true));
    await fillRegister(page, 'QA Short', uniqueEmail(), 'short');
    await expect(page.getByRole('alert')).toHaveText('Password must be at least 8 characters.');
    expect(sent).toBe(false);
  });

  test('register with an existing email shows an error', async ({ page, account, guard }) => {
    guard.allow(/400 .*\/auth\/register/, /status of 400/);
    await openRegister(page);
    await fillRegister(page, 'QA Dupe', account.user.email, DEFAULT_PASSWORD);
    await expect(page.getByRole('alert')).toHaveText('A user with this email already exists.');
    await expect(page.getByRole('heading', { name: 'Today' })).toHaveCount(0);
  });

  test('login with the wrong password shows an error', async ({ page, account, guard }) => {
    guard.allow(/401 .*\/auth\/login/, /status of 401/);
    await logIn(page, account.user.email, 'wrong-password-1');
    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  });

  test('login with the right password goes to Today', async ({ page, account }) => {
    await logIn(page, account.user.email, DEFAULT_PASSWORD);
    await waitForToday(page);
    await expect(page).toHaveURL(/#today$/);
  });

  test('log out returns to sign-in and clears the session', async ({ app: page }) => {
    await openUserMenu(page);
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('tdo_token'))).toBeNull();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  });

  test('reload keeps you logged in', async ({ app: page }) => {
    await page.reload();
    await waitForToday(page);
  });

  test('a garbage token in localStorage goes back to sign-in without crashing', async ({ page, account, guard }) => {
    guard.allow(/401 .*\/users\/me/, /status of 401/);
    await page.addInitScript((user) => {
      localStorage.setItem('tdo_token', 'garbage.not-a.jwt');
      localStorage.setItem('tdo_user', user);
    }, JSON.stringify(account.user));
    await page.goto('/#today');
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  });

  test('an expired (wrongly signed, past exp) JWT goes back to sign-in', async ({ page, account, guard }) => {
    guard.allow(/401 .*\/users\/me/, /status of 401/);
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: String(account.user.id), exp: 1 })}.c2lnbmF0dXJl`;
    await page.addInitScript(
      ([t, u]) => {
        localStorage.setItem('tdo_token', t);
        localStorage.setItem('tdo_user', u);
      },
      [jwt, JSON.stringify(account.user)] as const,
    );
    await page.goto('/#today');
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  });

  test('a corrupted cached user in localStorage does not crash the app', async ({ page, guard }) => {
    guard.allow(/401 .*\/users\/me/, /status of 401/);
    await page.addInitScript(() => {
      localStorage.setItem('tdo_token', 'garbage');
      localStorage.setItem('tdo_user', '{not json');
    });
    await page.goto('/#today');
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  });

  test('login rate limit cannot be bypassed with a spoofed client-IP header', async ({ account }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'API-level check, run once');
    // 8 wrong-password attempts from this machine, each claiming a different client IP.
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await account.ctx.post(`${API_URL}/auth/login`, {
        headers: { 'True-Client-IP': `203.0.113.${i + 1}` },
        data: { email: account.user.email, password: `wrong-guess-${i}` },
      });
      statuses.push(res.status());
    }
    // 5/minute per client: attempts after the 5th must be refused.
    expect(statuses.slice(5), `statuses: ${statuses.join(',')}`).toEqual([429, 429, 429]);
  });

  test('show / hide password toggles the field type', async ({ page }) => {
    await page.goto('/');
    const field = page.getByLabel('Password', { exact: true });
    await field.fill('secret-123');
    await expect(field).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(field).toHaveAttribute('type', 'text');
    await expect(page.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(field).toHaveAttribute('type', 'password');
  });

  test('a second account after logout sees none of the first account’s tasks', async ({ app: page, account }) => {
    await account.createTask({ title: 'Private task of user A' });
    await page.reload();
    await waitForToday(page);
    await expect(page.getByRole('checkbox', { name: 'Private task of user A' })).toBeVisible();
    await openUserMenu(page);
    await page.getByRole('button', { name: 'Log out' }).click();
    const other = await registerAccount();
    await logIn(page, other.user.email, DEFAULT_PASSWORD);
    await waitForToday(page);
    await expect(page.getByText('Private task of user A')).toHaveCount(0);
    await other.ctx.dispose();
  });
});

