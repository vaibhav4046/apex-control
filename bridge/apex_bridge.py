"""Connects a local team of agents to Apex Control.

The bridge runs on your computer. It asks the server for commands, runs them with a
team that you provide, and sends back a short state. It opens no port.

Rules that this file enforces, whatever the server says:
- It starts only a project that you offered here. The folder and the check command
  come from the local config file, never from the network.
- It applies a change only if the hash in the command matches the diff that it sent.
- It removes local paths and key-like text before it sends anything.

Usage:
    python apex_bridge.py pair CODE --server https://NAME.convex.site
    python apex_bridge.py offer NAME FOLDER --check "python -m pytest -q" --share-diff
    python apex_bridge.py run --team my_module:make_team
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import importlib
import json
import os
import re
import socket
import sys
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlsplit

import httpx

CONFIG = Path.home() / ".apex-control" / "bridge.json"
# Each poll costs function calls on the server, so ask less often without a run.
POLL_ACTIVE_S = 2.0
POLL_IDLE_S = 5.0
MAX_BACKOFF_S = 30.0
MAX_DIFF_BYTES = 400_000
LOG_BATCH = 100
MAX_LOG_BATCHES_PER_TICK = 5
ACTIVE = {"planning", "working", "reviewing"}

NAME = re.compile(r"[^\W_][\w .-]{0,59}")
SECRET = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----"
    r"|\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)[-_][\w-]{8,}"
    r"|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}"
    r"|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[\w-]{10,}|\bapx_[0-9a-f]{32,}"
)
ABSOLUTE_PATH = re.compile(
    r"(?<![\w/])(?:[A-Za-z]:[\\/]+[^\s\"'<>|,;)]*|/(?:home|Users|root|tmp|var|mnt|private|opt)/[^\s\"'<>|,;)]*)"
)
USER_FOLDER = re.compile(r"(?<![\w.])(?:[A-Za-z]:)?[\\/]+(?:home|Users)[\\/]+\w")


class Team(Protocol):
    """One run. `start` must return at once and work in the background."""

    def start(self) -> None: ...
    def stop(self) -> None: ...
    def apply(self) -> None: ...
    def snapshot(self) -> dict[str, Any]: ...


# Called with (folder, goal, check command).
TeamFactory = Callable[[Path, str, str], Team]


@dataclass(frozen=True)
class Project:
    path: str
    check: str = ""
    share_diff: bool = False


class Unpaired(Exception):
    """The server does not accept the token any more."""


class Refused(Exception):
    """A command that this computer will not run. The text goes back to the page."""


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hide_folders(text: str, root: str) -> str:
    """Replace the project folder and the home folder, with any kind of slash."""
    for folder, label in ((root, "<project>"), (str(Path.home()), "~")):
        parts = [re.escape(part) for part in re.split(r"[\\/]+", folder.rstrip("\\/"))]
        if len(parts) > 1:
            text = re.sub(r"[\\/]+".join(parts), label, text, flags=re.IGNORECASE)
    return text


def clean(value: Any, root: str) -> str:
    """Remove the two folders above, other absolute paths and keys."""
    text = "" if value is None else str(value)
    text = hide_folders(text.encode("utf-8", "replace").decode("utf-8"), root)
    return SECRET.sub("<secret>", ABSOLUTE_PATH.sub("<path>", text))


def relative(name: Any) -> str:
    """Keep a relative file name. Of any other path keep the last part only."""
    text = str(name).replace("\\", "/")
    if re.match(r"/|~|[A-Za-z]:", text) or ".." in text.split("/"):
        return text.rstrip("/").rsplit("/", 1)[-1] or "file"
    return text


def diff_fields(diff: Any, project: Project) -> dict[str, Any]:
    """The diff exactly as it is, or the reason why it stays here.

    A diff is never edited: the hash that a person approves must match the change.
    """
    if not diff:
        return {"diff": None}
    if not project.share_diff:
        return {"diff_withheld": "The owner did not share diffs of this project."}
    try:
        size = len(diff.encode("utf-8"))
    except UnicodeEncodeError:
        return {"diff_withheld": "The diff is not valid text."}
    if size > MAX_DIFF_BYTES:
        return {"diff_withheld": "The diff is too large to send."}
    if SECRET.search(diff):
        return {"diff_withheld": "The diff contains text that looks like a key."}
    if USER_FOLDER.search(diff) or hide_folders(diff, project.path) != diff:
        return {"diff_withheld": "The diff contains a local path."}
    return {"diff": diff}


class Bridge:
    def __init__(
        self,
        client: httpx.Client,
        projects: dict[str, Project],
        factory: TeamFactory,
        record: Path | None = None,
    ) -> None:
        self._client = client
        self._projects = projects
        self._factory = factory
        self._record = record
        self._team: Team | None = None
        self._project_name = ""
        self._log_next = 0
        self._sent: dict[str, Any] = {}
        self._sent_diff: dict[str, Any] | None = None
        self._results: list[dict[str, Any]] = []
        self._started = time.monotonic()

    # --- network -----------------------------------------------------------------

    def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        response = self._client.post(f"/api/bridge/v1{path}", json=body)
        if response.status_code == 401:
            raise Unpaired("The server refused the device token. Pair this computer again.")
        response.raise_for_status()
        return response.json()

    def hello(self) -> None:
        run_id = self._team.snapshot()["id"] if self._team else None
        self._post("/hello", {"projects": list(self._projects), "run_id": run_id})

    def tick(self) -> None:
        """One round: results that wait, new commands, then the state of the run."""
        self._send_results()
        for command in self._post("/commands/claim", {})["commands"]:
            self._handle(command)
            self._send_results()
        self.push()

    def _send_results(self) -> None:
        while self._results:
            try:
                self._post("/commands/result", self._results[0])
            except httpx.HTTPStatusError as error:
                # The server closed the command already. A retry cannot change that.
                if error.response.status_code not in (404, 409):
                    raise
            self._results.pop(0)

    # --- commands ----------------------------------------------------------------

    def _handle(self, command: dict[str, Any]) -> None:
        """A command runs at most once: the server hands it over once and never again."""
        actions = {"start": self._start, "stop": self._stop, "apply": self._apply}
        result: dict[str, Any] = {"id": command.get("id"), "ok": False}
        try:
            action = actions.get(str(command.get("kind")))
            if action is None:
                raise Refused("This bridge does not know that command.")
            result |= {"message": action(command), "ok": True}
        except Refused as refusal:
            result["message"] = str(refusal)
        except Exception as error:  # noqa: BLE001 - a team can raise anything
            print(f"{command.get('kind')} failed: {error!r}", file=sys.stderr)
            result["message"] = f"The computer reported {type(error).__name__}."
        if self._team:
            result["run_id"] = self._team.snapshot()["id"]
            self._push_quietly()
        self._results.append(result)

    def _start(self, command: dict[str, Any]) -> str:
        name = str(command.get("project"))
        project = self._projects.get(name)
        if project is None:
            raise Refused("This computer does not offer that project.")
        if self._team and self._team.snapshot()["state"] in ACTIVE:
            raise Refused("This computer is working on another goal.")
        goal = str(command.get("goal") or "").strip()
        if not goal:
            raise Refused("The goal is empty.")
        team = self._factory(Path(project.path), goal, project.check)
        team.start()
        self._team, self._project_name = team, name
        self._log_next, self._sent, self._sent_diff = 0, {}, None
        return "Started."

    def _stop(self, command: dict[str, Any]) -> str:
        self._current(command)[0].stop()
        return "Stopped."

    def _apply(self, command: dict[str, Any]) -> str:
        team, state = self._current(command)
        if state["state"] != "done" or state.get("check_ok") is False:
            raise Refused("The run is not finished with a good check.")
        if state.get("applied"):
            raise Refused("This change is applied already.")
        fields = diff_fields(state.get("diff"), self._projects[self._project_name])
        if not fields.get("diff"):
            raise Refused("This computer did not share a diff, so nobody could read it.")
        if not hmac.compare_digest(digest(fields["diff"]), str(command.get("diff_hash"))):
            raise Refused("The diff on this computer is not the diff that was approved.")
        team.apply()
        return "Applied to the project."

    def _current(self, command: dict[str, Any]) -> tuple[Team, dict[str, Any]]:
        state = self._team.snapshot() if self._team else {}
        if self._team is None or state["id"] != command.get("run_id"):
            raise Refused("This computer does not hold that run any more.")
        return self._team, state

    # --- state -------------------------------------------------------------------

    def _payload(self, state: dict[str, Any]) -> dict[str, Any]:
        root = self._projects[self._project_name].path
        return {
            "id": state["id"],
            "project": self._project_name,
            "state": state["state"],
            "goal": clean(state.get("goal"), root),
            "check": clean(state.get("check"), root),
            "check_ok": state.get("check_ok"),
            "phase_model": clean(state.get("phase_model"), root),
            "elapsed_s": state.get("elapsed_s") or 0,
            "tok_s": state.get("tok_s"),
            "tasks": [
                {
                    "id": str(task["id"]),
                    "title": clean(task.get("title"), root),
                    "files": [relative(name) for name in task.get("files") or []],
                    "after": [str(key) for key in task.get("after") or []],
                    "state": task["state"],
                    "summary": clean(task.get("summary"), root),
                }
                for task in state.get("tasks") or []
            ],
            "report": clean(state.get("report"), root),
            "applied": bool(state.get("applied")),
        }

    def push(self) -> None:
        """Send the run if something changed. Log lines and the diff go once."""
        if self._team is None:
            return
        project = self._projects[self._project_name]
        for _ in range(MAX_LOG_BATCHES_PER_TICK):
            state = self._team.snapshot()
            payload = self._payload(state)
            lines = (state.get("log") or [])[self._log_next : self._log_next + LOG_BATCH]
            diff = diff_fields(state.get("diff"), project)
            if payload == self._sent and not lines and diff == self._sent_diff:
                return
            body = payload | {
                "log_start": self._log_next,
                "log": [{"at": line["at"], "text": clean(line["text"], project.path)} for line in lines],
            }
            if diff != self._sent_diff:
                body |= diff
            answer = self._post("/run", body)
            self._write_record(body)
            self._log_next, self._sent, self._sent_diff = answer["log_next"], payload, diff
            if len(lines) < LOG_BATCH:
                return

    def _push_quietly(self) -> None:
        """Show the new state before the result. The next tick repeats a failed push."""
        try:
            self.push()
        except httpx.HTTPError as error:
            print(f"state not sent yet: {error}", file=sys.stderr)

    def _write_record(self, body: dict[str, Any]) -> None:
        if self._record is None:
            return
        frame = {"at_s": round(time.monotonic() - self._started, 2), "snapshot": body}
        with self._record.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(frame) + "\n")

    # --- loop --------------------------------------------------------------------

    def run_forever(self, sleep: Callable[[float], None] = time.sleep) -> None:
        delay, greeted = POLL_IDLE_S, False
        while True:
            try:
                if not greeted:
                    self.hello()
                    greeted = True
                self.tick()
                delay = POLL_IDLE_S
            except httpx.HTTPError as error:
                print(f"connection problem, next try in {delay:.0f} s: {error}", file=sys.stderr)
                sleep(delay)
                delay = min(delay * 2, MAX_BACKOFF_S)
                continue
            sleep(self.wait_s())

    def wait_s(self) -> float:
        active = self._team is not None and self._team.snapshot()["state"] in ACTIVE
        return POLL_ACTIVE_S if active else POLL_IDLE_S

    def close(self) -> None:
        """Stop an active run, so no agent works after the bridge is gone."""
        if self._team and self._team.snapshot()["state"] in ACTIVE:
            self._team.stop()
            self._push_quietly()


# --- command line ------------------------------------------------------------------


def server_url(value: str) -> str:
    """Accept https only. Plain http is for a backend on this computer."""
    parts = urlsplit(value)
    if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in ("127.0.0.1", "localhost")):
        raise argparse.ArgumentTypeError("the server address must start with https://")
    if not parts.hostname or parts.username:
        raise argparse.ArgumentTypeError("the server address is not valid")
    return f"{parts.scheme}://{parts.netloc}"


def project_name(value: str) -> str:
    if not NAME.fullmatch(value):
        raise argparse.ArgumentTypeError("use letters, digits, spaces and . _ - only")
    return value.strip()


def load(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"projects": {}}
    return json.loads(path.read_text(encoding="utf-8"))


def save(path: Path, config: dict[str, Any]) -> None:
    """The file holds the device token, so only the owner may read it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump(config, handle, indent=2)
    temporary.replace(path)


