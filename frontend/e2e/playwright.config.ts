import { defineConfig, devices } from '@playwright/test';

/**
 * TDO end-to-end suite. Runs against the LOCAL dev servers:
 *   backend  http://127.0.0.1:8000  (`npm run e2e:backend`, i.e. RATE_LIMIT_ENABLED=false uvicorn app.main:app --port 8000)
 *   frontend http://localhost:5173   (vite)
 * Start both before `npm run e2e`. The backend must run with RATE_LIMIT_ENABLED=false, set on the
 * uvicorn command only (never in .env): every test registers its own fresh account, hundreds from
 * one IP, which the 5/min login/register limit would refuse.
 */
export default defineConfig({
  testDir: './specs',
  outputDir: './test-results',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 4,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: './results.json' }],
    ['html', { outputFolder: './playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /timezone\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      testIgnore: /timezone\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      },
    },
    {
      name: 'tz-new-york',
      testMatch: /timezone\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        timezoneId: 'America/New_York',
        locale: 'en-US',
      },
    },
  ],
});
