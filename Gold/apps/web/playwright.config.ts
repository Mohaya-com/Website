import { defineConfig } from '@playwright/test';

/** يشغّل الخادم بوضع العينة (ساعة ثابتة وقاعدة في الذاكرة) والواجهة، ثم يختبر كل شاشة. */
const API = Number(process.env.E2E_API_PORT ?? 8799);
const WEB = Number(process.env.E2E_WEB_PORT ?? 5199);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB}`,
    viewport: { width: 430, height: 900 },
    locale: 'ar-SA',
    timezoneId: 'Asia/Riyadh',
    trace: 'off',
  },
  webServer: [
    {
      command: 'pnpm --filter @meyar/api start',
      cwd: '../..',
      env: { DATA_MODE: 'fixture', PGLITE_DIR: 'memory', PORT: String(API), DISABLE_SCHEDULER: 'true', LOG_LEVEL: 'warn' },
      url: `http://127.0.0.1:${API}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${WEB} --strictPort --bypass-lock`,
      env: { MEYAR_API_URL: `http://127.0.0.1:${API}` },
      url: `http://127.0.0.1:${WEB}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
