import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App";
import { navigate } from "../src/lib/router";

/** Answers of the fake backend, by function name. A missing one is still loading. */
const answers: Record<string, unknown> = {};
const sent = vi.fn(async (_name: string, _args: unknown): Promise<unknown> => null);
const auth = { isAuthenticated: false, isLoading: false };
const connection = { isWebSocketConnected: true, hasEverConnected: true, connectionRetries: 0 };

vi.mock("convex/react", () => {
  const call = (ref: FunctionReference<"mutation">) => (args: unknown) => sent(getFunctionName(ref), args);
  return {
    useQuery: (ref: FunctionReference<"query">) => answers[getFunctionName(ref)],
    useMutation: call,
    useAction: call,
    useConvexAuth: () => auth,
    useConvexConnectionState: () => connection,
  };
});
const session = { mode: "off", name: null as string | null, signIn: vi.fn(), signOut: vi.fn() };
vi.mock("../src/session", () => ({ useSession: () => session }));

const HASH = "ab12cd34ef56".padEnd(64, "0");
const run = {
  _id: "run1", _creationTime: 0, source: "live", state: "done", goal: "Add a flag", check: "pytest", checkOk: true,
  phaseModel: "Workers", elapsedS: 65, tokS: null, report: "One flag.", applied: false, projectName: "ledger",
  logNext: 1, updatedAt: 0, device: { name: "Laptop", online: true, lastSeen: 0 },
};
const task = { _id: "t1", key: "a", order: 0, title: "Part A", files: ["a.py"], after: [], state: "done", summary: "Ready." };
const device = { _id: "d1", name: "Laptop", online: true, lastSeen: 0, projects: [{ _id: "p1", name: "ledger" }] };

function showRun(change: Partial<Record<keyof typeof run, unknown>> = {}) {
  answers["runs:get"] = { ...run, ...change };
  navigate("/run/run1");
  return render(<App />);
}
function showCockpit(devices: unknown[], runs: unknown[] = [], commands: unknown[] = []) {
  auth.isAuthenticated = true;
  Object.assign(answers, { "devices:list": devices, "runs:list": runs, "commands:recent": commands });
  return render(<App />);
}
const approve = () => screen.getByRole<HTMLButtonElement>("button", { name: "Approve and apply" });

beforeEach(() => {
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  for (const key of Object.keys(answers)) delete answers[key];
  Object.assign(answers, {
    "runs:tasks": [task],
    "runs:log": [{ _id: "l1", seq: 0, at: 3, text: "Started." }],
    "runs:diff": { text: "diff --git a/a.py b/a.py\n@@ -1 +1 @@\n-old\n+new\n", hash: HASH },
    "commands:forRun": [],
    "runs:approvals": [],
    "replay:info": { kind: "sample", title: "", note: "Not a real run.", speed: 1 },
  });
  Object.assign(auth, { isAuthenticated: false, isLoading: false });
  Object.assign(connection, { isWebSocketConnected: true });
  Object.assign(session, { mode: "off", name: null });
  sent.mockReset().mockResolvedValue(null);
  navigate("/");
});
afterEach(cleanup);

test("the landing page says when sign-in is off, and offers it when it is on", () => {
  render(<App />);
  expect(screen.getByText(/Sign-in is off on this copy/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Sign in/ })).toBeNull();
  cleanup();
  session.mode = "workos";
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Sign in to pair your computer" }));
  expect(session.signIn).toHaveBeenCalled();
});

test("the login address starts a sign-in, or goes home when sign-in is off", async () => {
  session.mode = "workos";
  session.signIn.mockClear();
  navigate("/login");
  render(<App />);
  expect(session.signIn).toHaveBeenCalledTimes(1);
  cleanup();
  session.mode = "off";
  render(<App />);
  await waitFor(() => expect(window.location.pathname).toBe("/"));
});

test("a sign-in that the server refuses is explained", () => {
  Object.assign(session, { mode: "workos", name: "Ada" });
  render(<App />);
  expect(screen.getByRole("alert").textContent).toContain("WORKOS_CLIENT_ID");
});

test("the start button opens the new replay", async () => {
  sent.mockResolvedValue("run9");
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Watch the sample run" }));
  await waitFor(() => expect(window.location.pathname).toBe("/run/run9"));
});

test("a run shows a loading state, then a clear message when it is missing", () => {
  navigate("/run/run1");
  render(<App />);
  expect(screen.getByText("Loading the run")).toBeTruthy();
  cleanup();
  answers["runs:get"] = null;
  auth.isLoading = true;
  render(<App />);
  expect(screen.getByText("Loading the run"), "a private run waits for the sign-in").toBeTruthy();
  cleanup();
  auth.isLoading = false;
  render(<App />);
  expect(screen.getByRole("heading", { name: "This run is not here" })).toBeTruthy();
});

