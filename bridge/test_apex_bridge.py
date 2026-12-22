"""Tests of the bridge against a fake server that keeps the same rules as the real one."""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

import httpx
import pytest

import apex_bridge as ab
from example_team import ExampleTeam

DIFF = "diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-old\n+new\n"


class FakeServer:
    def __init__(self) -> None:
        self.commands: list[dict[str, Any]] = []
        self.runs: list[dict[str, Any]] = []
        self.results: list[dict[str, Any]] = []
        self.hellos: list[dict[str, Any]] = []
        self.log: list[dict[str, Any]] = []
        self.fail_next: list[int] = []
        self.client = httpx.Client(
            transport=httpx.MockTransport(self._answer), base_url="https://fake.test",
            headers={"Authorization": "Bearer apx_test"},
        )

    def _answer(self, request: httpx.Request) -> httpx.Response:
        if self.fail_next:
            return httpx.Response(self.fail_next.pop(0), json={"error": "planned"})
        body = json.loads(request.content)
        path = request.url.path.removeprefix("/api/bridge/v1")
        if path == "/pair":
            ok = body["code"] == "GOOD-CODE"
            return httpx.Response(200 if ok else 403, json={"token": "apx_new"} if ok else {"error": "wrong code"})
        if path == "/hello":
            self.hellos.append(body)
        elif path == "/commands/claim":
            commands, self.commands = self.commands, []
            return httpx.Response(200, json={"ok": True, "commands": commands})
        elif path == "/run":
            self.runs.append(body)
            self.log += body["log"][max(0, len(self.log) - body["log_start"]) :]
            return httpx.Response(200, json={"ok": True, "log_next": len(self.log)})
        elif path == "/commands/result":
            self.results.append(body)
        return httpx.Response(200, json={"ok": True})


class FakeTeam:
    def __init__(self, folder: Path, goal: str, check: str) -> None:
        self.args = (folder, goal, check)
        self.calls: list[str] = []
        self.state: dict[str, Any] = {
            "id": "run-1", "state": "working", "goal": goal, "check": check, "check_ok": None,
            "phase_model": "m", "elapsed_s": 1, "tok_s": None, "tasks": [], "log": [], "report": "",
            "applied": False, "diff": None,
        }

    def start(self) -> None:
        self.calls.append("start")

    def stop(self) -> None:
        self.calls.append("stop")
        self.state["state"] = "stopped"

    def apply(self) -> None:
        self.calls.append("apply")
        self.state["applied"] = True

    def snapshot(self) -> dict[str, Any]:
        return dict(self.state)


@pytest.fixture
def world(tmp_path: Path):
    server = FakeServer()
    teams: list[FakeTeam] = []

    def factory(*args: Any) -> FakeTeam:
        teams.append(FakeTeam(*args))
        return teams[-1]

    projects = {
        "ledger": ab.Project(str(tmp_path), "pytest -q", share_diff=True),
        "quiet": ab.Project(str(tmp_path)),
    }
    return server, ab.Bridge(server.client, projects, factory), teams


def start(server: FakeServer, bridge: ab.Bridge, project: str = "ledger", **extra: Any) -> None:
    server.commands = [{"id": "c1", "kind": "start", "project": project, "goal": "Go", **extra}]
    bridge.tick()


def finish(team: FakeTeam, diff: str = DIFF) -> None:
    team.state |= {"state": "done", "check_ok": True, "diff": diff}


def apply(server: FakeServer, bridge: ab.Bridge, diff_hash: str, run_id: str = "run-1") -> dict[str, Any]:
    server.commands = [{"id": "c2", "kind": "apply", "run_id": run_id, "diff_hash": diff_hash}]
    bridge.tick()
    return server.results[-1]


def test_start_uses_the_local_folder_and_check_and_ignores_the_network(world, tmp_path):
    server, bridge, teams = world
    start(server, bridge, path="/etc", check="rm -rf /", cwd="C:\\")
    assert teams[0].args == (tmp_path, "Go", "pytest -q")
    assert teams[0].calls == ["start"]
    assert server.results == [{"id": "c1", "ok": True, "message": "Started.", "run_id": "run-1"}]
    assert server.runs[0]["project"] == "ledger"


@pytest.mark.parametrize("project", ["other", "../ledger", ""])
def test_a_project_that_is_not_offered_is_refused(world, project):
    server, bridge, teams = world
    start(server, bridge, project)
    assert teams == []
    assert server.results[0]["ok"] is False


def test_an_unknown_command_is_refused(world):
    server, bridge, teams = world
    server.commands = [{"id": "c1", "kind": "shell", "goal": "whoami"}]
    bridge.tick()
    assert teams == [] and server.results[0]["ok"] is False


def test_a_second_start_is_refused_while_a_run_is_active(world):
    server, bridge, teams = world
    start(server, bridge)
    start(server, bridge)
    assert len(teams) == 1 and server.results[-1]["ok"] is False
    teams[0].state["state"] = "failed"
    start(server, bridge)
    assert len(teams) == 2


