import { useConvexAuth } from "convex/react";
import { useEffect } from "react";
import { ConnectionNote, Link, Loading, Message } from "./components/ui";
import { repoUrl } from "./config";
import { navigate, usePath } from "./lib/router";
import { Cockpit } from "./screens/Cockpit";
import { Landing } from "./screens/Landing";
import { RunScreen } from "./screens/RunScreen";
import { useSession } from "./session";

export function App() {
  const path = usePath();
  // Tell a screen reader about the new page: move the focus to its heading.
  useEffect(() => {
    document.querySelector<HTMLElement>("h1[tabindex]")?.focus({ preventScroll: true });
  }, [path]);
  return (
    <>
      <Header />
      <ConnectionNote />
      <SignInMismatch />
      <Screen path={path} />
      <footer className="footer">
        <span>Apex Control</span>
        {repoUrl && <a href={repoUrl}>Source code</a>}
      </footer>
    </>
  );
}

function Header() {
  const { mode, name, signIn, signOut } = useSession();
  const { isAuthenticated, isLoading } = useConvexAuth();
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <img src="/icon.svg" alt="" width="28" height="28" />
        Apex Control
      </Link>
      {mode === "local" && <span className="tag">Local test sign-in</span>}
      {mode === "workos" && !isLoading && (
        <button type="button" className="quiet" onClick={isAuthenticated ? signOut : signIn}>
          {isAuthenticated ? `Sign out${name ? ` ${name}` : ""}` : "Sign in"}
        </button>
      )}
    </header>
  );
}

/** WorkOS knows the person but Convex refuses the token: a setup error, so name the cause. */
function SignInMismatch() {
  const { mode, name } = useSession();
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (mode !== "workos" || !name || isAuthenticated || isLoading) return null;
  return (
    <p className="connection-note" role="alert">
      You are signed in, but the server does not accept it. The owner of this site must set WORKOS_CLIENT_ID on the
      Convex deployment and deploy again.
    </p>
  );
}

/** WorkOS opens this address when a sign-in did not start here, for example from an email. */
function StartSignIn() {
  const { mode, signIn } = useSession();
  useEffect(() => {
    if (mode === "workos") signIn();
    else navigate("/", { replace: true });
  }, [mode, signIn]);
  return (
    <main className="page">
      <Loading label="Opening the sign-in page" />
    </main>
  );
}

function Screen({ path }: { path: string }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const runId = /^\/run\/([\w-]{1,64})$/.exec(path)?.[1];
  // A replay is public, so do not wait for the sign-in there.
  if (runId) return <RunScreen key={runId} runId={runId} />;
  if (isLoading || path === "/callback") {
    return (
      <main className="page">
        <Loading label="Signing in" />
      </main>
    );
  }
  if (path === "/login") return <StartSignIn />;
  if (path !== "/") {
    return (
      <Message title="There is no page here">
        <Link to="/" className="button">
          Go to the start
        </Link>
      </Message>
    );
  }
  return isAuthenticated ? <Cockpit /> : <Landing />;
}
