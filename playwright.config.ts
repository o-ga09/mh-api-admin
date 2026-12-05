import { defineConfig, devices } from "@playwright/test";

const AUTH_SECRET = process.env.AUTH_SECRET ?? "e2e-test-secret-0123456789abcdef";
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE_URL = process.env.BASE ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    url: `${BASE_URL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      AUTH_SECRET,
      AUTH_TRUST_HOST: "true",
      ALLOWED_SUBS: process.env.ALLOWED_SUBS ?? "e2e-owner",
      NEXT_PUBLIC_API_MOCKING: "enabled",
    },
  },
});
