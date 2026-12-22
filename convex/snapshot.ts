import type { Infer } from "convex/values";
import { v } from "convex/values";
import * as L from "./limits";
import { logLine, runFields, runState, taskFields, taskState } from "./schema";

/** What the HTTP action hands to the database after it checked the JSON. */
export const snapshotValidator = v.object({
  run: v.object(runFields),
  projectName: v.string(),
  tasks: v.array(v.object(taskFields)),
  logStart: v.number(),
  log: v.array(logLine),
  // Absent: no change since the last snapshot.
  diff: v.optional(v.object({ text: v.string(), withheld: v.optional(v.string()) })),
});
export type Snapshot = Infer<typeof snapshotValidator>;

export class BadRequest extends Error {}

type Json = Record<string, unknown>;

const RUN_STATES = runState.members.map((m) => m.value);
const TASK_STATES = taskState.members.map((m) => m.value);

export function record(value: unknown, field: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new BadRequest(`${field} must be an object`);
  }
  return value as Json;
}

/** Text is cut at the limit. A missing or null value becomes "". */
export function text(value: unknown, field: string, max: number): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") throw new BadRequest(`${field} must be a string`);
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function id(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[\w.:-]{1,80}$/.test(value)) {
    throw new BadRequest(`${field} must be 1 to 80 letters, digits, or . _ : -`);
  }
  return value;
}

export function list(value: unknown, field: string, max: number): unknown[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new BadRequest(`${field} must be a list`);
  if (value.length > max) throw new BadRequest(`${field} has more than ${max} items`);
  return value;
}

/** A project name is a label. Anything that looks like a path is refused. */
export function projectName(value: unknown): string {
  if (typeof value !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(value) || value.length > L.MAX_NAME) {
    throw new BadRequest("a project name can use letters, digits, spaces and . _ - only");
  }
  return value.trim();
}

/** Files must be relative to the project. An absolute path would show the folder layout. */
function relativeFile(value: unknown): string {
  const file = text(value, "tasks.files", L.MAX_TITLE).replaceAll("\\", "/");
  if (/^(\/|~|[A-Za-z]:)/.test(file) || file.split("/").includes("..")) {
    throw new BadRequest("tasks.files must be relative to the project");
  }
  return file;
}

function finite(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new BadRequest(`${field} must be a positive number`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, field: string, options: readonly T[]): T {
  const found = options.find((option) => option === value);
  if (!found) throw new BadRequest(`${field} must be one of ${options.join(", ")}`);
  return found;
}

function parseTask(value: unknown): Snapshot["tasks"][number] {
  const task = record(value, "tasks");
  return {
    key: id(task.id, "tasks.id"),
    title: text(task.title, "tasks.title", L.MAX_TITLE),
    files: list(task.files, "tasks.files", L.MAX_FILES).map(relativeFile),
    after: list(task.after, "tasks.after", L.MAX_TASKS).map((key) => id(key, "tasks.after")),
    state: oneOf(task.state, "tasks.state", TASK_STATES),
    summary: text(task.summary, "tasks.summary", L.MAX_SUMMARY),
  };
}

function parseLogLine(value: unknown): Snapshot["log"][number] {
  const line = record(value, "log");
  const at = typeof line.at === "number" ? (finite(line.at, "log.at") ?? 0) : text(line.at, "log.at", 40);
  return { at, text: text(line.text, "log.text", L.MAX_LINE) };
}

function parseDiff(body: Json): Snapshot["diff"] {
  const withheld = text(body.diff_withheld, "diff_withheld", L.MAX_TITLE);
  if (withheld) return { text: "", withheld };
  if (body.diff === undefined) return undefined;
  if (body.diff === null) return { text: "" };
  if (typeof body.diff !== "string") throw new BadRequest("diff must be a string");
  // A cut diff must never be approved, so a large one is refused and not trimmed.
  if (new TextEncoder().encode(body.diff).length > L.MAX_DIFF_BYTES) {
    throw new BadRequest(`diff is larger than ${L.MAX_DIFF_BYTES} bytes`);
  }
  return { text: body.diff };
}

export function parseSnapshot(value: unknown): Snapshot {
  const body = record(value, "body");
  const checkOk = body.check_ok ?? null;
  if (checkOk !== null && typeof checkOk !== "boolean") {
    throw new BadRequest("check_ok must be true, false or null");
  }
  const tasks = list(body.tasks, "tasks", L.MAX_TASKS).map(parseTask);
  if (new Set(tasks.map((task) => task.key)).size !== tasks.length) {
    throw new BadRequest("tasks.id must be unique");
  }
  return {
    run: {
      externalId: id(body.id, "id"),
      state: oneOf(body.state, "state", RUN_STATES),
      goal: text(body.goal, "goal", L.MAX_GOAL),
      check: text(body.check, "check", L.MAX_TITLE),
      checkOk,
      phaseModel: text(body.phase_model, "phase_model", L.MAX_NAME),
      elapsedS: finite(body.elapsed_s, "elapsed_s") ?? 0,
      tokS: finite(body.tok_s, "tok_s"),
      report: text(body.report, "report", L.MAX_REPORT),
      applied: body.applied === true,
    },
    projectName: projectName(body.project),
    tasks,
    logStart: Math.floor(finite(body.log_start, "log_start") ?? 0),
    log: list(body.log, "log", L.MAX_LOG_BATCH).map(parseLogLine),
    diff: parseDiff(body),
  };
}
