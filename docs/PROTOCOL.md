# Bridge protocol, version 1

The bridge is a program on the owner's computer. It talks to Convex HTTP actions over HTTPS.
The computer always calls the server. The server never calls the computer, so no port is open.

Base address: `https://NAME.convex.site/api/bridge/v1`

- Every request is `POST` with a JSON body.
- Every request except `/pair` has the header `Authorization: Bearer apx_…`.
- A body can have 900,000 characters.
- A good answer has `"ok": true`. A refusal has `"ok": false` and an `error` text.

| Status | Meaning | What the bridge does |
|---|---|---|
| 400 | The body is wrong. `error` names the field. | Report it. A repeat gives the same answer. |
| 401 | The token is unknown or revoked. | End. The person must pair again. |
| 403 | The pairing code is not valid, or the project is not offered. | Report it. |
| 404, 409 | The command is unknown or closed. | Drop the result. |
| 413 | The body is too large. | Report it. |
| 429 | Too many requests. `Retry-After` has the seconds. | Wait longer. |
| 500 | A fault in the server. | Wait longer and try again. |

## Safety rules

1. The page can start only a project that the owner offered on the computer.
2. A command has no field for a path, a shell command or a check command. The bridge reads these
   from its local file and ignores any extra field.
3. `apply` names the SHA-256 of the diff that the person read. The server compares it with the
   stored diff. The bridge compares it again with the diff on the computer.
4. The server hands over a command once. A command is never repeated, also not after an error.
5. The bridge removes the project folder, the home folder, other absolute paths and key-like text
   before it sends a snapshot. The server refuses an absolute path in `files` and in a project name.
6. The bridge never edits a diff. If a diff has a local path or a key, or is too large, it stays on
   the computer and the page shows the reason.

## `POST /pair`

The signed-in owner gets a code on the page. It has 8 characters, works once and expires after
10 minutes. The server stores only the SHA-256 of the code.

```json
{ "code": "ABCD-2345", "device_name": "Laptop" }
```

```json
{ "ok": true, "token": "apx_…" }
```

The token has 256 random bits. This answer is the only time that it leaves the server, which stores
only its SHA-256.

## `POST /hello`

The bridge sends this once when it starts.

```json
{ "projects": ["ledger"], "run_id": null }
```

`projects` replaces the list of offered projects. It has names only. `run_id` is the run that the
bridge still holds. The server marks any other active run of this computer as failed, because no
process works on it any more.

## `POST /commands/claim`

The bridge sends `{}` every 2 seconds during a run and every 5 seconds at other times. Each
authenticated request also counts as a sign of life. After 45 seconds without one, the computer is
shown as offline.

```json
{
  "ok": true,
  "commands": [
    { "id": "…", "kind": "start", "project": "ledger", "goal": "Add a --json flag" },
    { "id": "…", "kind": "stop", "run_id": "run-1" },
    { "id": "…", "kind": "apply", "run_id": "run-1", "diff_hash": "64 hex characters" }
  ]
}
```

A command that nobody claims expires: `start` and `apply` after 2 minutes, `stop` after 1 minute.

## `POST /commands/result`

```json
{ "id": "…", "ok": true, "message": "Started.", "run_id": "run-1" }
```

Send the snapshot of a new run before the result of its `start`, so the page can open it. A command
without a result after 5 minutes is shown as failed, with the advice to look at the computer.

## `POST /run`

One snapshot of one run. Send it when something changed.

```json
{
  "id": "run-1",
  "project": "ledger",
  "state": "working",
  "goal": "Add a --json flag",
  "check": "python -m pytest -q",
  "check_ok": null,
  "phase_model": "Workers",
  "elapsed_s": 12.5,
  "tok_s": null,
  "tasks": [
    { "id": "json", "title": "Write totals as JSON", "files": ["ledger/report.py"],
      "after": [], "state": "running", "summary": "" }
  ],
  "log_start": 4,
  "log": [{ "at": 12, "text": "json: started in its own copy." }],
  "report": "",
  "applied": false,
  "diff": "diff --git …"
}
```

- `state`: `idle`, `planning`, `working`, `reviewing`, `done`, `failed` or `stopped`.
- `tasks[].state`: `waiting`, `running`, `checking`, `done` or `failed`.
- `tok_s`: `null` means "not measured". The page shows it like that.
- `log` has new lines only. `log_start` is the number of the first one. The answer has `log_next`,
  the number that the server wants next. A repeated line is stored once.
- `diff`: leave it out when it did not change. `null` means "no diff".
- `diff_withheld`: a reason, in the place of `diff`, when the diff stays on the computer.

Limits: 40 tasks, 40 files in a task, 100 log lines in a request, 500 stored log lines, 2,000
characters for a goal, 8,000 for a report, 400,000 bytes for a diff. Long text is cut. A diff is
never cut: the server refuses it.

## A team for the bridge

The bridge gets a function that makes a team:

```python
def make_team(folder: Path, goal: str, check: str) -> Team: ...

class Team:
    def start(self) -> None: ...     # return at once and work in the background
    def stop(self) -> None: ...
    def apply(self) -> None: ...     # raise an error if the project changed after the run
    def snapshot(self) -> dict: ...  # the fields above, with the full log
```

`snapshot()["log"]` must only grow. `python apex_bridge.py run --team my_module:make_team` loads it.
`bridge/example_team.py` is a complete example without a model.
