import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/**
 * Smoke tests for each phase (docs/DEMO.md), in Arabic and English, with axe accessibility checks.
 * Needs a seeded database (pnpm db:reset) and a built app (pnpm build). The tests share the
 * seeded data, so they run in one worker, in order.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Long enough for a sign-in to wait out the rate limit window once (helpers.ts).
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL, trace: "off", screenshot: "only-on-failure", locale: "ar-SA", timezoneId: "Asia/Riyadh" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm --filter @murshid/web start",
        cwd: root,
        url: `${baseURL}/api/health/live`,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
