import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import * as Sentry from "@sentry/react";
import { ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Message } from "./components/ui";
import { convexUrl, sentryDsn } from "./config";
import { SessionProvider } from "./session";
import "./styles.css";

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    // Errors only. A page can show a goal, a log and a diff, so nothing from it is collected.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeBreadcrumb: (crumb) => (crumb.category?.startsWith("ui.") || crumb.category === "console" ? null : crumb),
  });
}

const client = convexUrl ? new ConvexReactClient(convexUrl) : null;

function Root() {
  // Another site must not put this page in a frame and trick a person into an approval.
  // The host cannot send the header for this, so the page checks it.
  if (window.top !== window.self) {
    return (
      <Message title="Open Apex Control in its own tab">
        <a className="button" href={window.location.href} target="_blank" rel="noreferrer">
          Open
        </a>
      </Message>
    );
  }
  if (!client) {
    return <Message title="No backend">Set VITE_CONVEX_URL and build again. The README shows how.</Message>;
  }
  return (
    <SessionProvider client={client}>
      <App />
    </SessionProvider>
  );
}

createRoot(document.getElementById("root")!, {
  onUncaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
}).render(
  <StrictMode>
    <Sentry.ErrorBoundary
      fallback={
        <Message title="This page stopped">
          <button type="button" className="button" onClick={() => window.location.reload()}>
            Load it again
          </button>
        </Message>
      }
    >
      <Root />
    </Sentry.ErrorBoundary>
  </StrictMode>,
);
