import { expect, test } from "vitest";
import { parseDiff } from "../src/lib/diff";
import { duration, logTime, taskLabel } from "../src/lib/format";
// @ts-expect-error a plain JavaScript file without types
import { importRecording } from "../scripts/import-recording.mjs";

test("a diff is split into files and every changed line is kept", () => {
  const files = parseDiff(
    [
      "diff --git a/a.py b/a.py", "index 1..2 100644", "--- a/a.py", "+++ b/a.py", "@@ -1,2 +1,2 @@", " same",
      "--- not a header", "+++ not a header", "\\ No newline at end of file",
      "diff --git a/b.py b/b.py", "new file mode 100644", "--- /dev/null", "+++ b/b.py", "@@ -0,0 +1 @@", "+x", "",
    ].join("\n"),
  );
  expect(files.map(({ name, note, added, removed }) => [name, note, added, removed])).toEqual([
    ["a.py", "", 1, 1],
    ["b.py", "new", 1, 0],
  ]);
  expect(files[0].lines.map((line) => line.kind)).toEqual(["hunk", "same", "remove", "add", "same"]);
});

test("text that is not a git diff is shown as it is", () => {
  expect(parseDiff("Binary files differ")[0].lines).toEqual([{ kind: "same", text: "Binary files differ" }]);
});

test("times and labels", () => {
  expect([duration(5), duration(65), duration(3725)]).toEqual(["00:05", "01:05", "1:02:05"]);
  expect([logTime(65), logTime("2026-12-22 10:11:12")]).toEqual(["01:05", "10:11:12"]);
  expect([taskLabel("running", "working"), taskLabel("running", "failed"), taskLabel("done", "stopped")]).toEqual([
    "Working", "Not finished", "Done",
  ]);
});

const lines = (snapshots: object[]) => snapshots.map((s) => JSON.stringify(s)).join("\n");
type Frame = { at_s: number; snapshot: { log: { text: string }[]; diff?: string; applied: boolean } };

test("a record keeps every log line, the diff and the order, and ends before the approval", () => {
  const frame = (at_s: number, text: string, extra = {}) => ({
    at_s, snapshot: { log: [{ at: at_s, text }], log_start: 0, applied: false, ...extra },
  });
  const recording = importRecording(
    lines([frame(10, "a"), frame(100, "b", { diff: "D" }), frame(100.1, "c"), frame(310, "d"), frame(320, "e", { applied: true })]),
    { title: "T", isRecord: true },
  );
  const frames: Frame[] = recording.frames;
  expect(recording).toMatchObject({ kind: "recording", speed: 4 });
  expect(frames.flatMap((f) => f.snapshot.log.map((line) => line.text))).toEqual(["a", "b", "c", "d"]);
  expect(frames.some((f) => f.snapshot.diff === "D")).toBe(true);
  expect(frames[0].at_s).toBe(0);
  expect(frames.at(-1)?.snapshot.applied).toBe(false);
});

test("a single state replays its log and says what was not recorded", () => {
  const state = {
    id: 1, state: "done", goal: "g", elapsed_s: 30, tasks: [], applied: true, diff: "D",
    log: [{ at: "23:59:50", text: "a" }, { at: "00:00:05", text: "b" }],
  };
  const recording = importRecording(JSON.stringify(state), { title: "T", project: "p", isRecord: false });
  expect(recording.frames.map((f: Frame) => f.at_s)).toEqual([0, 15, 30]);
  expect(recording.note).toContain("was not recorded");
  expect(() =>
    importRecording(JSON.stringify({ ...state, log: [{ at: "soon", text: "a" }] }), { isRecord: false }),
  ).toThrow("cannot read the log time");
});
