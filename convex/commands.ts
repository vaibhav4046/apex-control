import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { fail, isActive, limitOrFail, requireOwner, visibleRun } from "./lib";
import * as L from "./limits";
import { diffOf } from "./model";

/** Fields of a command that the page may show. */
function shown(command: Doc<"commands">) {
  const { _id, _creationTime, kind, status, message, runId, goal, projectName } = command;
  return { _id, _creationTime, kind, status, message, runId, goal, projectName };
}

export const recent = query({
  args: {},
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const rows = await ctx.db
      .query("commands")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .order("desc")
      .take(5);
    return rows.map(shown);
  },
});

export const forRun = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return [];
    const rows = await ctx.db
      .query("commands")
      .withIndex("by_runId", (q) => q.eq("runId", run._id))
      .order("desc")
      .take(5);
    return rows.map(shown);
  },
});

/**
 * Start a goal in a project that the owner offered on the computer.
 * The page sends a project id and the goal text. It cannot send a path, a shell
 * command or a check command: there is no field for one.
 */
export const start = mutation({
  args: { projectId: v.id("projects"), goal: v.string() },
  handler: async (ctx, args): Promise<Id<"commands">> => {
    const owner = await requireOwner(ctx);
    const goal = args.goal.trim();
    if (!goal) fail("invalid", "Write a goal first.");
    if (goal.length > L.MAX_GOAL) fail("invalid", `A goal can have ${L.MAX_GOAL} characters.`);
    const project = await ctx.db.get("projects", args.projectId);
    if (!project || project.owner !== owner) {
      fail("not_found", "This computer does not offer that project any more.");
    }
    await limitOrFail(ctx, "command", owner);
    await requireOnline(ctx, project.deviceId);
    await requireFree(ctx, project.deviceId, owner);
    return await enqueue(ctx, {
      owner,
      deviceId: project.deviceId,
      kind: "start",
      projectName: project.name,
      goal,
    });
  },
});

export const stop = mutation({
  args: { runId: v.string() },
  handler: async (ctx, args): Promise<Id<"commands">> => {
    const run = await controllableRun(ctx, args.runId);
    if (!isActive(run)) fail("not_active", "This run is not active.");
    await refuseDuplicate(ctx, run, "stop");
    return await enqueue(ctx, {
      owner: run.owner,
      deviceId: run.deviceId,
      kind: "stop",
      runId: run._id,
    });
  },
});

/** Approve exactly the diff that the person read. */
export const apply = mutation({
  args: { runId: v.string(), diffHash: v.string() },
  handler: async (ctx, args): Promise<Id<"commands">> => {
    const run = await controllableRun(ctx, args.runId);
    if (run.state !== "done") fail("not_ready", "The run is not finished.");
    if (run.applied) fail("already_applied", "This change is applied already.");
    if (run.checkOk === false) fail("check_failed", "The check failed, so this change cannot be applied from here.");
    const diff = await diffOf(ctx, run._id);
    if (!diff?.text) fail("no_diff", "There is no diff to approve.");
    if (diff.hash !== args.diffHash) {
      fail("diff_changed", "The diff changed after you opened it. Read the new diff first.");
    }
    await refuseDuplicate(ctx, run, "apply");
    const commandId = await enqueue(ctx, {
      owner: run.owner,
      deviceId: run.deviceId,
      kind: "apply",
      runId: run._id,
      diffHash: diff.hash,
    });
    const identity = await ctx.auth.getUserIdentity();
    await ctx.db.insert("approvals", {
      runId: run._id,
      by: identity?.tokenIdentifier ?? "replay visitor",
      at: Date.now(),
      diffHash: diff.hash,
      commandId,
    });
    return commandId;
  },
});

/** Close a command that nobody claimed, or that was claimed and never answered. */
export const expire = internalMutation({
  args: { commandId: v.id("commands"), from: v.union(v.literal("pending"), v.literal("claimed")) },
  handler: async (ctx, args) => {
    const command = await ctx.db.get("commands", args.commandId);
    if (command?.status !== args.from) return;
    if (command.status === "pending") {
      await ctx.db.patch("commands", command._id, {
        status: "expired",
        message: "The computer did not pick this up in time. Nothing was done.",
      });
    } else {
      await ctx.db.patch("commands", command._id, {
        status: "failed",
        message: "The computer took this and then sent no result. Look at the computer.",
      });
      await ctx.scheduler.runAfter(0, internal.sentry.report, {
        where: "commands.expire",
        type: "CommandLost",
        message: `A ${command.kind} command was claimed and never answered`,
      });
    }
  },
});

async function controllableRun(ctx: MutationCtx, rawId: string): Promise<Doc<"runs">> {
  const run = await visibleRun(ctx, rawId);
  if (!run) fail("not_found", "This run does not exist.");
  // A replay has no owner, so its limit is per run.
  await limitOrFail(ctx, "command", run.source === "live" ? run.owner : run._id);
  if (run.deviceId) await requireOnline(ctx, run.deviceId);
  return run;
}

async function requireOnline(ctx: MutationCtx, deviceId: Id<"devices">) {
  const device = await ctx.db.get("devices", deviceId);
  if (!device || device.revokedAt) fail("revoked", "This computer is not paired any more.");
  const status = await ctx.db
    .query("deviceStatus")
    .withIndex("by_deviceId", (q) => q.eq("deviceId", deviceId))
    .unique();
  if (!status?.online || Date.now() - status.lastSeen > L.OFFLINE_AFTER) {
    fail("offline", "This computer is offline. Start the bridge on it and try again.");
  }
}

/** One GPU does one job. Refuse a second start while a run or a start is open. */
async function requireFree(ctx: MutationCtx, deviceId: Id<"devices">, owner: string) {
  for (const status of ["pending", "claimed"] as const) {
    const open = await ctx.db
      .query("commands")
      .withIndex("by_deviceId_and_status", (q) => q.eq("deviceId", deviceId).eq("status", status))
      .take(20);
    if (open.some((command) => command.kind === "start")) {
      fail("busy", "This computer is starting another goal.");
    }
  }
  const runs = await ctx.db
    .query("runs")
    .withIndex("by_owner", (q) => q.eq("owner", owner))
    .order("desc")
    .take(L.MAX_RUNS);
  if (runs.some((run) => run.deviceId === deviceId && isActive(run))) {
    fail("busy", "This computer is working on another goal. Stop it or wait.");
  }
}

async function refuseDuplicate(ctx: MutationCtx, run: Doc<"runs">, kind: "stop" | "apply") {
  const rows = await ctx.db
    .query("commands")
    .withIndex("by_runId", (q) => q.eq("runId", run._id))
    .order("desc")
    .take(10);
  const open = rows.some((c) => c.kind === kind && (c.status === "pending" || c.status === "claimed"));
  if (open) fail("busy", `This run has an open ${kind} request already.`);
}

type NewCommand = Omit<Doc<"commands">, "_id" | "_creationTime" | "status" | "expiresAt" | "message">;

async function enqueue(ctx: MutationCtx, command: NewCommand): Promise<Id<"commands">> {
  const expiresAt = Date.now() + L.COMMAND_TTL[command.kind];
  const commandId = await ctx.db.insert("commands", { ...command, status: "pending", expiresAt });
  await ctx.scheduler.runAt(expiresAt, internal.commands.expire, { commandId, from: "pending" });
  // A replay has no computer behind it. A scheduled function plays that part.
  if (!command.deviceId) await ctx.scheduler.runAfter(900, internal.replay.answer, { commandId });
  return commandId;
}
