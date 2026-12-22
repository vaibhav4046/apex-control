/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const error = { where: "POST /run", type: "TypeError", message: "boom" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setup(dsn?: string) {
  if (dsn) vi.stubEnv("SENTRY_DSN", dsn);
  const calls = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", calls);
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return { t, calls };
}

test("without a DSN nothing is sent", async () => {
  const { t, calls } = setup();
  expect(await t.action(internal.sentry.report, error)).toBe("off");
  expect(calls).not.toHaveBeenCalled();
});

test("with a DSN one envelope goes to the project of the DSN", async () => {
  const { t, calls } = setup("https://publickey@o1.ingest.example.com/42");
  expect(await t.action(internal.sentry.report, error)).toBe("sent");
  const [url, init] = calls.mock.calls[0];
  expect(url).toBe("https://o1.ingest.example.com/api/42/envelope/?sentry_version=7&sentry_key=publickey");
  const [header, item, event] = String(init.body).trim().split("\n").map((line) => JSON.parse(line));
  expect(item).toEqual({ type: "event" });
  expect(event.event_id).toBe(header.event_id);
  expect(event).toMatchObject({
    transaction: "POST /run",
    exception: { values: [{ type: "TypeError", value: "boom" }] },
  });
});
