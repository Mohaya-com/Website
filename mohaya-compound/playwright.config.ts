import { defineConfig, devices } from "@playwright/test";

// Chromium is pre-installed in CI/dev containers at /opt/pw-browsers; locally Playwright finds its own.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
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
