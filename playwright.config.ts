import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";

// Workers load this file again, so keep the first session in the environment.
process.env.APEX_SESSION ??= execFileSync("node", ["scripts/local-session.mjs"], { encoding: "utf8" });
const { token } = JSON.parse(process.env.APEX_SESSION) as { token: string };

/**
 * Needs no account and no key. Everything runs on this computer:
 * - 3211: the production build, served by Convex static hosting on a local backend
 * - 5173: the dev build with a local test sign-in in the place of WorkOS
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  timeout: 150_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: { channel: process.env.E2E_BROWSER ?? "chrome", trace: "retain-on-failure" },
  webServer: [
    { command: "npx convex dev", url: "http://127.0.0.1:3210/version", reuseExistingServer: true, timeout: 90_000 },
    {
      command: "npx vite",
      url: "http://localhost:5173",
      reuseExistingServer: false,
      env: { VITE_LOCAL_TEST_TOKEN: token },
    },
  ],
});
