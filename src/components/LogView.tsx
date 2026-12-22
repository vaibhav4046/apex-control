import { useLayoutEffect, useRef } from "react";
import type { Doc } from "../../convex/_generated/dataModel";
import { logTime } from "../lib/format";

export function LogView({ lines }: { lines: Doc<"logLines">[] }) {
  const box = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  const last = lines.at(-1)?.seq;

  // Follow new lines, but not after the person scrolls up to read.
  useLayoutEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [last]);

  if (lines.length === 0) return <p className="empty">No log lines yet.</p>;
  return (
    <ol
      className="log"
      ref={box}
      tabIndex={0}
      aria-label="Log"
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 40;
      }}
    >
      {lines.map((line) => (
        <li key={line._id}>
          <time>{logTime(line.at)}</time>
          <span>{line.text}</span>
        </li>
      ))}
    </ol>
  );
}
