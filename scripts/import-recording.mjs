// Replaces the sample run on the public page with a real one.
//
//   node scripts/import-recording.mjs run.jsonl  --title "Fix the parser"
//   node scripts/import-recording.mjs state.json --title "Fix the parser"
//
// run.jsonl comes from "apex_bridge.py run --record run.jsonl". It has every state
// with its time, so the replay is exact. A single state.json has only the last
// state and the log. The replay then shows the log by its times and the workers at
// the end, and the page says so.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const OUTPUT = new URL("../convex/data/recording.json", import.meta.url);
const TARGET_S = 75; // a longer run plays faster
const MIN_GAP_S = 0.5; // on the screen; closer frames are joined
const DAY_S = 86_400;

/** Seconds from a number, an ISO time or HH:MM:SS. */
function seconds(at) {
  if (typeof at === "number") return at > 1e12 ? at / 1000 : at;
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(at);
  if (clock) return clock[1] * 3600 + clock[2] * 60 + Number(clock[3] ?? 0);
  const parsed = Date.parse(at) / 1000;
  if (Number.isNaN(parsed)) throw new Error(`cannot read the log time "${at}"; record the run with --record`);
  return parsed;
}

function framesFromRecord(text) {
  return text.trim().split(/\r?\n/).map((line) => {
    const { at_s, snapshot } = JSON.parse(line);
    delete snapshot.log_start;
    return { at_s, snapshot };
  });
}

function framesFromState(state, project) {
  if (!state.log?.length) throw new Error("this state has no log, so there is nothing to replay");
  const start = seconds(state.log[0].at);
  const lines = state.log.map(({ at, text }) => {
    const since = seconds(at) - start;
    return { at: Math.round(since < 0 ? since + DAY_S : since), text };
  });
  const base = {
    id: String(state.id), project, goal: state.goal, check: state.check ?? "", check_ok: null,
    phase_model: "", tok_s: null, tasks: [], report: "", applied: false,
  };
  const frames = [...Map.groupBy(lines, (line) => line.at)].map(([at_s, log]) => ({
    at_s,
    snapshot: { ...base, state: "working", elapsed_s: at_s, log },
  }));
  const { log: _log, diff, ...last } = state;
  const end = Math.max(state.elapsed_s ?? 0, lines.at(-1).at + 1);
  frames.push({ at_s: end, snapshot: { ...base, ...last, applied: false, id: base.id, project, log: [], diff: diff ?? null } });
  return frames;
}

/** Join frames that a person could not tell apart. No log line and no diff is lost. */
function join(frames, speed) {
  const joined = [];
  for (const frame of frames) {
    const before = joined.at(-1);
    if (before && joined.length > 1 && (frame.at_s - before.at_s) / speed < MIN_GAP_S) {
      const { log, diff } = before.snapshot;
      const carried = diff !== undefined && frame.snapshot.diff === undefined ? { diff } : {};
      joined[joined.length - 1] = {
        at_s: frame.at_s,
        snapshot: { ...frame.snapshot, ...carried, log: [...log, ...frame.snapshot.log] },
      };
    } else joined.push(frame);
  }
  return joined;
}

export function importRecording(text, { title, project = "project", isRecord }) {
  const all = isRecord ? framesFromRecord(text) : framesFromState(JSON.parse(text), project);
  // An approval belongs to the visitor of the replay, so end before the real one.
  const applied = all.findIndex((frame) => frame.snapshot.applied);
  const frames = applied > 0 ? all.slice(0, applied) : all;
  const first = frames[0].at_s;
  const length = frames.at(-1).at_s - first;
  const speed = Math.max(1, Math.round((length / TARGET_S) * 10) / 10);
  return {
    kind: "recording",
    title,
    note: isRecord
      ? "This is a recording of a real run on a real computer."
      : "This replay is made from the final state and the log of a real run. The state of each worker before the end was not recorded.",
    speed,
    frames: join(frames.map((frame) => ({ ...frame, at_s: frame.at_s - first })), speed),
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { title: { type: "string", default: "Recorded run" }, project: { type: "string" } },
  });
  const [file] = positionals;
  if (!file) throw new Error("usage: node scripts/import-recording.mjs FILE --title TITLE [--project NAME]");
  const recording = importRecording(readFileSync(file, "utf8"), { ...values, isRecord: file.endsWith(".jsonl") });
  writeFileSync(OUTPUT, `${JSON.stringify(recording, null, 1)}\n`);
  console.log(`${recording.frames.length} frames, ${recording.speed} times the real speed.`);
  console.log('Next: read convex/data/recording.json, because it becomes public. Then run "npm test".');
}
