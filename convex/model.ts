import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { sha256 } from "./lib";
import * as L from "./limits";
import type { Snapshot } from "./snapshot";

type Target = Pick<Doc<"runs">, "owner" | "source" | "deviceId">;

/**
 * Store one snapshot. The bridge and the replay both use this function, so a
 * judge who watches a replay sees the same writes that a real computer causes.
 */
export async function writeSnapshot(
  ctx: MutationCtx,
  target: Target,
  existing: Doc<"runs"> | null,
  snap: Snapshot,
): Promise<{ runId: Id<"runs">; logNext: number }> {
  const fields = { ...snap.run, projectName: snap.projectName, updatedAt: Date.now() };
  const received = existing?.logNext ?? 0;
  // Skip lines that are stored already. Ignore a batch that would leave a gap:
  // the reply tells the computer where to continue.
  const fresh = snap.logStart <= received ? snap.log.slice(received - snap.logStart) : [];
  const logNext = received + fresh.length;

  let runId: Id<"runs">;
  if (existing) {
    runId = existing._id;
    await ctx.db.patch("runs", runId, { ...fields, logNext });
  } else {
    runId = await ctx.db.insert("runs", { ...target, ...fields, logNext });
  }
  for (const [i, line] of fresh.entries()) {
    await ctx.db.insert("logLines", { runId, seq: received + i, ...line });
  }
  await trimLog(ctx, runId, logNext);
  await writeTasks(ctx, runId, snap.tasks);
  if (snap.diff) await writeDiff(ctx, runId, snap.diff);
  return { runId, logNext };
}

async function trimLog(ctx: MutationCtx, runId: Id<"runs">, logNext: number) {
  const old = await ctx.db
    .query("logLines")
    .withIndex("by_runId_and_seq", (q) => q.eq("runId", runId).lt("seq", logNext - L.MAX_LOG_LINES))
    .take(L.MAX_LOG_BATCH);
  for (const line of old) await ctx.db.delete("logLines", line._id);
}

async function writeTasks(ctx: MutationCtx, runId: Id<"runs">, tasks: Snapshot["tasks"]) {
  const stored = await ctx.db
    .query("tasks")
    .withIndex("by_runId_and_order", (q) => q.eq("runId", runId))
    .take(L.MAX_TASKS);
  const byKey = new Map(stored.map((task) => [task.key, task]));
  for (const [order, task] of tasks.entries()) {
    const old = byKey.get(task.key);
    byKey.delete(task.key);
    if (!old) await ctx.db.insert("tasks", { runId, order, ...task });
    else if (old.state !== task.state || old.summary !== task.summary || old.order !== order || old.title !== task.title) {
      await ctx.db.patch("tasks", old._id, { order, ...task });
    }
  }
  for (const gone of byKey.values()) await ctx.db.delete("tasks", gone._id);
}

async function writeDiff(ctx: MutationCtx, runId: Id<"runs">, diff: NonNullable<Snapshot["diff"]>) {
  const hash = diff.text ? await sha256(diff.text) : "";
  const stored = await diffOf(ctx, runId);
  const next = { runId, text: diff.text, hash, withheld: diff.withheld };
  if (!stored) await ctx.db.insert("diffs", next);
  else if (stored.hash !== hash || stored.withheld !== diff.withheld) {
    await ctx.db.replace("diffs", stored._id, next);
  }
}

export function diffOf(ctx: { db: MutationCtx["db"] } | { db: import("./_generated/server").QueryCtx["db"] }, runId: Id<"runs">) {
  return ctx.db
    .query("diffs")
    .withIndex("by_runId", (q) => q.eq("runId", runId))
    .unique();
}

/** Delete a run and everything that belongs to it. The caps keep this in one transaction. */
export async function deleteRun(ctx: MutationCtx, runId: Id<"runs">) {
  if (!(await ctx.db.get("runs", runId))) return;
  const tasks = ctx.db.query("tasks").withIndex("by_runId_and_order", (q) => q.eq("runId", runId));
  for await (const row of tasks) await ctx.db.delete("tasks", row._id);
  const lines = ctx.db.query("logLines").withIndex("by_runId_and_seq", (q) => q.eq("runId", runId));
  for await (const row of lines) await ctx.db.delete("logLines", row._id);
  const diffs = ctx.db.query("diffs").withIndex("by_runId", (q) => q.eq("runId", runId));
  for await (const row of diffs) await ctx.db.delete("diffs", row._id);
  const commands = ctx.db.query("commands").withIndex("by_runId", (q) => q.eq("runId", runId));
  for await (const row of commands) await ctx.db.delete("commands", row._id);
  const approvals = ctx.db.query("approvals").withIndex("by_runId", (q) => q.eq("runId", runId));
  for await (const row of approvals) await ctx.db.delete("approvals", row._id);
  await ctx.db.delete("runs", runId);
}
