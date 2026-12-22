import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { dateAndTime, isActive } from "../lib/format";
import { DiffView } from "./DiffView";
import { ErrorNote, Loading, useCommand } from "./ui";

export type Run = NonNullable<FunctionReturnType<typeof api.runs.get>>;
type Command = FunctionReturnType<typeof api.commands.forRun>[number];
type Diff = FunctionReturnType<typeof api.runs.diff>;
type Approval = FunctionReturnType<typeof api.runs.approvals>[number];

const isOpen = (command: Command | undefined) => command?.status === "pending" || command?.status === "claimed";

/** Where the last request is now. */
export function commandText(command: Command, computer: string): string {
  const what = { start: "Start", stop: "Stop", apply: "Apply" }[command.kind];
  if (command.status === "pending") return `${what}: sent. ${computer} has not picked it up yet.`;
  if (command.status === "claimed") return `${what}: ${computer} is on it.`;
  return `${what}: ${command.message ?? command.status}`;
}

export function StopButton({ run, commands }: { run: Run; commands: Command[] }) {
  const stop = useCommand(api.commands.stop);
  const last = commands[0];
  const offline = run.device?.online === false;
  if (!isActive(run.state)) return null;
  return (
    <div className="stop">
      <button
        type="button"
        className="danger"
        disabled={stop.busy || offline || (last?.kind === "stop" && isOpen(last))}
        onClick={() => void stop.run({ runId: run._id })}
      >
        Stop this run
      </button>
      <ErrorNote>{stop.error}</ErrorNote>
    </div>
  );
}

/** The diff, and under it the approval of exactly that diff. */
export function Review({
  run,
  diff,
  commands,
  approvals,
}: {
  run: Run;
  diff: Diff | undefined;
  commands: Command[];
  approvals: Approval[];
}) {
  const apply = useCommand(api.commands.apply);
  if (diff === undefined) return <Loading label="Loading the diff" />;
  if (diff?.withheld) {
    return <p className="empty">The computer has a diff but did not send it: {diff.withheld} Apply it on the computer.</p>;
  }
  if (!diff?.text) return <p className="empty">This run changed no file.</p>;

  const last = commands.find((command) => command.kind === "apply");
  const approval = approvals.find((row) => row.diffHash === diff.hash);
  const offline = run.device?.online === false;
  return (
    <>
      <DiffView text={diff.text} />
      <div className="approve">
        <p className="hash">
          <span>Diff</span> <code>{diff.hash.slice(0, 12)}</code>
        </p>
        {run.applied ? (
          <p role="status">
            Applied to the project.
            {approval && ` You approved it at ${dateAndTime(approval.at)}.`}
          </p>
        ) : (
          <>
            {run.checkOk === null && <p className="warn">No check ran on this change. Read it with care.</p>}
            {run.checkOk === false && <p className="warn">The check failed, so this change cannot be applied from here.</p>}
            <button
              type="button"
              className="button"
              disabled={apply.busy || offline || run.state !== "done" || run.checkOk === false || isOpen(last)}
              onClick={() => void apply.run({ runId: run._id, diffHash: diff.hash })}
            >
              Approve and apply
            </button>
            <p className="muted">
              {offline
                ? "The computer is offline, so it cannot apply the change now."
                : "The computer applies this diff only. If its files changed, it refuses."}
            </p>
          </>
        )}
        <ErrorNote>{apply.error}</ErrorNote>
      </div>
    </>
  );
}
