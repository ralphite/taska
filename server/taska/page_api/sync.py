"""Keeping a page's copy of a project up to date with as little as possible: each task, input and document carries
the change number at which its view last changed; a page names the number its copy is at (its cursor) and gets only
what changed after it, and the keys of what went. Changes are found by comparing what would be sent with what was,
so none is missed.

What was last served is kept on disk (T899), so a restart (each Taska update) goes on from it: a page whose copy is
from before the restart gets only what changed since, not everything again. A cursor names the run that gave it
(`feed`); a run's numbers are good for as long as what it last kept on disk covers them, so a cursor past that (a run
that stopped before keeping its last numbers) gets everything, as does a cursor of a run the file does not know."""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Tuple

KINDS = (("tasks", "n"), ("inputs", "id"), ("docs", "d"), ("voices", "f"))
Entities = Dict[str, List[Dict[str, Any]]]


SAVE_EVERY = 30.0  # seconds: what was served is kept on disk at most this often while it changes, and at the end
RUNS_KEPT = 500  # the runs whose cursors are still good


@dataclass(frozen=True)
class Cursor:
    boot: str  # the server's run: its news counter (`rev`) starts again with it
    number: int  # entity change number
    rev: int  # the project's change counter when it was given
    agents: int  # the agents' version when it was given
    feed: str = ""  # the run whose numbering `number` is in

    def __str__(self) -> str:
        return f"{self.boot}.{self.number}.{self.rev}.{self.agents}.{self.feed}"

    @staticmethod
    def parse(text: str) -> Optional["Cursor"]:
        parts = (text or "").split(".")
        if len(parts) not in (4, 5):
            return None
        try:
            return Cursor(parts[0], int(parts[1]), int(parts[2]), int(parts[3]), parts[4] if len(parts) == 5 else "")
        except ValueError:
            return None


class Feed:
    """One project's entity change numbers, as last served (callers hold the project lock). `path`: the file they
    are kept in across restarts (None: not kept)."""

    def __init__(self, path: Optional[str] = None) -> None:
        self._lock = threading.Lock()
        self._seen: Dict[Tuple[str, Any], List[Any]] = {}  # (kind, key) -> [hash, or None once gone; change number]
        self.number = 0
        self._memo: Optional[Tuple[Tuple[int, int], Entities]] = None
        self.run = secrets.token_hex(4)
        self._runs: Dict[str, int] = {}  # earlier runs -> the number up to which their cursors are good
        self._path = path
        self._kept = (0.0, -1)  # (when, number) last kept on disk
        if path:
            self._load(path)

    def _load(self, path: str) -> None:
        try:
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            seen = {(k, key): [bytes.fromhex(h) if h else None, int(n)] for k, key, h, n in d["seen"]}
            runs = {str(r): int(n) for r, n in d["runs"].items()}
            number = int(d["number"])
        except (OSError, ValueError, KeyError, TypeError):
            return  # none kept, or not readable: pages get everything once
        self._seen, self._runs, self.number = seen, runs, number

    def save(self) -> None:
        """Keep what was served on disk (at the end, and now and then while it changes)."""
        with self._lock:
            self._save()

    def _save(self) -> None:
        if not self._path or self._kept[1] == self.number:
            return
        runs = dict(self._runs, **{self.run: self.number})
        runs = dict(sorted(runs.items(), key=lambda x: x[1])[-RUNS_KEPT:])
        d = {"number": self.number, "runs": runs,
             "seen": [[k, key, h.hex() if h else None, n] for (k, key), (h, n) in self._seen.items()]}
        tmp = f"{self._path}.tmp"
        try:
            os.makedirs(os.path.dirname(self._path), exist_ok=True)
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, self._path)
        except OSError:
            return  # kept next time
        self._kept = (time.monotonic(), self.number)

    def _good(self, since: Cursor) -> bool:
        """Whether only what changed after `since` can be sent to a page at it."""
        if since.feed == self.run:
            return since.number <= self.number
        return since.feed in self._runs and since.number <= self._runs[since.feed]

    def _scan(self, ents: Entities) -> None:
        now = set()
        for kind, idk in KINDS:
            for x in ents[kind]:
                key = (kind, x[idk])
                now.add(key)
                h = hashlib.md5(json.dumps(x, sort_keys=True, ensure_ascii=False).encode()).digest()
                old = self._seen.get(key)
                if not old or old[0] != h:
                    self.number += 1
                    self._seen[key] = [h, self.number]
        for key, v in self._seen.items():
            if key not in now and v[0] is not None:
                self.number += 1
                v[0], v[1] = None, self.number

    def view(self, at: Tuple[int, int], boot: str, build: Callable[[], Entities], since: Optional[Cursor]) -> Dict[str, Any]:
        """The entities for a page whose copy is at `since` (None: all of it). `at` (rev, agents' version) names the
        project's state now: pages asking after one change get it worked out once."""
        with self._lock:
            if not self._memo or self._memo[0] != at:
                ents = build()
                self._scan(ents)
                self._memo = (at, ents)
            ents = self._memo[1]
            if self._kept[1] != self.number and time.monotonic() - self._kept[0] >= SAVE_EVERY:
                self._save()
            cursor = Cursor(boot, self.number, at[0], at[1], self.run)
            if since is None or not self._good(since):
                return {"cursor": str(cursor), "full": True, **{k: list(ents[k]) for k, _ in KINDS}}
            out: Dict[str, Any] = {"cursor": str(cursor), "full": False}
            for kind, idk in KINDS:
                out[kind] = [x for x in ents[kind] if self._seen[(kind, x[idk])][1] > since.number]
            out["removed"] = {kind: [k[1] for k, v in self._seen.items() if k[0] == kind and v[0] is None and v[1] > since.number]
                              for kind, _ in KINDS}
            return out
