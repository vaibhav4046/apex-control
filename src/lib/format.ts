import type { Doc } from "../../convex/_generated/dataModel";

export type RunState = Doc<"runs">["state"];
export type TaskState = Doc<"tasks">["state"];

export const isActive = (state: RunState) =>
  state === "planning" || state === "working" || state === "reviewing";

export function duration(seconds: number): string {
  const s = Math.floor(seconds);
  const mm = String(Math.floor(s / 60) % 60).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

export const timeOfDay = (ms: number) => clock.format(ms);
export const dateAndTime = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString() ? clock.format(ms) : `${day.format(ms)}, ${clock.format(ms)}`;

/** A log time is seconds since the start, a Unix time, or text from the computer. */
export function logTime(at: string | number): string {
  if (typeof at === "string") return at.slice(-8);
  return at > 1e9 ? timeOfDay(at > 1e12 ? at : at * 1000) : duration(at);
}

/** A task that still "runs" in a finished run was cut off. Say so. */
export function taskLabel(state: TaskState, runState: RunState): string {
  if (!isActive(runState) && state !== "done" && state !== "failed") return "Not finished";
  return { waiting: "Waiting", running: "Working", checking: "Checking", done: "Done", failed: "Failed" }[state];
}

export const runLabel: Record<RunState, string> = {
  idle: "Idle",
  planning: "Planning",
  working: "Working",
  reviewing: "Reviewing",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};