def test_apply_needs_the_hash_of_the_diff_that_was_sent(world):
    server, bridge, teams = world
    start(server, bridge)
    finish(teams[0])
    bridge.push()
    assert server.runs[-1]["diff"] == DIFF
    assert apply(server, bridge, "0" * 64)["ok"] is False
    assert apply(server, bridge, ab.digest(DIFF), run_id="run-9")["ok"] is False
    assert "apply" not in teams[0].calls
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is True
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is False
    assert teams[0].calls.count("apply") == 1


def test_apply_is_refused_when_the_diff_changed_or_the_check_failed(world):
    server, bridge, teams = world
    start(server, bridge)
    finish(teams[0])
    teams[0].state["diff"] = DIFF + "+more\n"
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is False
    teams[0].state |= {"diff": DIFF, "check_ok": False}
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is False
    teams[0].state |= {"check_ok": True, "state": "working"}
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is False


def test_a_private_diff_stays_on_the_computer_and_cannot_be_applied(world):
    server, bridge, teams = world
    start(server, bridge, "quiet")
    finish(teams[0])
    bridge.push()
    assert "diff" not in server.runs[-1] and "did not share" in server.runs[-1]["diff_withheld"]
    assert apply(server, bridge, ab.digest(DIFF))["ok"] is False


@pytest.mark.parametrize(
    ("addition", "reason"),
    [
        ("+KEY = 'sk_live_abcdefgh12345678'\n", "key"),
        ("+-----BEGIN RSA PRIVATE KEY-----\n", "key"),
        ("+open('/home/me/data.csv')\n", "path"),
        ("+x" * ab.MAX_DIFF_BYTES, "large"),
        ("+\udcff\n", "valid text"),
    ],
    ids=["live key", "private key", "local path", "large", "bad text"],
)
def test_a_risky_diff_is_withheld_with_a_reason_and_never_edited(world, addition, reason):
    server, bridge, teams = world
    start(server, bridge)
    finish(teams[0], DIFF + addition)
    bridge.push()
    assert reason in server.runs[-1]["diff_withheld"]


def test_a_diff_with_the_project_folder_is_withheld_but_a_plain_tmp_path_is_code(tmp_path):
    project = ab.Project(str(tmp_path), share_diff=True)
    assert "diff_withheld" in ab.diff_fields(f"+ROOT = r'{tmp_path}'\n", project)
    assert "diff" in ab.diff_fields("+LOG = '/tmp/app.log'\n", project)


def test_no_local_path_or_key_leaves_the_computer(world, tmp_path):
    server, bridge, teams = world
    start(server, bridge)
    root = str(tmp_path)
    teams[0].state |= {
        "goal": f"Fix {root}/a.py",
        "check": f"python {root}\\run.py",
        "report": f"See {json.dumps(root)} and {root.replace(chr(92), '/')}/b.py and {Path.home() / 'x'}",
        "log": [{"at": 1, "text": f"open {root.upper()}"}, {"at": 2, "text": "D:\\other\\c.py ghp_" + "a" * 36}],
        "tasks": [{"id": "a", "title": root, "files": [f"{root}/a.py", "src/b.py", "../c.py"], "state": "done"}],
    }
    bridge.push()
    sent = json.dumps(server.runs[-1])
    for secret in (tmp_path.name, tmp_path.name.upper(), Path.home().name, "D:\\\\other", "ghp_"):
        assert secret not in sent
    assert server.runs[-1]["tasks"][0]["files"] == ["a.py", "src/b.py", "c.py"]
    assert "https://example.com/tmp/x" in ab.clean("https://example.com/tmp/x", root)


def test_log_lines_go_once_and_in_batches(world):
    server, bridge, teams = world
    start(server, bridge)
    teams[0].state["log"] = [{"at": i, "text": str(i)} for i in range(250)]
    bridge.push()
    assert [line["text"] for line in server.log] == [str(i) for i in range(250)]
    sent = len(server.runs)
    bridge.push()
    assert len(server.runs) == sent, "nothing changed, so nothing is sent"


def test_a_result_is_repeated_after_a_network_error_but_the_command_runs_once(world):
    server, bridge, teams = world
    start(server, bridge)
    finish(teams[0])
    bridge.push()
    server.commands = [{"id": "c2", "kind": "apply", "run_id": "run-1", "diff_hash": ab.digest(DIFF)}]
    original = bridge._handle
    bridge._handle = lambda command: (original(command), server.fail_next.append(503))
    with pytest.raises(httpx.HTTPStatusError):
        bridge.tick()
    bridge._handle = original
    bridge.tick()
    assert server.results[-1]["id"] == "c2" and server.results[-1]["ok"] is True
    assert teams[0].calls.count("apply") == 1


