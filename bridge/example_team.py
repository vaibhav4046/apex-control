"""A small stand-in for a real team. It uses no model.

It works on a private copy of the project, adds one line to NOTES.md there, runs
your check command in the copy, and shows the diff. Use it to test the bridge:

    python apex_bridge.py run --team example_team:make_team
"""

from __future__ import annotations

import difflib
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

FILE = "NOTES.md"
IGNORED = shutil.ignore_patterns(".git", "node_modules", ".venv", "__pycache__")


class ExampleTeam:
    def __init__(self, folder: Path, goal: str, check: str, pause_s: float = 1.5) -> None:
        self._folder, self._goal, self._check, self._pause_s = folder, goal, check, pause_s
        self._started = time.monotonic()
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._old = self._text = ""
        self._run: dict[str, Any] = {
            "id": uuid.uuid4().hex, "state": "planning", "goal": goal, "check": check,
            "check_ok": None, "phase_model": "example team, no model", "elapsed_s": 0, "tok_s": None,
            "tasks": [], "log": [], "report": "", "applied": False, "diff": None,
        }

    def start(self) -> None:
        threading.Thread(target=self._work, daemon=True).start()

    def stop(self) -> None:
        self._stop.set()
        self._set(state="stopped")

    def apply(self) -> None:
        # The person approved a change to the old text. Never write over newer work.
        if self._read(self._folder) != self._old:
            raise RuntimeError(f"{FILE} changed after the run")
        (self._folder / FILE).write_text(self._text, encoding="utf-8", newline="\n")
        self._set(applied=True)
        self._log("The change is in the project.")

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return self._run | {"log": list(self._run["log"])}

    def _set(self, **change: Any) -> None:
        with self._lock:
            # A stop is final. The worker thread can finish a step after it.
            if self._run["state"] == "stopped":
                change.pop("state", None)
            self._run = self._run | change | {"elapsed_s": round(time.monotonic() - self._started, 1)}

    def _log(self, text: str) -> None:
        line = {"at": round(time.monotonic() - self._started, 1), "text": text}
        with self._lock:
            self._run = self._run | {"log": [*self._run["log"], line]}

    def _task(self, state: str, summary: str = "") -> None:
        task = {"id": "note", "title": "Write the goal down", "files": [FILE], "after": []}
        self._set(tasks=[task | {"state": state, "summary": summary}])

    def _work(self) -> None:
        try:
            with tempfile.TemporaryDirectory() as folder:
                self._steps(Path(folder) / "copy")
        except Exception as error:  # noqa: BLE001 - show it on the page and end the run
            self._log(f"Failed: {error}")
            self._set(state="failed", report=f"The run ended with {type(error).__name__}.")

    def _steps(self, copy: Path) -> None:
        self._log("A private copy of the project is made.")
        shutil.copytree(self._folder, copy, ignore=IGNORED)
        self._task("waiting")
        if self._stop.wait(self._pause_s):
            return
        self._set(state="working")
        self._task("running")
        old = self._old = self._read(copy)
        self._text = f"{old}- {' '.join(self._goal.split())}\n"
        (copy / FILE).write_text(self._text, encoding="utf-8", newline="\n")
        self._log(f"{FILE} is written in the copy.")
        if self._stop.wait(self._pause_s):
            return
        self._task("checking")
        self._set(state="reviewing")
        ok = self._run_check(copy)
        self._task("done" if ok is not False else "failed", "One line added.")
        if self._stop.wait(self._pause_s):
            return
        lines = difflib.unified_diff(
            old.splitlines(keepends=True), self._text.splitlines(keepends=True), f"a/{FILE}", f"b/{FILE}"
        )
        self._set(
            state="done" if ok is not False else "failed", check_ok=ok,
            diff=f"diff --git a/{FILE} b/{FILE}\n{''.join(lines)}",
            report=f"{FILE} has one new line with the goal.",
        )
        self._log("Done. The project is unchanged until you approve.")

    @staticmethod
    def _read(folder: Path) -> str:
        return (folder / FILE).read_text(encoding="utf-8") if (folder / FILE).exists() else ""

    def _run_check(self, copy: Path) -> bool | None:
        if not self._check:
            return None
        # The owner wrote this command in the local config. It never comes from the page.
        done = subprocess.run(self._check, shell=True, cwd=copy, capture_output=True, timeout=600, check=False)
        self._log("The check passed." if done.returncode == 0 else "The check failed.")
        return done.returncode == 0


def make_team(folder: Path, goal: str, check: str) -> ExampleTeam:
    return ExampleTeam(folder, goal, check)
