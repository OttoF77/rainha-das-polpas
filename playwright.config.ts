import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3218",
    trace: "on-first-retry",
  },
  webServer: [
    { command: "node --import tsx e2e/sysotto-fixture.ts", port: 3219 },
    {
      command: "npm run build -- --webpack && cp -R .next/static .next/standalone/.next/static && cp -R public .next/standalone/public && node .next/standalone/server.js",
      timeout: 120_000,
      port: 3218,
      env: {
        HOSTNAME: "127.0.0.1",
        PORT: "3218",
        SYSOTTO_API_UPSTREAM: "http://127.0.0.1:3219",
        SYSOTTO_SITES_INDEXABLE: "true",
        SYSOTTO_CATALOG_CACHE_TTL_MS: "60000",
        SYSOTTO_REVALIDATE_WEBHOOK_SECRET: "e2e-rainha-catalog-webhook-secret-32chars",
        NEXT_PUBLIC_SITE_URL: "",
        NEXT_PUBLIC_BASE_PATH: "",
      },
    },
  ],
  projects: [
    {
      name: "Desktop Chrome",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "Mobile Chrome",
      use: { ...devices["Pixel 5"] },
    },
  ],
});
