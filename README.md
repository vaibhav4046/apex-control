# Apex Control

A live remote control for AI agents that work on your own computer.

From a phone you start a goal, watch each worker, read the diff, and approve it or stop it. The models,
the code and the files stay on the computer. Convex carries only the state, a short log, and the diff
if you allow it.

![A run on a wide screen: four towers show four workers](docs/screenshots/run-desktop.png)

| Landing page | Live run | Goal and computers |
|---|---|---|
| ![Landing page on a phone](docs/screenshots/landing-phone.png) | ![Live run on a phone](docs/screenshots/run-phone.png) | ![Cockpit on a phone](docs/screenshots/cockpit-phone.png) |

Built for [Build Break](https://buildbreak.sh) with Convex, WorkOS and Sentry. The build log is in
[hackathon.md](hackathon.md).

## Try it without an account

Open the site and press **Watch the sample run**. The run takes one minute. At the end you can read the
diff and approve it. Copy the link to a second screen: both screens show the same run at the same time,
and an approval on one shows on the other.

The page labels this run as sample data. It was written to show the screens. It goes through the same
tables and functions as a real run, but no computer is behind it and no file changes.

## Why this exists

A local agent works for minutes or hours, and it needs a person at the end. That person had to sit at
the same desk. Cloud agents solve this by moving your code to the cloud. Apex Control moves only the
decision.

It is made for Apex, a local agent harness: a model on a laptop plans a job, workers do the parts in
private copies of a project, a test command checks the result, and a person applies it. Apex is a
separate and older project, and its code is not here. Any program can connect with
[one small Python class](docs/PROTOCOL.md#a-team-for-the-bridge).

## Why Convex

| Need | Without Convex | Here |
|---|---|---|
| Each open screen shows each worker at once | A socket server, channels, and a reload after a lost connection | `useQuery` in [RunScreen.tsx](src/screens/RunScreen.tsx) |
| A command runs once, also with two bridges | A queue with locks | One mutation, because it is a transaction: `claim` in [bridge.ts](convex/bridge.ts) |
| An old "apply" must never run | A worker that looks for old jobs | `scheduler.runAt` in [commands.ts](convex/commands.ts) |
| A silent computer goes offline on each screen | A timer on each page | One scheduled function in [devices.ts](convex/devices.ts) |
| A progress update must not send a large diff again | A cache | The diff has its own table and query |
| A script on a laptop reports in | An API server | HTTP actions in [http.ts](convex/http.ts) |

The website is on Convex too, with the static hosting component. One command deploys everything.

**WorkOS** AuthKit signs the owner in. Convex checks the token, and each function checks the owner.
**Sentry** receives errors from the browser and from the Convex functions.

## How it works

```
 phone or laptop            Convex                       your computer
 ┌──────────────┐  live   ┌───────────────────┐  HTTPS  ┌──────────────────────┐
 │ goal, stop,  │ queries │ runs, tasks, log, │  the    │ apex_bridge.py       │
 │ approve hash │◄───────►│ commands,         │◄────────│  offered folders     │
 │              │         │ approvals         │ computer│  check command       │
 └──────────────┘         └───────────────────┘  calls  │  team of agents      │
                                                        └──────────────────────┘
```

1. The owner signs in and gets a pairing code. The bridge changes the code for a device token.
2. The owner offers a folder on the computer. The page sees its name only.
3. The page writes a `start` command. The bridge claims it and starts the team.
4. The bridge sends snapshots. Each open page changes at once.
5. The page shows the diff. The approval names the SHA-256 of that text.
6. The bridge compares the hash with its own diff, then applies the change.

## Security

- The page has no field for a path, a shell command or a check command. The bridge ignores extra fields.
- An approval is for one diff. If the diff changes after you open it, the server and the bridge refuse.
- The database holds a hash of each device token and each pairing code. A code works once, for 10 minutes.
- Remove a computer on the page, and its token stops at once.
- The bridge removes local paths and key-like text. It does not send a diff that has one.
- Another account gets the same answer for your run as for a run that does not exist.
- Sizes and rates have limits: [limits.ts](convex/limits.ts), [lib.ts](convex/lib.ts).
- Sentry gets no goal, log line, diff, cookie or address.

The page can still ask your agents to do anything inside an offered folder. A person with your account
can do that too, so protect the account and offer only folders that you would give to an agent.

## Run it on your computer

You need Node.js 22.12 or later, and Python 3.10 or later for the bridge. No account is necessary.

```
npm install
npx convex dev      # first terminal: a local backend
npm run dev         # second terminal: http://localhost:5173
```

The sample run works now. For sign-in, follow [docs/LAUNCH.md](docs/LAUNCH.md).

Connect a computer after you sign in and get a code:

```
cd bridge
pip install -r requirements.txt
python apex_bridge.py pair CODE --server https://NAME.convex.site
python apex_bridge.py offer my-project FOLDER --check "python -m pytest -q" --share-diff
python apex_bridge.py run --team example_team:make_team
```

The example team uses no model. It adds your goal as one line to `NOTES.md`, in a private copy first.

## Tests

```
npm run typecheck && npm run lint && npm test
npm run test:bridge                      # needs uv
npm run e2e                              # needs Chrome and uv
```

- `npm test` runs the Convex functions in `convex-test`, and the screens in jsdom.
- `npm run test:bridge` runs the bridge against a fake server.
- `npm run e2e` runs the production build on a local Convex backend in a real browser. It pairs a real
  bridge, starts a goal, approves the diff and reads the changed file. It also runs the axe rules for
  WCAG 2.2 A and AA. A local test key takes the place of WorkOS here, and only a backend on
  127.0.0.1 accepts that key.

## Honest limits

- The bridge was tested with the example team. A connection to Apex itself is not in this repository.
- The public run is sample data until the owner imports a recording with
  `scripts/import-recording.mjs`.
- Convex stores the goal, the log and a shared diff as normal data. They are not end-to-end encrypted.
  A run is deleted after 14 days, or when you delete it.
- The bridge finds common key formats only. Do not share diffs of a project that has secrets in its code.
- A bridge polls every 2 seconds during a run and every 5 seconds without one. Each poll uses function
  calls of your Convex plan.
- One computer does one goal at a time.
- WorkOS has no custom sign-in domain here, so the browser keeps the refresh token in local storage.
- Convex static hosting sends no custom headers. The content policy is in the page, and the page refuses
  to run inside a frame by script.

## Layout

| Folder | Content |
|---|---|
| `convex/` | Schema, functions, HTTP endpoints, and their tests |
| `src/` | The React app |
| `bridge/` | The program for the owner's computer, an example team, and tests |
| `e2e/`, `tests/` | Browser tests and component tests |
| `docs/` | [Protocol](docs/PROTOCOL.md), [launch steps](docs/LAUNCH.md), screenshots |

An AI coding agent wrote most of this code under the direction of the author.

MIT License. The fonts are Archivo and IBM Plex Mono, under the SIL Open Font License.
