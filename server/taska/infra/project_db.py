"""One project's SQLite file (taska.db): the change log, the current state rows, and small values.

- `events`: the append-only change log, one row per change, in order; never removed, and changed only by a change of
  the format (`rewrite`, from a copy of the file made first), each change in its place.
- `tasks`, `inputs`, `docs`: the current state, kept within a second of the log, so the project can be read
  without Taska.
- `kv`: what changes often and is not history (when each agent was last seen, what it read).
- `meta`: the format version, and how far the state rows follow the log.

The tables and their rows are the durable storage format.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from dataclasses import dataclass, field
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, k TEXT NOT NULL, t TEXT, by TEXT, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (n INTEGER PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inputs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS docs (d INTEGER PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""
# 2: every change in today's kinds; the logs of format 1 were rewritten once (Refactor 8A), nothing reads that format
# 3: every task named T and its number in what was written (T863); a log of format 2 is rewritten once at start
# 4: the current tasks are rows of `tasks` (T864: no "item" any more); the `items` of format 3 goes once at start
# 5: forms and answers are structures (T910): the choices and ticks written as text are rewritten once at start
FORMAT_VERSION = "5"
FILE_NAME = "taska.db"


def dumps(x: Any) -> str:
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


@dataclass
class StateRows:
    """Rows of the current state to write (key -> JSON text), and the keys that went."""

    tasks: Dict[int, str] = field(default_factory=dict)
    inputs: Dict[str, str] = field(default_factory=dict)
    docs: Dict[int, str] = field(default_factory=dict)
    tasks_gone: Set[int] = field(default_factory=set)
    inputs_gone: Set[str] = field(default_factory=set)
    docs_gone: Set[int] = field(default_factory=set)

    def __bool__(self) -> bool:
        return bool(self.tasks or self.inputs or self.docs or self.tasks_gone or self.inputs_gone or self.docs_gone)

    def tables(self) -> List[Tuple[str, str, Dict[Any, str], Set[Any]]]:
        return [("tasks", "n", self.tasks, self.tasks_gone), ("inputs", "id", self.inputs, self.inputs_gone),
                ("docs", "d", self.docs, self.docs_gone)]


class ProjectDb:
    """The file of one project. Every call takes the lock: requests come from many threads."""

    def __init__(self, folder: str):
        self.path = os.path.join(folder, FILE_NAME)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA synchronous=NORMAL")
        self._con.execute("PRAGMA busy_timeout=5000")
        self._con.executescript(SCHEMA)
        if self._meta("version") is None:
            self._set_meta("version", FORMAT_VERSION)
        self.closed = False

    @staticmethod
    def exists_in(folder: str) -> bool:
        return os.path.isfile(os.path.join(folder, FILE_NAME))

    # -- the log ----------------------------------------------------------------

    def rows(self) -> Iterator[Tuple[int, Optional[Dict[str, Any]], str]]:
        """Every change in order: (seq, its row, or None when it is not JSON, the stored text)."""
        with self._lock:
            stored = self._con.execute("SELECT seq, data FROM events ORDER BY seq").fetchall()
        for seq, data in stored:
            try:
                row = json.loads(data)
            except ValueError:
                row = None
            yield int(seq), row if isinstance(row, dict) else None, str(data)

    def append(self, seq: int, rows: List[Dict[str, Any]]) -> None:
        """Changes at the end of the log, the first numbered `seq`: all of them or none (one changeset, T939)."""
        with self._lock:
            with self._con:
                self._con.execute("BEGIN")
                self._con.executemany("INSERT INTO events (seq, k, t, by, data) VALUES (?, ?, ?, ?, ?)",
                                      [(seq + i, str(r.get("k", "")), r.get("t"), r.get("by"), dumps(r))
                                       for i, r in enumerate(rows)])

    @property
    def version(self) -> str:
        """The format its log is in."""
        with self._lock:
            return self._meta("version") or FORMAT_VERSION

    def backup(self, to: str) -> None:
        """A copy of the whole file, as it is now (SQLite's backup: whole even with changes not yet in it)."""
        with self._lock:
            target = sqlite3.connect(to)
            try:
                self._con.backup(target)
            finally:
                target.close()

    def kv(self) -> Dict[str, Any]:
        """Every small value, by its key."""
        with self._lock:
            return {str(k): json.loads(v) for k, v in self._con.execute("SELECT k, v FROM kv").fetchall()}

    def rewrite(self, changed: Dict[int, Dict[str, Any]], kv: Dict[str, Any], version: str) -> None:
        """Changes rewritten in their places (seq -> its new row), small values rewritten, and the format they are in
        now, at once."""
        with self._lock:
            self._con.execute("BEGIN IMMEDIATE")
            try:
                self._con.executemany("UPDATE events SET k = ?, t = ?, by = ?, data = ? WHERE seq = ?",
                                      [(str(r.get("k", "")), r.get("t"), r.get("by"), dumps(r), seq)
                                       for seq, r in changed.items()])
                self._con.executemany("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)",
                                      [(k, dumps(v)) for k, v in kv.items()])
                self._set_meta("version", version)
                self._con.execute("COMMIT")
            except BaseException:
                self._con.execute("ROLLBACK")
                raise

    def drop_items(self, version: str) -> None:
        """Format 3's table of the current tasks (`items`, rows made again from the log) goes, at once with the format
        noted (T864)."""
        with self._lock:
            self._con.execute("BEGIN IMMEDIATE")
            try:
                self._con.execute("DROP TABLE IF EXISTS items")
                self._set_meta("version", version)
                self._con.execute("COMMIT")
            except BaseException:
                self._con.execute("ROLLBACK")
                raise

    # -- the current state -------------------------------------------------------

    def write_state(self, rows: StateRows, seq: int, full: bool = False) -> None:
        with self._lock:
            if self.closed:
                return
            self._con.execute("BEGIN IMMEDIATE")
            try:
                for table, key, fresh, gone in rows.tables():
                    if full:
                        self._con.execute(f"DELETE FROM {table}")
                    if fresh:
                        self._con.executemany(f"INSERT OR REPLACE INTO {table} ({key}, data) VALUES (?, ?)",
                                              list(fresh.items()))
                    if gone:
                        self._con.executemany(f"DELETE FROM {table} WHERE {key} = ?", [(k,) for k in gone])
                self._con.execute("INSERT OR REPLACE INTO meta (k, v) VALUES ('state_seq', ?)", (str(seq),))
                self._con.execute("COMMIT")
            except BaseException:
                self._con.execute("ROLLBACK")
                raise

    # -- small values --------------------------------------------------------------

    def get(self, k: str) -> Any:
        with self._lock:
            row = self._con.execute("SELECT v FROM kv WHERE k = ?", (k,)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, k: str, v: Any) -> None:
        with self._lock:
            if not self.closed:
                self._con.execute("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", (k, dumps(v)))

    def _meta(self, k: str) -> Optional[str]:
        row = self._con.execute("SELECT v FROM meta WHERE k = ?", (k,)).fetchone()
        return str(row[0]) if row else None

    def _set_meta(self, k: str, v: str) -> None:
        self._con.execute("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", (k, v))

    def changed_at(self) -> float:
        """When the file last changed on disk."""
        t = 0.0
        for p in (self.path, self.path + "-wal"):
            try:
                t = max(t, os.path.getmtime(p))
            except OSError:
                pass
        return t

    def close(self) -> None:
        with self._lock:
            if not self.closed:
                self.closed = True
                self._con.close()