def pair(client: httpx.Client, code: str, device_name: str) -> str:
    response = client.post("/api/bridge/v1/pair", json={"code": code, "device_name": device_name})
    if response.status_code != 200:
        raise SystemExit(f"Pairing failed: {response.json().get('error', response.status_code)}")
    return response.json()["token"]


def load_factory(spec: str) -> TeamFactory:
    module, _, name = spec.partition(":")
    if not name:
        raise SystemExit("--team must look like module:function")
    sys.path.insert(0, os.getcwd())
    return getattr(importlib.import_module(module), name)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="apex_bridge", description="Connect this computer to Apex Control.")
    parser.add_argument("--config", type=Path, default=CONFIG)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("pair", help="pair this computer with a code from the page")
    p.add_argument("code")
    p.add_argument("--server", type=server_url, required=True)
    p.add_argument("--name", type=project_name, default=re.sub(r"[^\w.-]", "-", socket.gethostname()) or "Computer")
    p = commands.add_parser("offer", help="allow the page to start goals in a folder")
    p.add_argument("name", type=project_name)
    p.add_argument("folder", type=Path)
    p.add_argument("--check", default="", help="command that decides if a result is good")
    p.add_argument("--share-diff", action="store_true", help="send the diff to the page, so you can approve it there")
    p = commands.add_parser("withdraw", help="stop offering a project")
    p.add_argument("name")
    p = commands.add_parser("run", help="wait for commands")
    p.add_argument("--team", required=True, help="module:function that makes a team")
    p.add_argument("--record", type=Path, help="also write each state to this .jsonl file")
    args = parser.parse_args(argv)
    config = load(args.config)

    if args.command == "pair":
        with httpx.Client(base_url=args.server, timeout=20) as client:
            token = pair(client, args.code, args.name)
        save(args.config, config | {"server": args.server, "token": token})
        print("Paired. Offer a project next.")
    elif args.command == "offer":
        folder = args.folder.resolve()
        if not folder.is_dir():
            raise SystemExit(f"{folder} is not a folder")
        project = asdict(Project(str(folder), args.check, args.share_diff))
        save(args.config, config | {"projects": config["projects"] | {args.name: project}})
        print(f"{args.name} is offered. The page sees the name only.")
    elif args.command == "withdraw":
        kept = {name: value for name, value in config["projects"].items() if name != args.name}
        save(args.config, config | {"projects": kept})
        print("Restart the bridge to update the page.")
    else:
        run(config, args)


def run(config: dict[str, Any], args: argparse.Namespace) -> None:
    if "token" not in config:
        raise SystemExit("Pair this computer first.")
    projects = {name: Project(**value) for name, value in config["projects"].items()}
    headers = {"Authorization": f"Bearer {config['token']}"}
    with httpx.Client(base_url=server_url(config["server"]), headers=headers, timeout=20) as client:
        bridge = Bridge(client, projects, load_factory(args.team), args.record)
        print(f"Waiting for commands. Offered: {', '.join(projects) or 'nothing'}. Ctrl+C ends it.")
        try:
            bridge.run_forever()
        except KeyboardInterrupt:
            print("Ending.")
        except Unpaired as error:
            raise SystemExit(str(error)) from None
        finally:
            bridge.close()


if __name__ == "__main__":
    main()
