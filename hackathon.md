# Hackathon log

- **Project:** Apex Control
- **Event:** Build Break
- **What it does:** A live remote control for AI agents that work on your own computer: start a goal, watch each worker, read the diff, then approve or stop it.
- **Live app:** https://dutiful-warbler-184.convex.site
- **Repo:** https://github.com/vaibhav4046/apex-control
- **Frontend:** Convex static hosting
- **Convex deployment:** dutiful-warbler-184 (production)
- **Components:** @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, workos, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, HTTP actions, scheduled functions, realtime queries
- **Auth:** WorkOS
- **AI models:** none
- **Started:** 2026-12-22T20:30:04Z
- **Last updated:** 2026-12-22T21:18:17Z

## Partner evidence

- **Convex:** all state, the bridge endpoints, scheduled expiry and offline detection, live queries, website hosting (`convex/schema.ts`, `convex/bridge.ts`, `convex/http.ts`, `convex/commands.ts`, `convex/devices.ts`, `src/screens/RunScreen.tsx`)
- **WorkOS:** AuthKit sign-in for owners; off until a client id is set, and the page says so (`src/session.tsx`, `convex/auth.config.ts`)
- **Sentry:** error capture in the browser and a sender for function errors; off until a DSN is set (`src/main.tsx`, `src/lib/errors.ts`, `convex/sentry.ts`)

## Log

### 2026-12-22 - 5864d8d
Started the app. It is new for Build Break. Apex, the local agent harness that it is made for, is an
older and separate project, and none of its code is here. Built the backend: pairing with a one-use
code, computers with a hashed token, offered projects, runs, tasks, log lines, commands that are
claimed once and expire, and approvals that name the hash of a diff. A public replay writes sample
data through the same functions. Convex features: schema, indexes, queries, mutations, actions, HTTP
actions, scheduled functions (`convex/bridge.ts`, `convex/commands.ts`, `convex/replay.ts`).

### 2026-12-22 - 43ab801
Added the bridge for the owner's computer in Python, with one dependency. It starts offered projects
only, checks the diff hash again, and removes local paths and keys before it sends anything. An
example team without a model makes a real change to test it (`bridge/apex_bridge.py`,
`bridge/example_team.py`).

### 2026-12-22 - ea5cb91
Added the web cockpit: landing page, cockpit, live run view with a skyline that shows each worker as a
tower, diff view and approval. Browser tests run the production build from Convex static hosting on a
local backend. They found that an "in" test on environment variables is always false in
`convex/auth.config.ts`, which would have kept WorkOS sign-in off. Fixed it
(`src/screens/RunScreen.tsx`, `src/components/Skyline.tsx`, `e2e/control.spec.ts`).

### 2026-12-22 - ef5bd90
Added an import for a real recorded run, component tests, automatic accessibility checks and the
protocol document. Lowered the poll rate without a run and put a daily cap on the public replay. Added
the `/login` route that WorkOS asks for (`scripts/import-recording.mjs`, `tests/screens.test.tsx`,
`docs/PROTOCOL.md`).

### 2026-12-22 - first deploy
Deployed the functions and the page to a Convex production deployment and made the repository public. Opened the
public page in a browser and started the sample run without an account: the workers and the log changed live, and
the console showed no errors. WorkOS sign-in and Sentry reports are still off, because their keys are not set.