test("the approval sends the hash of the diff on the screen", () => {
  showRun();
  expect(screen.getByText("ab12cd34ef56")).toBeTruthy();
  fireEvent.click(approve());
  expect(sent).toHaveBeenCalledWith("commands:apply", { runId: "run1", diffHash: HASH });
});

test("a refusal of the server is shown as its own text", async () => {
  sent.mockRejectedValue(new ConvexError({ code: "diff_changed", message: "The diff changed." }));
  showRun();
  fireEvent.click(approve());
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The diff changed."));
});

test("the approval is off when the check failed, the computer is offline or a request is open", () => {
  showRun({ checkOk: false });
  expect(approve().disabled).toBe(true);
  cleanup();
  showRun({ device: { name: "Laptop", online: false, lastSeen: 0 } });
  expect(approve().disabled).toBe(true);
  expect(screen.getByText(/Laptop is offline since/)).toBeTruthy();
  cleanup();
  answers["commands:forRun"] = [{ _id: "c1", kind: "apply", status: "claimed" }];
  showRun();
  expect(approve().disabled).toBe(true);
  expect(screen.getByText("Apply: Laptop is on it.")).toBeTruthy();
});

test("a diff that stayed on the computer has a reason and no approval", () => {
  answers["runs:diff"] = { text: "", hash: "", withheld: "The diff contains a local path." };
  showRun();
  expect(screen.getByText(/contains a local path/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve and apply" })).toBeNull();
});

test("an active run can be stopped and shows no diff yet", () => {
  answers["runs:tasks"] = [{ ...task, state: "running" }, { ...task, _id: "t2", key: "b", title: "Part B", after: ["a"], state: "waiting" }];
  showRun({ state: "working", report: "" });
  expect(screen.queryByRole("heading", { name: "Read the change" })).toBeNull();
  expect(screen.getByText("After: Part A")).toBeTruthy();
  expect(screen.getByRole("img", { name: "2 workers: 0 done, 1 at work, 1 waiting" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stop this run" }));
  expect(sent).toHaveBeenCalledWith("commands:stop", { runId: "run1" });
});

test("a worker that was cut off is not shown as working", () => {
  answers["runs:tasks"] = [{ ...task, state: "running" }];
  showRun({ state: "stopped" });
  expect(screen.getByText("Not finished")).toBeTruthy();
});

test("sample data is labelled, and an owner run is not", () => {
  showRun({ source: "sample", device: null });
  expect(screen.getByText("Sample data")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Delete this run" })).toBeNull();
  cleanup();
  showRun();
  expect(screen.queryByText("Sample data")).toBeNull();
  expect(screen.getByRole("button", { name: "Delete this run" })).toBeTruthy();
});

test("without a computer the cockpit shows how to pair one", async () => {
  sent.mockResolvedValue({ code: "ABCD-2345", expiresAt: Date.now() });
  showCockpit([]);
  expect(screen.getByRole("heading", { name: "Pair your first computer" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show a pairing code" }));
  await waitFor(() => expect(screen.getByText("ABCD-2345")).toBeTruthy());
});

test("a goal goes to the chosen project, and only when the computer is online", async () => {
  showCockpit([device]);
  expect(screen.getByText(/No runs yet/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("What should the team do?"), { target: { value: "Fix it" } });
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(sent).toHaveBeenCalledWith("commands:start", { projectId: "p1", goal: "Fix it" });
  cleanup();
  showCockpit([{ ...device, online: false }]);
  fireEvent.change(screen.getByLabelText("What should the team do?"), { target: { value: "Fix it" } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true);
  expect(screen.getByText(/Laptop is offline\. Start the bridge/)).toBeTruthy();
});

test("removing a computer needs a second press", () => {
  showCockpit([device]);
  const row = within(document.querySelector<HTMLElement>(".device")!);
  fireEvent.click(row.getByRole("button", { name: "Remove" }));
  expect(sent).not.toHaveBeenCalled();
  fireEvent.click(row.getByRole("button", { name: "Remove Laptop" }));
  expect(sent).toHaveBeenCalledWith("devices:revoke", { deviceId: "d1" });
});

test("a lost connection is shown", () => {
  connection.isWebSocketConnected = false;
  render(<App />);
  expect(screen.getByText(/No connection/)).toBeTruthy();
});
