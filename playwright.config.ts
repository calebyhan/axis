import { defineConfig, devices } from "@playwright/test";
import { SERVER_TIME_ZONE, TIME_ZONE } from "./e2e/support/athlete";
import { localSupabase } from "./e2e/support/local-supabase";

export const APP_PORT = 34817;
const { url, publishableKey, secretKey } = localSupabase();

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure", timezoneId: TIME_ZONE, locale: "en-US" },
  projects: [
    { name: "iphone", use: devices["iPhone 15"] },
    { name: "desktop", use: devices["Desktop Chrome"] },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${APP_PORT}`,
    url: `http://localhost:${APP_PORT}/manifest.json`,
    timeout: 240_000,
    // These win over .env.local, so a test run cannot reach the live database.
    env: {
      TZ: SERVER_TIME_ZONE,
      NEXT_PUBLIC_APP_URL: `http://localhost:${APP_PORT}`,
      NEXT_PUBLIC_SUPABASE_URL: url,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      SUPABASE_SECRET_KEY: secretKey,
      NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY: "",
      STRAVA_CLIENT_ID: "test",
      STRAVA_CLIENT_SECRET: "test",
    },
  },
});
