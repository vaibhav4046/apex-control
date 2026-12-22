import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { siteUrl } from "../config";
import { errorText } from "../lib/errors";
import { dateAndTime, timeOfDay } from "../lib/format";
import { ErrorNote, useCommand } from "./ui";

type Device = FunctionReturnType<typeof api.devices.list>[number];

export function Devices({ devices }: { devices: Device[] }) {
  const [adding, setAdding] = useState(false);
  const none = devices.length === 0;
  return (
    <section className="panel" aria-labelledby="devices-title">
      <h2 id="devices-title">Your computers</h2>
      {devices.map((device) => (
        <DeviceRow key={device._id} device={device} />
      ))}
      {none || adding ? (
        <PairSteps />
      ) : (
        <button type="button" className="quiet" onClick={() => setAdding(true)}>
          Pair another computer
        </button>
      )}
    </section>
  );
}

function DeviceRow({ device }: { device: Device }) {
  const revoke = useCommand(api.devices.revoke);
  const [asking, setAsking] = useState(false);
  return (
    <div className="device">
      <p className="device-name">
        <span className={device.online ? "dot dot-on" : "dot"} />
        <strong>{device.name}</strong>
        <span className="muted">{device.online ? "Online" : `Offline since ${dateAndTime(device.lastSeen)}`}</span>
      </p>
      <p className="muted">
        {device.projects.length > 0
          ? `Offers ${device.projects.map((project) => project.name).join(", ")}`
          : "Offers no project. Run “offer” on the computer, then restart the bridge."}
      </p>
      {asking ? (
        <p className="confirm">
          <span>Its token stops working at once.</span>
          <button type="button" className="danger" disabled={revoke.busy} onClick={() => void revoke.run({ deviceId: device._id })}>
            Remove {device.name}
          </button>
          <button type="button" className="quiet" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </p>
      ) : (
        <button type="button" className="quiet" onClick={() => setAsking(true)}>
          Remove
        </button>
      )}
      <ErrorNote>{revoke.error}</ErrorNote>
    </div>
  );
}

function PairSteps() {
  const create = useAction(api.devices.createPairCode);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const show = async () => {
    setError(null);
    try {
      setPairing(await create());
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  if (!pairing) {
    return (
      <div className="pair">
        <p>
          A small program on your computer connects to this page. It opens no port, and it can start only the folders that
          you choose.
        </p>
        <button type="button" className="button" onClick={() => void show()}>
          Show a pairing code
        </button>
        <ErrorNote>{error}</ErrorNote>
      </div>
    );
  }
  return (
    <div className="pair">
      <p className="pair-code" aria-label={`Pairing code ${pairing.code.split("").join(" ")}`}>
        {pairing.code}
      </p>
      <p className="muted">Works once, until {timeOfDay(pairing.expiresAt)}.</p>
      <p>On the computer, in the “bridge” folder of the repository:</p>
      <pre tabIndex={0} aria-label="Commands to pair the computer">
        {`pip install -r requirements.txt
python apex_bridge.py pair ${pairing.code} --server ${siteUrl}
python apex_bridge.py offer my-project PATH_TO_FOLDER --share-diff
python apex_bridge.py run --team example_team:make_team`}
      </pre>
      <button type="button" className="quiet" onClick={() => void show()}>
        Make a new code
      </button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
