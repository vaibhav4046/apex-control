import { expect, test } from "vitest";
import recording from "./data/recording.json";
import { MAX_LOG_BATCH } from "./limits";
import { parseSnapshot } from "./snapshot";

// The recording is public. These checks also run after scripts/import-recording.mjs.
test("every frame is valid and in order, and the last one can be approved", () => {
  let before = -1;
  for (const frame of recording.frames) {
    expect(frame.at_s).toBeGreaterThan(before);
    expect(frame.snapshot.log.length).toBeLessThanOrEqual(MAX_LOG_BATCH);
    parseSnapshot({ ...frame.snapshot, log_start: 0 });
    before = frame.at_s;
  }
  const last = parseSnapshot(recording.frames.at(-1)!.snapshot);
  expect(last.run).toMatchObject({ state: "done", applied: false });
  expect(last.diff?.text).toBeTruthy();
});

test("no home folder and no key is in the recording", () => {
  const text = JSON.stringify(recording);
  expect(text).not.toMatch(/[\\/]+(?:Users|home)[\\/]+\w|\b[A-Za-z]:\\\\/);
  expect(text).not.toMatch(/PRIVATE KEY|\bsk[-_]\w+[-_]\w{8}|\bgh[pousr]_\w{20}|AKIA[0-9A-Z]{16}|\bapx_[0-9a-f]{32}/);
});

test("sample data says that it is sample data", () => {
  if (recording.kind === "sample") expect(recording.note).toContain("not a recording of a real run");
  else expect(recording.note).toContain("real run");
});