def test_an_error_in_the_team_is_reported_without_its_text(world):
    server, bridge, teams = world
    start(server, bridge)
    teams[0].stop = lambda: (_ for _ in ()).throw(OSError("C:\\secret\\place"))
    server.commands = [{"id": "c2", "kind": "stop", "run_id": "run-1"}]
    bridge.tick()
    assert server.results[-1] | {"ok": False, "message": "The computer reported OSError."} == server.results[-1]


def test_the_loop_waits_longer_after_errors_and_ends_when_unpaired(world):
    server, bridge, _ = world
    server.fail_next = [500, 503, 502]
    waits: list[float] = []

    def sleep(seconds: float) -> None:
        waits.append(seconds)
        if len(waits) == 4:
            server.fail_next = [401]

    with pytest.raises(ab.Unpaired):
        bridge.run_forever(sleep)
    assert waits == [5, 10, 20, 5]
    assert server.hellos == [{"projects": ["ledger", "quiet"], "run_id": None}]


def test_the_loop_asks_more_often_while_a_run_is_active(world):
    server, bridge, teams = world
    assert bridge.wait_s() == 5
    start(server, bridge)
    assert bridge.wait_s() == 2
    finish(teams[0])
    assert bridge.wait_s() == 5


def test_close_stops_an_active_run(world):
    server, bridge, teams = world
    start(server, bridge)
    bridge.close()
    assert teams[0].calls == ["start", "stop"] and server.runs[-1]["state"] == "stopped"


@pytest.mark.parametrize("url", ["http://example.com", "ftp://x", "https://user@x", "example.com"])
def test_the_server_address_must_be_safe(url):
    with pytest.raises(argparse.ArgumentTypeError):
        ab.server_url(url)


def test_the_server_address_can_be_https_or_this_computer():
    assert ab.server_url("https://a.convex.site/x") == "https://a.convex.site"
    assert ab.server_url("http://127.0.0.1:3211") == "http://127.0.0.1:3211"


def test_offer_keeps_the_token_and_checks_the_folder(tmp_path):
    config = tmp_path / "c" / "bridge.json"
    ab.save(config, {"server": "https://a.test", "token": "apx_1", "projects": {}})
    ab.main(["--config", str(config), "offer", "ledger", str(tmp_path), "--share-diff"])
    saved = ab.load(config)
    assert saved["token"] == "apx_1"
    assert saved["projects"]["ledger"] == {"path": str(tmp_path.resolve()), "check": "", "share_diff": True}
    ab.main(["--config", str(config), "withdraw", "ledger"])
    assert ab.load(config)["projects"] == {}
    with pytest.raises(SystemExit):
        ab.main(["--config", str(config), "offer", "x", str(tmp_path / "missing")])


def test_pair_returns_the_token_or_ends_with_the_reason():
    server = FakeServer()
    assert ab.pair(server.client, "GOOD-CODE", "Laptop") == "apx_new"
    with pytest.raises(SystemExit, match="wrong code"):
        ab.pair(server.client, "BAD", "Laptop")


def test_the_record_holds_what_was_sent(tmp_path):
    server = FakeServer()
    record = tmp_path / "run.jsonl"
    bridge = ab.Bridge(server.client, {"ledger": ab.Project(str(tmp_path))}, FakeTeam, record)
    start(server, bridge)
    frames = [json.loads(line) for line in record.read_text(encoding="utf-8").splitlines()]
    assert [frame["snapshot"] for frame in frames] == server.runs


def wait_for(team: ExampleTeam, state: str) -> dict[str, Any]:
    deadline = time.monotonic() + 20
    while team.snapshot()["state"] != state and time.monotonic() < deadline:
        time.sleep(0.02)
    assert team.snapshot()["state"] == state
    return team.snapshot()


def test_the_example_team_changes_the_project_only_after_apply(tmp_path):
    (tmp_path / "NOTES.md").write_text("- first\n", encoding="utf-8")
    team = ExampleTeam(tmp_path, "second", "exit 0", pause_s=0)
    team.start()
    done = wait_for(team, "done")
    assert done["check_ok"] is True and "+- second" in done["diff"]
    (tmp_path / "NOTES.md").write_text("- newer work\n", encoding="utf-8")
    with pytest.raises(RuntimeError, match="changed after the run"):
        team.apply()
    (tmp_path / "NOTES.md").write_text("- first\n", encoding="utf-8")
    team.apply()
    assert (tmp_path / "NOTES.md").read_text(encoding="utf-8") == "- first\n- second\n"


def test_the_example_team_stops_and_fails_honestly(tmp_path):
    team = ExampleTeam(tmp_path, "x", "", pause_s=5)
    team.start()
    team.stop()
    assert wait_for(team, "stopped")["diff"] is None
    failed = ExampleTeam(tmp_path, "x", "exit 1", pause_s=0)
    failed.start()
    assert wait_for(failed, "failed")["check_ok"] is False
