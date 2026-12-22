import { useConvexConnectionState, useMutation } from "convex/react";
import type { FunctionReference, OptionalRestArgs } from "convex/server";
import { useState, type MouseEvent, type ReactNode } from "react";
import { errorText } from "../lib/errors";
import { navigate } from "../lib/router";

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="message">
      <h1>{title}</h1>
      <div>{children}</div>
    </main>
  );
}

export function Link({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const onClick = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} className={className} onClick={onClick}>
      {children}
    </a>
  );
}

/** Run a mutation from a button: one call at a time, with the refusal as text. */
export function useCommand<M extends FunctionReference<"mutation">>(mutation: M) {
  const send = useMutation(mutation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (...args: OptionalRestArgs<M>): Promise<M["_returnType"] | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await send(...args);
    } catch (cause) {
      setError(errorText(cause));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? (
    <p className="error-note" role="alert">
      {children}
    </p>
  ) : null;
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status">
      <span className="visually-hidden">{label}</span>
      <i />
      <i />
      <i />
    </div>
  );
}

/** Shown when this page lost the server. The last state stays on the screen. */
export function ConnectionNote() {
  const { isWebSocketConnected, hasEverConnected, connectionRetries } = useConvexConnectionState();
  if (isWebSocketConnected || (!hasEverConnected && connectionRetries < 2)) return null;
  return (
    <p className="connection-note" role="status">
      No connection. This page shows the last known state and tries again by itself.
    </p>
  );
}
