import type { Doc } from "../../convex/_generated/dataModel";
import { isActive, taskLabel, type RunState } from "../lib/format";

export function Workers({ tasks, runState }: { tasks: Doc<"tasks">[]; runState: RunState }) {
  if (tasks.length === 0) {
    return (
      <p className="empty">
        {isActive(runState) ? "No parts yet. The planner reads the project first." : "This run ended before it had parts."}
      </p>
    );
  }
  const titles = new Map(tasks.map((task) => [task.key, task.title]));
  return (
    <ol className="workers">
      {tasks.map((task) => {
        const cutOff = !isActive(runState) && task.state !== "done" && task.state !== "failed";
        const waitsFor = task.state === "waiting" ? task.after.map((key) => titles.get(key) ?? key) : [];
        return (
          <li key={task._id} className={`worker worker-${cutOff ? "cut" : task.state}`}>
            <div className="worker-head">
              <h3>{task.title}</h3>
              <span className="state">{taskLabel(task.state, runState)}</span>
            </div>
            {task.files.length > 0 && <p className="files">{task.files.join("  ")}</p>}
            {task.summary && <p>{task.summary}</p>}
            {waitsFor.length > 0 && !cutOff && <p className="muted">After: {waitsFor.join(", ")}</p>}
          </li>
        );
      })}
    </ol>
  );
}
