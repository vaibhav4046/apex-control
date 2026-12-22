import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import recordingJson from "./data/recording.json";
import { limitOrFail } from "./lib";
import * as L from "./limits";
import { writeSnapshot } from "./model";
import { parseSnapshot } from "./snapshot";

type Recording = {
  kind: "sample" | "recording";
  title: string;
  note: string;
  /** 2 means that the replay runs at twice the real speed. */
  speed: number;
  frames: { at_s: number; snapshot: Record<string, unknown> & { log: unknown[] } }[];
};
const recording = recordingJson as Recording;

export const info = query({
  args: {},
  handler: async () => ({
    kind: recording.kind,
    title: recording.title,
    note: recording.note,
    speed: recording.speed,
  }),
});

/** Anyone can start a replay. It gets its own run, so visitors do not disturb each other. */
export const start = mutation({
  args: {},
  handler: async (ctx): Promise<Id<"runs">> => {
    await limitOrFail(ctx, "replay");
    await limitOrFail(ctx, "replayDay");
    const runId = await writeFrame(ctx, null, 0);
    await ctx.scheduler.runAfter(L.REPLAY_TTL, internal.runs.purge, { runId });
    await scheduleFrame(ctx, runId, 1);
    return runId;
  },
});

export const step = internalMutation({
  args: { runId: v.id("runs"), index: v.number() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run || run.state === "stopped") return;
    await writeFrame(ctx, run._id, args.index);
    await scheduleFrame(ctx, run._id, args.index + 1);
  },
});

async function writeFrame(ctx: MutationCtx, runId: Id<"runs"> | null, index: number) {
  // Each frame holds its new log lines only.
  const logStart = recording.frames.slice(0, index).reduce((sum, frame) => sum + frame.snapshot.log.length, 0);
  const snapshot = parseSnapshot({ ...recording.frames[index].snapshot, log_start: logStart });
  const existing = runId && (await ctx.db.get("runs", runId));
  const target = { owner: "public replay", source: recording.kind };
  return (await writeSnapshot(ctx, target, existing, snapshot)).runId;
}

async function scheduleFrame(ctx: MutationCtx, runId: Id<"runs">, index: number) {
  if (index >= recording.frames.length) return;
  const gap = recording.frames[index].at_s - recording.frames[index - 1].at_s;
  await ctx.scheduler.runAfter((gap * 1000) / recording.speed, internal.replay.step, { runId, index });
}

/** Plays the part of the computer: take the command, then report the result. */
export const answer = internalMutation({
  args: { commandId: v.id("commands") },
  handler: async (ctx, args) => {
    const command = await ctx.db.get("commands", args.commandId);
    if (!command?.runId || command.deviceId) return;
    if (command.status === "pending") {
      await ctx.db.patch("commands", command._id, { status: "claimed" });
      await ctx.scheduler.runAfter(900, internal.replay.answer, args);
      return;
    }
    const run = await ctx.db.get("runs", command.runId);
    if (command.status !== "claimed" || !run) return;
    const isStop = command.kind === "stop";
    const message = isStop ? "Replay stopped." : "Replay: the change counts as applied. No real file changed.";
    await ctx.db.patch("runs", run._id, {
      ...(isStop ? { state: "stopped" as const } : { applied: true }),
      logNext: run.logNext + 1,
      updatedAt: Date.now(),
    });
    await ctx.db.insert("logLines", { runId: run._id, seq: run.logNext, at: run.elapsedS, text: message });
    await ctx.db.patch("commands", command._id, { status: "done", message });
  },
});
