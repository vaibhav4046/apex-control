/// <reference types="vite/client" />
import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import * as L from "./limits";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const DIFF = "diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-old\n+new\n";

function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  const ada = t.withIdentity({ subject: "ada", issuer: "https://test" });
  const eve = t.withIdentity({ subject: "eve", issuer: "https://test" });
  return { t, ada, eve };
}
type Setup = ReturnType<typeof setup>;

async function post(t: Setup["t"], path: string, body: unknown, token = "") {
  const response = await t.fetch(`/bridge/v1${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

async function pair({ t }: Setup, person: Setup["ada"], projects = ["ledger"]) {
  const { code } = await person.action(api.devices.createPairCode);
  const paired = await post(t, "/pair", { code, device_name: "Laptop" });
  const token: string = paired.body.token;
  await post(t, "/hello", { projects, run_id: null }, token);
  const [device] = await person.query(api.devices.list);
  return { token, code, device };
}

const snapshot = (change: Record<string, unknown> = {}) => ({
  id: "run-1",
  project: "ledger",
  state: "working",
  goal: "Add a flag",
  check: "pytest -q",
  check_ok: null,
  phase_model: "local",
  elapsed_s: 3,
  tok_s: null,
  tasks: [{ id: "a", title: "Part A", files: ["a.py"], after: [], state: "running", summary: "" }],
  log_start: 0,
  log: [{ at: 1, text: "one" }],
  report: "",
  applied: false,
  ...change,
});

/** A finished run with a diff, and its public id. */
async function finishedRun(s: Setup, person: Setup["ada"], token: string, change = {}) {
  await post(s.t, "/run", snapshot({ state: "done", check_ok: true, diff: DIFF, ...change }), token);
  const [run] = await person.query(api.runs.list);
  const diff = await person.query(api.runs.diff, { runId: run._id });
  return { runId: run._id, hash: diff!.hash };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pairing", () => {
  test("a code works once and only a hash of the token is stored", async () => {
    const s = setup();
    const { token, code } = await pair(s, s.ada);
    expect(token).toMatch(/^apx_[0-9a-f]{64}$/);
    const second = await post(s.t, "/pair", { code, device_name: "Other" });
    expect(second.status).toBe(403);
    const stored = JSON.stringify(await s.t.run((ctx) => ctx.db.query("devices").collect()));
    expect(stored).not.toContain(token);
    expect(await s.t.run((ctx) => ctx.db.query("pairCodes").collect())).toEqual([]);
  });

  test("a code expires", async () => {
    const s = setup();
    const { code } = await s.ada.action(api.devices.createPairCode);
    vi.advanceTimersByTime(L.PAIR_CODE_TTL + 1);
    expect((await post(s.t, "/pair", { code, device_name: "Laptop" })).status).toBe(403);
  });

  test("a new code cancels the old one", async () => {
    const s = setup();
    const { code } = await s.ada.action(api.devices.createPairCode);
    await s.ada.action(api.devices.createPairCode);
    expect((await post(s.t, "/pair", { code, device_name: "Laptop" })).status).toBe(403);
  });

  test("guesses are limited", async () => {
    const s = setup();
    let last = 0;
    for (let i = 0; i <= 120; i++) last = (await post(s.t, "/pair", { code: "AAAAAAAA", device_name: "x" })).status;
    expect(last).toBe(429);
  });

  test("an account has a device limit", async () => {
    const s = setup();
    for (let i = 0; i < L.MAX_DEVICES; i++) {
      await pair(s, s.ada);
      vi.advanceTimersByTime(60_000);
    }
    const { code } = await s.ada.action(api.devices.createPairCode);
    expect((await post(s.t, "/pair", { code, device_name: "x" })).status).toBe(409);
  });

  test("a signed-out person cannot make a code", async () => {
    const { t } = setup();
    await expect(t.action(api.devices.createPairCode)).rejects.toThrow("Sign in first");
  });

  test("a revoked token stops working at once and its commands are closed", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" });
    await s.ada.mutation(api.devices.revoke, { deviceId: device._id });
    expect((await post(s.t, "/commands/claim", {}, token)).status).toBe(401);
    expect(await s.ada.query(api.devices.list)).toEqual([]);
    expect((await s.ada.query(api.commands.recent))[0].status).toBe("failed");
  });
});

describe("ownership", () => {
  test("another person sees nothing and changes nothing", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    const { runId, hash } = await finishedRun(s, s.ada, token);
    for (const person of [s.eve, s.t]) {
      expect(await person.query(api.runs.get, { runId })).toBeNull();
      expect(await person.query(api.runs.diff, { runId })).toBeNull();
      expect(await person.query(api.runs.tasks, { runId })).toEqual([]);
      expect(await person.query(api.runs.log, { runId })).toEqual([]);
      expect(await person.query(api.commands.forRun, { runId })).toEqual([]);
      expect(await person.query(api.runs.approvals, { runId })).toEqual([]);
      await expect(person.mutation(api.commands.apply, { runId, diffHash: hash })).rejects.toThrow("does not exist");
      await expect(person.mutation(api.commands.stop, { runId })).rejects.toThrow("does not exist");
      await expect(person.mutation(api.runs.remove, { runId })).rejects.toThrow();
      await expect(person.mutation(api.devices.revoke, { deviceId: device._id })).rejects.toThrow();
      await expect(
        person.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Mine now" }),
      ).rejects.toThrow();
    }
    expect(await s.eve.query(api.runs.list)).toEqual([]);
    expect(await s.eve.query(api.devices.list)).toEqual([]);
    await expect(s.t.query(api.runs.list)).rejects.toThrow("Sign in first");
  });

  test("one computer cannot answer a command of another", async () => {
    const s = setup();
    const a = await pair(s, s.ada);
    const e = await pair(s, s.eve);
    await s.ada.mutation(api.commands.start, { projectId: a.device.projects[0]._id, goal: "Go" });
    expect((await post(s.t, "/commands/claim", {}, e.token)).body.commands).toEqual([]);
    const claimed = await post(s.t, "/commands/claim", {}, a.token);
    const id = claimed.body.commands[0].id;
    expect((await post(s.t, "/commands/result", { id, ok: true, message: "" }, e.token)).status).toBe(404);
  });

  test("the page never receives the owner id or the id from the computer", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const { runId } = await finishedRun(s, s.ada, token);
    const run = await s.ada.query(api.runs.get, { runId });
    expect(run).not.toHaveProperty("owner");
    expect(run).not.toHaveProperty("externalId");
    expect(run?.device).toMatchObject({ name: "Laptop", online: true });
  });
});

describe("commands", () => {
  test("a command is claimed once, then answered once", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: " Add a flag " });
    const claims = await Promise.all([1, 2, 3].map(() => post(s.t, "/commands/claim", {}, token)));
    const commands = claims.flatMap((claim) => claim.body.commands);
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ kind: "start", project: "ledger", goal: "Add a flag" });
    expect(Object.keys(commands[0]).sort()).toEqual(["goal", "id", "kind", "project"]);

    await post(s.t, "/run", snapshot(), token);
    const answer = { id: commands[0].id, ok: true, message: "Started.", run_id: "run-1" };
    expect((await post(s.t, "/commands/result", answer, token)).status).toBe(200);
    expect((await post(s.t, "/commands/result", answer, token)).status).toBe(409);
    const [command] = await s.ada.query(api.commands.recent);
    const [run] = await s.ada.query(api.runs.list);
    expect(command).toMatchObject({ status: "done", runId: run._id });
  });

  test("a command that nobody claims expires and is never handed over", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" });
    vi.advanceTimersByTime(L.COMMAND_TTL.start + 1);
    await s.t.finishInProgressScheduledFunctions();
    expect((await s.ada.query(api.commands.recent))[0].status).toBe("expired");
    expect((await post(s.t, "/commands/claim", {}, token)).body.commands).toEqual([]);
  });

  test("an old command is not handed over, even before the scheduled job closed it", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" });
    // Moves the clock without running the scheduled job.
    vi.setSystemTime(Date.now() + L.COMMAND_TTL.start + 1);
    expect((await post(s.t, "/commands/claim", {}, token)).body.commands).toEqual([]);
  });

  test("a claimed command without an answer is reported as lost, not as expired", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" });
    await post(s.t, "/commands/claim", {}, token);
    vi.advanceTimersByTime(L.COMMAND_TTL.start + 1);
    await s.t.finishInProgressScheduledFunctions();
    expect((await s.ada.query(api.commands.recent))[0].status).toBe("claimed");
    vi.advanceTimersByTime(L.RESULT_TTL);
    await s.t.finishInProgressScheduledFunctions();
    expect((await s.ada.query(api.commands.recent))[0].status).toBe("failed");
  });

  test("start needs a goal, an online computer and a free computer", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    const projectId = device.projects[0]._id;
    const start = (goal: string) => s.ada.mutation(api.commands.start, { projectId, goal });
    await expect(start("  ")).rejects.toThrow("Write a goal");
    await expect(start("x".repeat(L.MAX_GOAL + 1))).rejects.toThrow("characters");
    await post(s.t, "/run", snapshot(), token);
    await expect(start("Go")).rejects.toThrow("another goal");
    vi.advanceTimersByTime(L.OFFLINE_AFTER + 1);
    await expect(start("Go")).rejects.toThrow("offline");
  });

  test("a project that the computer stops offering cannot be started", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    await post(s.t, "/hello", { projects: ["other"], run_id: null }, token);
    await expect(
      s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" }),
    ).rejects.toThrow("does not offer");
  });

  test("accepted commands are limited", async () => {
    const s = setup();
    const { token, device } = await pair(s, s.ada);
    const start = () => s.ada.mutation(api.commands.start, { projectId: device.projects[0]._id, goal: "Go" });
    for (let i = 0; i < 12; i++) {
      await start();
      const { body } = await post(s.t, "/commands/claim", {}, token);
      await post(s.t, "/commands/result", { id: body.commands[0].id, ok: false, message: "no" }, token);
    }
    await expect(start()).rejects.toThrow("Too many requests");
  });
});

describe("approval", () => {
  test("names the exact diff that the person read", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const { runId, hash } = await finishedRun(s, s.ada, token);
    await expect(s.ada.mutation(api.commands.apply, { runId, diffHash: "0".repeat(64) })).rejects.toThrow("changed");
    await post(s.t, "/run", snapshot({ state: "done", check_ok: true, diff: `${DIFF}+more\n`, log: [] }), token);
    await expect(s.ada.mutation(api.commands.apply, { runId, diffHash: hash })).rejects.toThrow("changed");

    const now = await s.ada.query(api.runs.diff, { runId });
    await s.ada.mutation(api.commands.apply, { runId, diffHash: now!.hash });
    const claimed = await post(s.t, "/commands/claim", {}, token);
    expect(claimed.body.commands[0]).toMatchObject({ kind: "apply", run_id: "run-1", diff_hash: now!.hash });
    const saved = await s.t.run((ctx) => ctx.db.query("approvals").collect());
    expect(saved).toMatchObject([{ by: "https://test|ada", diffHash: now!.hash }]);
    await expect(s.ada.mutation(api.commands.apply, { runId, diffHash: now!.hash })).rejects.toThrow("open apply");
  });

  test.each([
    ["an unfinished run", { state: "reviewing" }, "not finished"],
    ["a failed check", { check_ok: false }, "check failed"],
    ["an applied change", { applied: true }, "applied already"],
    ["a diff that was not sent", { diff: undefined, diff_withheld: "not shared" }, "no diff"],
  ])("is refused for %s", async (_name, change, message) => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const { runId, hash } = await finishedRun(s, s.ada, token, change);
    await expect(s.ada.mutation(api.commands.apply, { runId, diffHash: hash })).rejects.toThrow(message);
  });

  test("stop works only for an active run", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    await post(s.t, "/run", snapshot(), token);
    const [run] = await s.ada.query(api.runs.list);
    await s.ada.mutation(api.commands.stop, { runId: run._id });
    await post(s.t, "/run", snapshot({ state: "stopped" }), token);
    await expect(s.ada.mutation(api.commands.stop, { runId: run._id })).rejects.toThrow("not active");
  });
});

describe("snapshots", () => {
  test("log lines are stored once, in order, and capped", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const lines = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({ at: from + i, text: `line ${from + i}` }));
    await post(s.t, "/run", snapshot({ log: lines(0, 3) }), token);
    const repeat = await post(s.t, "/run", snapshot({ log_start: 1, log: lines(1, 4) }), token);
    expect(repeat.body.log_next).toBe(5);
    const gap = await post(s.t, "/run", snapshot({ log_start: 9, log: lines(9, 1) }), token);
    expect(gap.body.log_next).toBe(5);
    for (let from = 5; from < 605; from += 100) {
      await post(s.t, "/run", snapshot({ log_start: from, log: lines(from, 100) }), token);
    }
    const stored = await s.t.run((ctx) => ctx.db.query("logLines").collect());
    expect(stored).toHaveLength(L.MAX_LOG_LINES);
    expect(stored.at(-1)?.text).toBe("line 604");
  });

  test("tasks follow the snapshot", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    await post(s.t, "/run", snapshot(), token);
    const next = [{ id: "b", title: "Part B", files: [], after: [], state: "done", summary: "ok" }];
    await post(s.t, "/run", snapshot({ tasks: next, log: [] }), token);
    const [run] = await s.ada.query(api.runs.list);
    const tasks = await s.ada.query(api.runs.tasks, { runId: run._id });
    expect(tasks.map((task) => [task.key, task.state])).toEqual([["b", "done"]]);
  });

  test.each([
    ["not JSON", "{", "not valid JSON"],
    ["a list", [], "must be an object"],
    ["an unknown state", snapshot({ state: "hacked" }), "state must be one of"],
    ["an absolute path", snapshot({ tasks: [{ id: "a", files: ["C:\\me\\a.py"], state: "done" }] }), "relative"],
    ["a parent path", snapshot({ tasks: [{ id: "a", files: ["../a.py"], state: "done" }] }), "relative"],
    ["a path as project", snapshot({ project: "/home/me/ledger" }), "project name"],
    ["a large diff", snapshot({ diff: "x".repeat(L.MAX_DIFF_BYTES + 1) }), "larger"],
    ["too many tasks", snapshot({ tasks: Array(L.MAX_TASKS + 1).fill({}) }), "more than"],
    ["a repeated task id", snapshot({ tasks: Array(2).fill({ id: "a", state: "done" }) }), "unique"],
  ])("%s is refused with a reason", async (_name, body, reason) => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const answer = await post(s.t, "/run", body, token);
    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain(reason);
  });

  test("a body over the limit, a bad token and a foreign project are refused", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    expect((await post(s.t, "/run", "x".repeat(L.MAX_BODY_BYTES + 1), token)).status).toBe(413);
    expect((await post(s.t, "/run", snapshot(), `apx_${"0".repeat(64)}`)).status).toBe(401);
    expect((await post(s.t, "/run", snapshot(), "")).status).toBe(401);
    expect((await post(s.t, "/run", snapshot({ project: "secret" }), token)).status).toBe(403);
  });

  test("a restart of the bridge closes the run that it lost", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    await post(s.t, "/run", snapshot(), token);
    await post(s.t, "/hello", { projects: ["ledger"], run_id: null }, token);
    expect((await s.ada.query(api.runs.list))[0].state).toBe("failed");
  });

  test("delete removes every row of the run", async () => {
    const s = setup();
    const { token } = await pair(s, s.ada);
    const { runId, hash } = await finishedRun(s, s.ada, token);
    await s.ada.mutation(api.commands.apply, { runId, diffHash: hash });
    await s.ada.mutation(api.runs.remove, { runId });
    const left = await s.t.run(async (ctx) =>
      Promise.all(
        (["runs", "tasks", "logLines", "diffs", "commands", "approvals"] as const).map(
          async (table) => (await ctx.db.query(table).collect()).length,
        ),
      ),
    );
    expect(left).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

test("a silent computer goes offline by a scheduled function and comes back", async () => {
  const s = setup();
  const { token } = await pair(s, s.ada);
  expect((await s.ada.query(api.devices.list))[0].online).toBe(true);
  vi.advanceTimersByTime(L.OFFLINE_AFTER + 1);
  await s.t.finishInProgressScheduledFunctions();
  expect((await s.ada.query(api.devices.list))[0].online).toBe(false);
  await post(s.t, "/commands/claim", {}, token);
  expect((await s.ada.query(api.devices.list))[0].online).toBe(true);
});

describe("replay", () => {
  async function playToEnd(t: Setup["t"], runId: Id<"runs">) {
    for (let i = 0; i < 80; i++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
    return await t.query(api.runs.get, { runId });
  }

  test("a visitor without an account watches, reads the diff and approves it", async () => {
    const { t } = setup();
    const runId = await t.mutation(api.replay.start);
    expect(await t.query(api.runs.get, { runId })).toMatchObject({ state: "planning", source: "sample", device: null });
    expect(await playToEnd(t, runId)).toMatchObject({ state: "done", checkOk: true, applied: false });
    const diff = await t.query(api.runs.diff, { runId });
    await expect(t.mutation(api.commands.apply, { runId, diffHash: "bad" })).rejects.toThrow("changed");
    await t.mutation(api.commands.apply, { runId, diffHash: diff!.hash });
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
    expect(await t.query(api.runs.get, { runId })).toMatchObject({ applied: true });
    expect((await t.query(api.runs.log, { runId })).at(-1)?.text).toContain("No real file changed");
  });

  test("stop ends the replay", async () => {
    const { t } = setup();
    const runId = await t.mutation(api.replay.start);
    await t.mutation(api.commands.stop, { runId });
    expect(await playToEnd(t, runId)).toMatchObject({ state: "stopped" });
  });

  test("a replay is deleted later and never shows up for an owner", async () => {
    const s = setup();
    const runId = await s.t.mutation(api.replay.start);
    expect(await s.ada.query(api.runs.list)).toEqual([]);
    vi.advanceTimersByTime(L.REPLAY_TTL + 1);
    await s.t.finishInProgressScheduledFunctions();
    expect(await s.t.query(api.runs.get, { runId })).toBeNull();
  });
});
