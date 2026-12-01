import { defineConfig, devices } from "@playwright/test";

// Browser end-to-end tests: the real Next.js build talks to the real FastAPI
// app. Only the LLM call is faked (see backend/tests/e2e_server.py).
//
//   npm run test:e2e
//
// Env:
//   E2E_PYTHON        Python with backend/requirements.txt installed (default: python)
//   PW_CHROMIUM_PATH  Use an already-installed Chromium instead of Playwright's own
//   E2E_SKIP_BUILD    Set to 1 if `npm run build` already ran with the e2e API URL

const API_PORT = 8010;
const WEB_PORT = 3010;
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: 0,
  reporter: CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    // Animations become opacity-only, so assertions don't wait on motion.
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
      },
    },
  ],
  webServer: [
    {
      command: `${process.env.E2E_PYTHON || "python"} ../backend/tests/e2e_server.py`,
      url: `${API_URL}/health`,
      env: { E2E_API_PORT: String(API_PORT), FRONTEND_ORIGIN: WEB_URL },
      reuseExistingServer: !CI,
      timeout: 30_000,
    },
    {
      command:
        (process.env.E2E_SKIP_BUILD === "1" ? "" : "npm run build && ") +
        `npx next start -p ${WEB_PORT}`,
      url: WEB_URL,
      env: { NEXT_PUBLIC_API_URL: API_URL },
      reuseExistingServer: !CI,
      timeout: 180_000,
    },
  ],
});
