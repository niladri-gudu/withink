import { defineConfig, devices } from "@playwright/test";

/**
 * Browser E2E for the Withink web app.
 *
 * The web server is fully isolated: `scripts/e2e-server.mjs` starts a local
 * MongoDB container, drops its database, and boots `next dev` on port 3100
 * with synthetic env. It refuses any non-local Mongo URI, so a run can never
 * touch production data.
 *
 * One worker keeps the single dev server + database deterministic. Each test
 * creates its own account, so tests stay independent regardless of order.
 */
const PORT = Number(process.env.E2E_PORT || 3100);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 180_000,
  expect: { timeout: 25_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 25_000,
    navigationTimeout: 120_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: "**/mobile/**",
    },
    // A real touch/mobile descriptor (isMobile + hasTouch + Pixel UA), not a
    // narrow desktop viewport. Mobile journeys live in e2e/mobile/.
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: "**/mobile/**/*.spec.ts",
    },
  ],
  webServer: [
    {
      command: "node scripts/e2e-server.mjs",
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      // Includes an optional production build before `next start`.
      timeout: 900_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    // The marketing site, used by the automated accessibility spec. Reusing an
    // already-running dev server keeps focused app runs cheap.
    {
      command: "pnpm --filter @withink/docs dev",
      url: "http://localhost:3001",
      reuseExistingServer: true,
      timeout: 300_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});
