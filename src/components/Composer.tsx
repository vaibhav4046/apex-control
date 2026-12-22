import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MAX_GOAL } from "../../convex/limits";
import { ErrorNote, useCommand } from "./ui";

type Device = FunctionReturnType<typeof api.devices.list>[number];

export function Composer({ devices, onSent }: { devices: Device[]; onSent: (id: Id<"commands">) => void }) {
  const start = useCommand(api.commands.start);
  const [goal, setGoal] = useState("");
  const [chosen, setChosen] = useState("");
  const options = devices.flatMap((device) => device.projects.map((project) => ({ device, project })));
  const current = options.find(({ project }) => project._id === chosen) ?? options.find((o) => o.device.online) ?? options[0];
  if (!current) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const sent = await start.run({ projectId: current.project._id, goal });
    if (!sent) return;
    setGoal("");
    onSent(sent);
  };
  return (
    <form className="composer" onSubmit={(event) => void submit(event)}>
      <label htmlFor="goal">What should the team do?</label>
      <textarea
        id="goal"
        value={goal}
        onChange={(event) => setGoal(event.target.value)}
        maxLength={MAX_GOAL}
        rows={4}
        required
        placeholder="Add a --json flag to the report command, and test it"
      />
      <div className="composer-row">
        <label htmlFor="project">In</label>
        <select id="project" value={current.project._id} onChange={(event) => setChosen(event.target.value)}>
          {devices
            .filter((device) => device.projects.length > 0)
            .map((device) => (
              <optgroup key={device._id} label={device.online ? device.name : `${device.name} (offline)`}>
                {device.projects.map((project) => (
                  <option key={project._id} value={project._id}>
                    {project.name}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
        <button type="submit" className="button" disabled={start.busy || !current.device.online || !goal.trim()}>
          Start
        </button>
      </div>
      {!current.device.online && (
        <p className="muted" role="status">
          {current.device.name} is offline. Start the bridge on it to send a goal.
        </p>
      )}
      <ErrorNote>{start.error}</ErrorNote>
    </form>
  );
}
