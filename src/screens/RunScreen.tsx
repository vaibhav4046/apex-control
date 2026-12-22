import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { LogView } from "../components/LogView";
import { commandText, Review, StopButton, type Run } from "../components/RunActions";
import { Skyline } from "../components/Skyline";
import { ErrorNote, Link, Loading, Message, useCommand } from "../components/ui";
import { Workers } from "../components/Workers";
import { errorText } from "../lib/errors";
import { dateAndTime, duration, isActive, runLabel } from "../lib/format";
import { navigate } from "../lib/router";

export function RunScreen({ runId }: { runId: string }) {
  const { isLoading } = useConvexAuth();
  const run = useQuery(api.runs.get, { runId });
  const tasks = useQuery(api.runs.tasks, { runId });
  const log = useQuery(api.runs.log, { runId });
  const diff = useQuery(api.runs.diff, { runId });
  const commands = useQuery(api.commands.forRun, { runId }) ?? [];
  const approvals = useQuery(api.runs.approvals, { runId }) ?? [];

  // Before the sign-in is ready the server answers "not found" for a private run.
  if (run === undefined || tasks === undefined || (run === null && isLoading)) {
    return (
      <main className="page">
        <Loading label="Loading the run" />
      </main>
    );
  }
  if (run === null) {
    return (
      <Message title="This run is not here">
        <p>It was deleted, it is a replay that ended more than 30 minutes ago, or it belongs to another account.</p>
        <Link to="/" className="button">
          Go to the start
        </Link>
      </Message>
    );
  }

  const computer = run.device?.name ?? "The replay";
  const count = (state: string) => tasks.filter((task) => task.state === state).length;
  const summary = `${tasks.length} workers: ${count("done")} done, ${count("running") + count("checking")} at work, ${count("waiting")} waiting`;
  const finished = run.state === "done";
  return (
    <main className="page run">
      {run.source !== "live" && <ReplayNote kind={run.source} />}
      {run.device?.online === false && (
        <p className="offline-note" role="status">
          {run.device.name} is offline since {dateAndTime(run.device.lastSeen)}. This is the last state that it sent.
        </p>
      )}

      <header className={`run-head run-${run.state}`}>
        <Skyline
          towers={tasks.length > 0 ? tasks.map(({ key, state }) => ({ key, state })) : [{ key: "planner", state: isActive(run.state) ? "running" : "waiting" }]}
          label={summary}
        />
        <p className="run-place">
          {run.projectName}
          {run.device && ` on ${run.device.name}`}
        </p>
        <h1 tabIndex={-1}>{run.goal || "No goal"}</h1>
      </header>

      <Facts run={run} />
      {commands[0] && (
        <p className="command-note" role="status">
          {commandText(commands[0], computer)}
        </p>
      )}
      <StopButton run={run} commands={commands} />

      <div className="run-body">
        <div>
          {(finished || run.report) && (
            <section aria-labelledby="report-title">
              <h2 id="report-title">Report</h2>
              <p className="report">{run.report || "The team wrote no report."}</p>
            </section>
          )}
          {finished && (
            <section aria-labelledby="diff-title" className="review">
              <h2 id="diff-title">Read the change</h2>
              <Review run={run} diff={diff} commands={commands} approvals={approvals} />
            </section>
          )}
          <section aria-labelledby="workers-title">
            <h2 id="workers-title">Workers</h2>
            <Workers tasks={tasks} runState={run.state} />
          </section>
        </div>
        <section aria-labelledby="log-title" className="log-section">
          <h2 id="log-title">Log</h2>
          {log === undefined ? <Loading label="Loading the log" /> : <LogView lines={log} />}
        </section>
      </div>
      {run.source === "live" && !isActive(run.state) && <DeleteRun runId={run._id} />}
    </main>
  );
}

function Facts({ run }: { run: Run }) {
  const check = run.checkOk === null ? "Not run yet" : run.checkOk ? "Passed" : "Failed";
  return (
    <dl className="facts">
      <div className={`fact-state state-${run.state}`}>
        <dt>State</dt>
        <dd>
          <span role="status">{run.applied ? "Applied" : runLabel[run.state]}</span>
        </dd>
      </div>
      <div>
        <dt>Time</dt>
        <dd>{duration(run.elapsedS)}</dd>
      </div>
      <div>
        <dt>Now</dt>
        <dd>{(isActive(run.state) && run.phaseModel) || "–"}</dd>
      </div>
      <div>
        <dt>Speed</dt>
        <dd>{run.tokS === null ? "Not measured" : `${run.tokS.toFixed(1)} tok/s`}</dd>
      </div>
      <div className={run.checkOk === false ? "fact-bad" : ""}>
        <dt>Check</dt>
        <dd title={run.check}>{run.check ? check : "None set"}</dd>
      </div>
    </dl>
  );
}

function ReplayNote({ kind }: { kind: "sample" | "recording" }) {
  const info = useQuery(api.replay.info);
  const start = useMutation(api.replay.start);
  const [note, setNote] = useState<string | null>(null);
  const again = async () => {
    try {
      navigate(`/run/${await start()}`);
    } catch (cause) {
      setNote(errorText(cause));
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNote("Link copied. Open it on a phone: both screens show the same run.");
    } catch {
      setNote("Copy the address of this page and open it on a phone.");
    }
  };
  return (
    <aside className="replay-note" aria-label="About this replay">
      <p>
        <strong>{kind === "sample" ? "Sample data" : "Recorded run"}</strong>{" "}
        {info?.note}
        {info && info.speed !== 1 && ` It plays at ${info.speed} times the real speed.`}
      </p>
      <p className="replay-buttons">
        <button type="button" className="quiet" onClick={() => void copy()}>
          Copy link for a second screen
        </button>
        <button type="button" className="quiet" onClick={() => void again()}>
          Play from the start
        </button>
      </p>
      {note && <p role="status">{note}</p>}
    </aside>
  );
}

function DeleteRun({ runId }: { runId: string }) {
  const remove = useCommand(api.runs.remove);
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) button.current?.focus();
  }, [asking]);
  return (
    <div className="delete-run">
      {asking ? (
        <p className="confirm">
          <span>The log, the diff and the approval go too. Files on the computer stay.</span>
          <button
            ref={button}
            type="button"
            className="danger"
            disabled={remove.busy}
            onClick={() => void remove.run({ runId }).then((result) => result !== undefined && navigate("/", { replace: true }))}
          >
            Delete this run
          </button>
          <button type="button" className="quiet" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </p>
      ) : (
        <button type="button" className="quiet" onClick={() => setAsking(true)}>
          Delete this run
        </button>
      )}
      <ErrorNote>{remove.error}</ErrorNote>
    </div>
  );
}
