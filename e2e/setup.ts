import { ConvexHttpClient } from "convex/browser";
import { execFileSync, execSync } from "node:child_process";
import { utimesSync } from "node:fs";
import { api } from "../convex/_generated/api";

export default async function setup() {
  const { jwks, token } = JSON.parse(process.env.APEX_SESSION!) as { jwks: string; token: string };
  // The key goes to the local deployment only: this file never runs "--prod".
  execFileSync(process.execPath, ["node_modules/convex/bin/main.js", "env", "set", "LOCAL_TEST_JWKS", jwks]);
  // Sign-in settings are read on a push, and "convex dev" pushes when a file changes.
  const now = new Date();
  utimesSync("convex/auth.config.ts", now, now);
  await signInWorks(token);
  execSync("npx static-hosting upload --build", { stdio: "pipe" });
}

async function signInWorks(token: string) {
  const client = new ConvexHttpClient("http://127.0.0.1:3210");
  client.setAuth(token);
  let last: unknown;
  for (let i = 0; i < 60; i++) {
    try {
      await client.query(api.devices.list);
      return;
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw new Error("the local backend did not accept the test sign-in", { cause: last });
}
