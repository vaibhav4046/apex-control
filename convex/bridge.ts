import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { isActive, limiter } from "./lib";
import * as L from "./limits";
import { deleteRun, writeSnapshot } from "./model";
import { snapshotValidator } from "./snapshot";

/**
 * Functions behind the HTTP endpoints. Each one checks the token hash in the same
 * transaction as its work, so a revoked computer is locked out at once.
 * They return a refusal instead of throwing, because a throw would also undo the
 * rate limit counter.
 */
type Refusal = { ok: false; status: number; error: string; retryAfterS?: number };

async function authenticate(ctx: MutationCtx, tokenHash: string): Promise<Doc<"devices"> | Refusal> {
  const device = tokenHash
    ? await ctx.db
        .query("devices")
        .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
        .unique()
    : null;
  if (!device || device.revokedAt) return { ok: false, status: 401, error: "unknown or revoked device token" };
  const { ok, retryAfter } = await limiter.limit(ctx, "bridge", { key: device._id });
  if (!ok) return tooMany(retryAfter);
  await heartbeat(ctx, device._id);
  return device;
}

const isRefusal = (value: Doc<"devices"> | Refusal): value is Refusal => "ok" in value;

const tooMany = (retryAfter: number): Refusal => ({
  ok: false,
  status: 429,
  error: "too many requests",
  retryAfterS: Math.ceil(retryAfter / 1000),
});

async function heartbeat(ctx: MutationCtx, deviceId: Id<"devices">) {
  const now = Date.now();
  const status = await ctx.db
    .query("deviceStatus")
    .withIndex("by_deviceId", (q) => q.eq("deviceId", deviceId))
    .unique();
  if (!status) await ctx.db.insert("deviceStatus", { deviceId, online: true, lastSeen: now });
  else if (!status.online || now - status.lastSeen > L.HEARTBEAT_EVERY) {
    await ctx.db.patch("deviceStatus", status._id, { online: true, lastSeen: now });
  }
  if (!status?.online) {
    await ctx.scheduler.runAfter(L.OFFLINE_AFTER, internal.devices.watch, { deviceId });
  }
}

export const pair = internalMutation({
  args: { codeHash: v.string(), tokenHash: v.string(), name: v.string() },
  handler: async (ctx, args): Promise<Refusal | { ok: true; deviceId: Id<"devices"> }> => {
    const { ok, retryAfter } = await limiter.limit(ctx, "pairAttempt");
    if (!ok) return tooMany(retryAfter);
    const code = await ctx.db
      .query("pairCodes")
      .withIndex("by_codeHash", (q) => q.eq("codeHash", args.codeHash))
      .unique();
    // One answer for a wrong, used or old code.
    if (!code || code.expiresAt < Date.now()) {
      return { ok: false, status: 403, error: "this pairing code is wrong, used or expired" };
    }
    await ctx.db.delete("pairCodes", code._id);
    const devices = await ctx.db
      .query("devices")
      .withIndex("by_owner", (q) => q.eq("owner", code.owner))
      .order("desc")
      .take(50);
    if (devices.filter((device) => !device.revokedAt).length >= L.MAX_DEVICES) {
      return { ok: false, status: 409, error: `an account can have ${L.MAX_DEVICES} computers; remove one first` };
    }
    const deviceId = await ctx.db.insert("devices", {
      owner: code.owner,
      name: args.name,
      tokenHash: args.tokenHash,
    });
    await heartbeat(ctx, deviceId);
    return { ok: true, deviceId };
  },
});

