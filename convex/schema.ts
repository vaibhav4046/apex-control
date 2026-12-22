import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const runState = v.union(
  v.literal("idle"),
  v.literal("planning"),
  v.literal("working"),
  v.literal("reviewing"),
  v.literal("done"),
  v.literal("failed"),
  v.literal("stopped"),
);

export const taskState = v.union(
  v.literal("waiting"),
  v.literal("running"),
  v.literal("checking"),
  v.literal("done"),
  v.literal("failed"),
);

export const taskFields = {
  key: v.string(),
  title: v.string(),
  files: v.array(v.string()),
  after: v.array(v.string()),
  state: taskState,
  summary: v.string(),
};

export const logLine = v.object({
  at: v.union(v.string(), v.number()),
  text: v.string(),
});

/** Fields of a run that come from the computer. */
export const runFields = {
  externalId: v.string(),
  state: runState,
  goal: v.string(),
  check: v.string(),
  checkOk: v.union(v.boolean(), v.null()),
  phaseModel: v.string(),
  elapsedS: v.number(),
  tokS: v.union(v.number(), v.null()),
  report: v.string(),
  applied: v.boolean(),
};

export default defineSchema({
  // One row per paired computer. The token itself is never stored.
  devices: defineTable({
    owner: v.string(),
    name: v.string(),
    tokenHash: v.string(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_owner", ["owner"])
    .index("by_tokenHash", ["tokenHash"]),

  // Kept apart from devices because it changes all the time.
  deviceStatus: defineTable({
    deviceId: v.id("devices"),
    online: v.boolean(),
    lastSeen: v.number(),
  }).index("by_deviceId", ["deviceId"]),

  pairCodes: defineTable({
    owner: v.string(),
    codeHash: v.string(),
    expiresAt: v.number(),
  })
    .index("by_codeHash", ["codeHash"])
    .index("by_owner", ["owner"]),

  // A name only. The folder path stays on the computer.
  projects: defineTable({
    owner: v.string(),
    deviceId: v.id("devices"),
    name: v.string(),
  }).index("by_deviceId_and_name", ["deviceId", "name"]),

  runs: defineTable({
    ...runFields,
    owner: v.string(),
    // "live" comes from a paired computer. The other two are public replays.
    source: v.union(v.literal("live"), v.literal("sample"), v.literal("recording")),
    deviceId: v.optional(v.id("devices")),
    projectName: v.string(),
    // Number of log lines received so far, including trimmed ones.
    logNext: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["owner"])
    .index("by_deviceId_and_externalId", ["deviceId", "externalId"]),

  tasks: defineTable({
    runId: v.id("runs"),
    order: v.number(),
    ...taskFields,
  }).index("by_runId_and_order", ["runId", "order"]),

  logLines: defineTable({
    runId: v.id("runs"),
    seq: v.number(),
    at: v.union(v.string(), v.number()),
    text: v.string(),
  }).index("by_runId_and_seq", ["runId", "seq"]),

  // Apart from runs, so a progress update does not send the diff again.
  diffs: defineTable({
    runId: v.id("runs"),
    text: v.string(),
    hash: v.string(),
    // Set when the computer has a diff but did not send it.
    withheld: v.optional(v.string()),
  }).index("by_runId", ["runId"]),

  commands: defineTable({
    owner: v.string(),
    deviceId: v.optional(v.id("devices")),
    kind: v.union(v.literal("start"), v.literal("stop"), v.literal("apply")),
    status: v.union(
      v.literal("pending"),
      v.literal("claimed"),
      v.literal("done"),
      v.literal("failed"),
      v.literal("expired"),
    ),
    projectName: v.optional(v.string()),
    goal: v.optional(v.string()),
    runId: v.optional(v.id("runs")),
    diffHash: v.optional(v.string()),
    expiresAt: v.number(),
    message: v.optional(v.string()),
  })
    .index("by_deviceId_and_status", ["deviceId", "status"])
    .index("by_owner", ["owner"])
    .index("by_runId", ["runId"]),

  approvals: defineTable({
    runId: v.id("runs"),
    by: v.string(),
    at: v.number(),
    diffHash: v.string(),
    commandId: v.id("commands"),
  }).index("by_runId", ["runId"]),
});
