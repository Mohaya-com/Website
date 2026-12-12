import { defineConfig, devices } from "@playwright/test";

// Chromium is pre-installed in CI/dev containers at /opt/pw-browsers; locally Playwright finds its own.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4175",
    // The service worker would cache the app between tests; PWA behaviour is checked separately.
    serviceWorkers: "block",
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    // The e2e build talks to a mocked backend (tests/e2e/mock-backend.ts), never a real project.
    command: "npm run build && npm run preview -- --port 4175 --strictPort",
    env: { VITE_SUPABASE_URL: "http://mock.invalid", VITE_SUPABASE_ANON_KEY: "e2e-anon-key" },
    url: "http://localhost:4175",
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: "mobile-320", use: { viewport: { width: 320, height: 568 }, hasTouch: true } },
    { name: "iphone-390", use: { ...devices["iPhone 13"], browserName: "chromium" } },
    { name: "ipad-768", use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 900 } } },
  ],
});
