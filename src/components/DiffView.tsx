import { useMemo } from "react";
import { parseDiff } from "../lib/diff";

export function DiffView({ text }: { text: string }) {
  const files = useMemo(() => parseDiff(text), [text]);
  return (
    <div className="diff">
      {files.map((file, i) => (
        <details key={`${i}-${file.name}`} open>
          <summary>
            <span className="diff-name">{file.name}</span>
            {file.note && <span className="diff-note">{file.note}</span>}
            <span className="diff-count">
              <span className="added">+{file.added}</span> <span className="removed">−{file.removed}</span>
            </span>
          </summary>
          {/* Focusable, because a long line scrolls sideways. */}
          <pre tabIndex={0} aria-label={`Changes in ${file.name}`}>
            {file.lines.map((line, n) => (
              <code key={n} className={`line line-${line.kind}`}>
                {line.text || " "}
                {"\n"}
              </code>
            ))}
          </pre>
        </details>
      ))}
    </div>
  );
}
