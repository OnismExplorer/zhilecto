import { defineConfig, devices } from "@playwright/test";
import { e2eEnv } from "./tests/support/e2e-env";

// End-to-end tests run a production build against the isolated e2e database
// (.env.e2e on PostgreSQL, or .tmp/e2e.db with E2E_DRIVER=sqlite).
const env = e2eEnv();
const PORT = 3100;
export const MOCK_PORT = 3199;
export const MOCK_SMTP_PORT = 3198;
/** Also in tests/e2e/ops.spec.ts. */
const E2E_CRON_SECRET = "e2e-cron-secret-0123456789";
// 可复用已安装的完整 Chromium（新 headless 模式），无需额外下载 headless shell。
const chromiumChannel = process.env.E2E_CHROMIUM_CHANNEL ? { channel: process.env.E2E_CHROMIUM_CHANNEL } : {};

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        ...chromiumChannel,
        viewport: { width: 1440, height: 900 },
        // A synthetic microphone for the mock-interview recording test.
        launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
      },
      testIgnore: /mobile/,
    },
    // Cross-browser runs (E2E_BROWSERS=all): the same desktop journeys in Firefox and WebKit (Safari's
    // engine). Chromium-only: the interview test (synthetic microphone) and the PWA offline test
    // (Playwright's offline emulation does not cover service-worker navigations in Firefox/WebKit).
    ...(process.env.E2E_BROWSERS === "all"
      ? [
          { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile|interview|offline\.spec/ },
          { name: "webkit", timeout: 180_000, expect: { timeout: 20_000 }, use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile|interview|offline\.spec/ },
        ]
      : []),
    { name: "mobile", use: { ...devices["Pixel 7"], ...chromiumChannel, viewport: { width: 390, height: 844 } }, testMatch: /mobile/ },
  ],
  webServer: [
    {
      // Stand-ins for GitHub OAuth and the AI provider (tests/e2e/mock-services.mjs).
      command: `node tests/e2e/mock-services.mjs`,
      url: `http://localhost:${MOCK_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      env: { MOCK_PORT: String(MOCK_PORT), MOCK_SMTP_PORT: String(MOCK_SMTP_PORT) },
    },
    {
      command: `npx next build && npx next start -p ${PORT}`,
      // A static asset confirms readiness before globalSetup migrates the isolated DB.
      url: `http://localhost:${PORT}/icon.png`,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      env: {
        ...env,
        NODE_ENV: "production",
        // The test server is plain HTTP; WebKit (unlike Chromium/Firefox) drops Secure cookies on http://localhost.
        COOKIE_SECURE: "false",
        APP_URL: `http://localhost:${PORT}`,
        GITHUB_CLIENT_ID: "e2e-client",
        GITHUB_CLIENT_SECRET: "e2e-secret",
        GITHUB_OAUTH_URL: `http://localhost:${MOCK_PORT}`,
        GITHUB_API_URL: `http://localhost:${MOCK_PORT}/api`,
        AI_PROVIDER: "anthropic",
        AI_API_KEY: "e2e-key",
        AI_BASE_URL: `http://localhost:${MOCK_PORT}/anthropic`,
        AI_ALLOWED_BASE_URLS: `http://localhost:${MOCK_PORT}/anthropic,http://localhost:${MOCK_PORT}/openai/v1,http://localhost:${MOCK_PORT}/gemini/v1beta`,
        AI_CODING_MODEL: "coding-e2e-fixed",
        AI_CODING_API_KEY: "e2e-coding-key",
        AI_CODING_BASE_URL: `http://localhost:${MOCK_PORT}/anthropic`,
        AI_CODING_CATALOG_PATH: ".tmp/e2e-ai-coding-catalog.json",
        // Reset links and sign-up confirmations go to the mock SMTP server (tests read them back).
        SMTP_URL: `smtp://localhost:${MOCK_SMTP_PORT}`,
        MAIL_FROM: "知拾 <noreply@zhilecto.test>",
        // Lets a test run the scheduler (reminders, error alerts) on demand.
        CRON_SECRET: E2E_CRON_SECRET,
      },
    },
  ],
});
