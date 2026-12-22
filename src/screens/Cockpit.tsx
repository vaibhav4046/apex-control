import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Composer } from "../components/Composer";
import { Devices } from "../components/Devices";
import { commandText } from "../components/RunActions";
import { Link, Loading } from "../components/ui";
import { WatchReplay } from "../components/WatchReplay";
import { dateAndTime, isActive, runLabel } from "../lib/format";
import { navigate } from "../lib/router";

export function Cockpit() {
  const devices = useQuery(api.devices.list);
  const runs = useQuery(api.runs.list);
  const commands = useQuery(api.commands.recent);
  const [sent, setSent] = useState<Id<"commands"> | null>(null);
  // The computer answered the goal that this page sent, so go to the live view.
  const answered = commands?.find((command) => command._id === sent)?.runId;
  useEffect(() => {
    if (answered) navigate(`/run/${answered}`);
  }, [answered]);

  if (devices === undefined || runs === undefined || commands === undefined) {
    return (
      <main className="page">
        <Loading label="Loading your computers and runs" />
      </main>
    );
  }
  const lastStart = commands.find((command) => command.kind === "start");
  const started = lastStart?.runId;
  // A finished start needs no line of its own: the run is in the list.
  const startNote = lastStart && lastStart.status !== "done" ? commandText(lastStart, "The computer") : null;
  const active = runs.find((run) => isActive(run.state));
  return (
    <main className="page cockpit">
      <h1 tabIndex={-1} className={devices.length > 0 ? "visually-hidden" : ""}>
        {devices.length > 0 ? "Cockpit" : "Pair your first computer"}
      </h1>
      <div className="cockpit-main">
        {active && (
          <Link to={`/run/${active._id}`} className="active-run">
            <span className="state">{runLabel[active.state]}</span>
            <strong>{active.goal}</strong>
            <span className="muted">Open the live view</span>
          </Link>
        )}
        <Composer devices={devices} onSent={setSent} />
        {startNote && (
          <p className="command-note" role="status">
            {startNote}
          </p>
        )}
        {devices.length > 0 && (
          <section aria-labelledby="runs-title">
            <h2 id="runs-title">Runs</h2>
            {runs.length === 0 ? (
              <div className="empty">
                <p>No runs yet. Send a goal, or look at the sample run first.</p>
                <WatchReplay quiet />
              </div>
            ) : (
              <ol className="runs">
                {runs.map((run) => (
                  <li key={run._id} className={run._id === started ? "run-new" : ""}>
                    <Link to={`/run/${run._id}`}>
                      <strong>{run.goal}</strong>
                      <span className={`state state-${run.state}`}>{run.applied ? "Applied" : runLabel[run.state]}</span>
                      <span className="muted">
                        {run.projectName}, {dateAndTime(run._creationTime)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
      <Devices devices={devices} />
    </main>
  );
}
