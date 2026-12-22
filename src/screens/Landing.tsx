import { Skyline, type Tower } from "../components/Skyline";
import { WatchReplay } from "../components/WatchReplay";
import { useSession } from "../session";

const TOWERS: Tower[] = [
  { key: "report", state: "done" },
  { key: "flag", state: "running" },
  { key: "plan", state: "done" },
  { key: "tests", state: "checking" },
  { key: "docs", state: "running" },
  { key: "review", state: "waiting" },
];

export function Landing() {
  const { mode, signIn } = useSession();
  return (
    <main className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <Skyline towers={TOWERS} label="Six towers at night. Each one is a worker, and its windows light up while it works." />
        <div className="hero-text">
          <h1 id="hero-title" tabIndex={-1}>
            <span>Start work at home.</span> <span>Approve it from anywhere.</span>
          </h1>
          <p>
            Apex runs a team of AI agents on your own computer. This is its remote control: send a goal from your phone,
            watch each worker live, read the diff, then approve it or stop it.
          </p>
          <div className="hero-buttons">
            <WatchReplay />
            {mode === "workos" && (
              <button type="button" className="quiet" onClick={signIn}>
                Sign in to pair your computer
              </button>
            )}
          </div>
          <p className="muted">
            {mode === "off"
              ? "The run needs no account. Sign-in is off on this copy, because it has no WorkOS key."
              : "The run needs no account."}
          </p>
        </div>
      </section>

      <section className="split" aria-labelledby="split-title">
        <h2 id="split-title">Your code stays at home</h2>
        <div>
          <h3>Never leaves the computer</h3>
          <ul>
            <li>The models and the project files</li>
            <li>The folder path</li>
            <li>Permission to run a command: this page has no field for one</li>
          </ul>
        </div>
        <div>
          <h3>Travels through Convex</h3>
          <ul>
            <li>The goal, the state and a short log</li>
            <li>The names of the changed files</li>
            <li>The diff, only for a project where you allow it</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
