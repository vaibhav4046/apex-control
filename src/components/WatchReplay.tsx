import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { navigate } from "../lib/router";
import { ErrorNote, useCommand } from "./ui";

export function WatchReplay({ quiet = false }: { quiet?: boolean }) {
  const info = useQuery(api.replay.info);
  const start = useCommand(api.replay.start);
  const open = async () => {
    const runId = await start.run();
    if (runId) navigate(`/run/${runId}`);
  };
  return (
    <>
      <button type="button" className={quiet ? "quiet" : "button"} disabled={start.busy} onClick={() => void open()}>
        {info?.kind === "recording" ? "Watch a recorded run" : "Watch the sample run"}
      </button>
      <ErrorNote>{start.error}</ErrorNote>
    </>
  );
}
