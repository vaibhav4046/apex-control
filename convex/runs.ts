import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { fail, requireOwner, visibleRun } from "./lib";
import * as L from "./limits";
import { deleteRun, diffOf } from "./model";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const owner = await requireOwner(ctx);
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_owner", (q) => q.eq("owner", owner))
      .order("desc")
      .take(20);
    return runs.map((run) => ({
      _id: run._id,
      _creationTime: run._creationTime,
      goal: run.goal,
      state: run.state,
      applied: run.applied,
      projectName: run.projectName,
      deviceId: run.deviceId,
    }));
  },
});

/** The run, or null when it does not exist or belongs to another person. */
export const get = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return null;
    const { owner: _owner, deviceId, externalId: _externalId, ...shown } = run;
    const device = deviceId && (await ctx.db.get("devices", deviceId));
    const status =
      deviceId &&
      (await ctx.db
        .query("deviceStatus")
        .withIndex("by_deviceId", (q) => q.eq("deviceId", deviceId))
        .unique());
    return {
      ...shown,
      device: device
        ? {
            name: device.name,
            online: Boolean(status?.online) && !device.revokedAt,
            lastSeen: status?.lastSeen ?? device._creationTime,
          }
        : null,
    };
  },
});

export const tasks = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return [];
    return await ctx.db
      .query("tasks")
      .withIndex("by_runId_and_order", (q) => q.eq("runId", run._id))
      .take(L.MAX_TASKS);
  },
});

/** The newest lines, oldest first. */
export const log = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return [];
    const lines = await ctx.db
      .query("logLines")
      .withIndex("by_runId_and_seq", (q) => q.eq("runId", run._id))
      .order("desc")
      .take(200);
    return lines.reverse();
  },
});

export const diff = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return null;
    const stored = await diffOf(ctx, run._id);
    return stored && { text: stored.text, hash: stored.hash, withheld: stored.withheld };
  },
});

export const approvals = query({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    const run = await visibleRun(ctx, args.runId);
    if (!run) return [];
    const rows = await ctx.db
      .query("approvals")
      .withIndex("by_runId", (q) => q.eq("runId", run._id))
      .order("desc")
      .take(5);
    return rows.map(({ _id, at, diffHash }) => ({ _id, at, diffHash }));
  },
});

export const remove = mutation({
  args: { runId: v.string() },
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const run = await visibleRun(ctx, args.runId);
    if (!run || run.source !== "live") fail("not_found", "This run does not exist.");
    await deleteRun(ctx, run._id);
  },
});

/** Scheduled when a run is created. */
export const purge = internalMutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    await deleteRun(ctx, args.runId);
  },
});