/** Sent once when the bridge starts: the offered projects and the run it holds, if any. */
export const hello = internalMutation({
  args: { tokenHash: v.string(), projects: v.array(v.string()), runId: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<Refusal | { ok: true }> => {
    const device = await authenticate(ctx, args.tokenHash);
    if (isRefusal(device)) return device;

    const offered = new Set(args.projects);
    const stored = await ctx.db
      .query("projects")
      .withIndex("by_deviceId_and_name", (q) => q.eq("deviceId", device._id))
      .take(L.MAX_PROJECTS);
    for (const project of stored) {
      if (!offered.delete(project.name)) await ctx.db.delete("projects", project._id);
    }
    for (const name of offered) {
      await ctx.db.insert("projects", { owner: device.owner, deviceId: device._id, name });
    }

    // A run that was active before a restart has no process behind it any more.
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_owner", (q) => q.eq("owner", device.owner))
      .order("desc")
      .take(L.MAX_RUNS);
    for (const run of runs) {
      if (run.deviceId === device._id && isActive(run) && run.externalId !== args.runId) {
        await ctx.db.patch("runs", run._id, {
          state: "failed",
          report: "The bridge restarted during this run, so its last state is unknown.",
          updatedAt: Date.now(),
        });
      }
    }
    return { ok: true };
  },
});

type Claimed = {
  id: Id<"commands">;
  kind: "start" | "stop" | "apply";
  project?: string;
  goal?: string;
  run_id?: string;
  diff_hash?: string;
};

/**
 * Hand over the open commands. A mutation is a serializable transaction, so two
 * bridges that ask at the same moment can never receive the same command.
 */
export const claim = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args): Promise<Refusal | { ok: true; commands: Claimed[] }> => {
    const device = await authenticate(ctx, args.tokenHash);
    if (isRefusal(device)) return device;
    const now = Date.now();
    const pending = await ctx.db
      .query("commands")
      .withIndex("by_deviceId_and_status", (q) => q.eq("deviceId", device._id).eq("status", "pending"))
      .take(L.MAX_CLAIM);
    const commands: Claimed[] = [];
    for (const command of pending) {
      // The scheduled job closes it a moment later. Never hand it over here.
      if (command.expiresAt <= now) continue;
      const run = command.runId && (await ctx.db.get("runs", command.runId));
      await ctx.db.patch("commands", command._id, { status: "claimed" });
      await ctx.scheduler.runAfter(L.RESULT_TTL, internal.commands.expire, {
        commandId: command._id,
        from: "claimed",
      });
      commands.push({
        id: command._id,
        kind: command.kind,
        project: command.projectName,
        goal: command.goal,
        run_id: run?.externalId,
        diff_hash: command.diffHash,
      });
    }
    return { ok: true, commands };
  },
});

export const saveRun = internalMutation({
  args: { tokenHash: v.string(), snapshot: snapshotValidator },
  handler: async (
    ctx,
    args,
  ): Promise<Refusal | { ok: true; log_next: number }> => {
    const device = await authenticate(ctx, args.tokenHash);
    if (isRefusal(device)) return device;
    const { snapshot } = args;
    const project = await ctx.db
      .query("projects")
      .withIndex("by_deviceId_and_name", (q) => q.eq("deviceId", device._id).eq("name", snapshot.projectName))
      .unique();
    if (!project) return { ok: false, status: 403, error: "this computer does not offer that project" };
    const existing = await findRun(ctx, device._id, snapshot.run.externalId);
    const target = { owner: device.owner, source: "live" as const, deviceId: device._id };
    const { runId, logNext } = await writeSnapshot(ctx, target, existing, snapshot);
    if (!existing) {
      await ctx.scheduler.runAfter(L.RUN_TTL, internal.runs.purge, { runId });
      await dropOldRuns(ctx, device.owner);
    }
    return { ok: true, log_next: logNext };
  },
});

export const result = internalMutation({
  args: {
    tokenHash: v.string(),
    commandId: v.string(),
    ok: v.boolean(),
    message: v.string(),
    runId: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args): Promise<Refusal | { ok: true }> => {
    const device = await authenticate(ctx, args.tokenHash);
    if (isRefusal(device)) return device;
    const commandId = ctx.db.normalizeId("commands", args.commandId);
    const command = commandId && (await ctx.db.get("commands", commandId));
    if (!command || command.deviceId !== device._id) return { ok: false, status: 404, error: "unknown command" };
    if (command.status !== "claimed") return { ok: false, status: 409, error: `command is ${command.status}` };
    const run = args.runId ? await findRun(ctx, device._id, args.runId) : null;
    await ctx.db.patch("commands", command._id, {
      status: args.ok ? "done" : "failed",
      message: args.message,
      ...(run ? { runId: run._id } : {}),
    });
    return { ok: true };
  },
});

function findRun(ctx: MutationCtx, deviceId: Id<"devices">, externalId: string) {
  return ctx.db
    .query("runs")
    .withIndex("by_deviceId_and_externalId", (q) => q.eq("deviceId", deviceId).eq("externalId", externalId))
    .unique();
}

async function dropOldRuns(ctx: MutationCtx, owner: string) {
  const runs = await ctx.db
    .query("runs")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .order("desc")
    .take(L.MAX_RUNS + 1);
  if (runs.length > L.MAX_RUNS) await deleteRun(ctx, runs[L.MAX_RUNS]._id);
}
