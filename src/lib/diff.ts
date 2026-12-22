export type DiffLine = { kind: "add" | "remove" | "same" | "hunk"; text: string };
export type DiffFile = { name: string; note: string; lines: DiffLine[]; added: number; removed: number };

/** Split a unified git diff into files. A line that it does not know is shown, never hidden. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let inHunk = false;
  const open = (name: string) => {
    file = { name, note: "", lines: [], added: 0, removed: 0 };
    files.push(file);
    inHunk = false;
  };

  for (const text of diff.replace(/\n$/, "").split("\n")) {
    const header = /^diff --git a\/.* b\/(.*)$/.exec(text);
    if (header) {
      open(header[1]);
      continue;
    }
    if (!file) open("Changes");
    const current = file!;
    if (!inHunk) {
      const target = /^\+\+\+ (?:b\/)?(.*)$/.exec(text);
      if (target && target[1] !== "/dev/null" && current.name === "Changes") current.name = target[1];
      if (text.startsWith("new file")) current.note = "new";
      if (text.startsWith("deleted file")) current.note = "deleted";
      if (text.startsWith("rename from")) current.note = `renamed from ${text.slice(12)}`;
      if (/^(index |--- |\+\+\+ |new file|deleted file|rename |similarity )/.test(text)) continue;
    }
    if (text.startsWith("@@")) {
      inHunk = true;
      current.lines.push({ kind: "hunk", text });
    } else if (text.startsWith("+")) {
      current.added++;
      current.lines.push({ kind: "add", text });
    } else if (text.startsWith("-")) {
      current.removed++;
      current.lines.push({ kind: "remove", text });
    } else {
      current.lines.push({ kind: "same", text });
    }
  }
  return files;
}
