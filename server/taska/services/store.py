"""A project's stored changes: the log in its file, the state replayed from it, and the state rows in the file kept in
step with the state.

`commit` is the one way a change gets in: the log first (a change in the log is never lost), then the state. The
state rows follow within a second; only the rows that changed are written.

A changeset (T939) is the changes of one call, all of them or none: between `begin` and `end` a change is applied to
the state at once (the commands after it read it) and held; `end` writes them to the log in one go, or takes them all
back (the state rebuilt from the log as it was).
"""

from __future__ import annotations

import threading
from typing import Any, Callable, Dict, List, Mapping, Optional, Set

from ..domain import events as ev
from ..domain.projection import apply, rebuild, replay
from ..domain.state import ProjectState
from ..infra.project_db import FORMAT_VERSION, ProjectDb, StateRows, dumps

Warn = Callable[[int, str], None]


class WrittenRows:
    """The JSON of every state row as last written, so a write takes only what changed since."""

    def __init__(self) -> None:
        self._was: Dict[str, Dict[Any, str]] = {"tasks": {}, "inputs": {}, "docs": {}}

    def since(self, state: ProjectState, full: bool) -> StateRows:
        rows = StateRows()
        self._table("tasks", state.tasks, rows.tasks, rows.tasks_gone, full)
        self._table("inputs", state.inputs, rows.inputs, rows.inputs_gone, full)
        self._table("docs", state.docs, rows.docs, rows.docs_gone, full)
        return rows

    def _table(self, name: str, records: Mapping[Any, Any], fresh: Dict[Any, str], gone: Set[Any], full: bool) -> None:
        was = self._was[name]
        now = {k: dumps(v.to_row()) for k, v in records.items()}
        fresh.update((k, text) for k, text in now.items() if full or was.get(k) != text)
        gone.update(k for k in was if k not in now)
        self._was[name] = now


class ProjectStore:
    def __init__(self, folder: str, lock: threading.RLock, warn: Warn):
        self._lock = lock
        self.db = ProjectDb(folder)
        version = self.db.version
        if version != FORMAT_VERSION:  # its changes would be read as kinds this version does not know
            self.db.close()
            raise RuntimeError(f"{self.db.path}: its log is in format {version}, this Taska reads only {FORMAT_VERSION}: "
                               "Taska rewrites a log of format 2 once when it starts (services/migrate.py); an older one cannot be read")
        rows = []
        for seq, row, _ in self.db.rows():
            if row is None:
                warn(seq, "skipped: it is not a change")
            else:
                rows.append(row)
        self.state = replay(rows, warn)
        self._written = WrittenRows()
        self._flusher: Optional[threading.Timer] = None
        self._held: Optional[List[ev.Event]] = None  # the changes of the changeset begun, not yet in the log
        self._claims_then: Dict[int, Any] = {}  # who held which task when it began (not changes: kept as they were)
        self.write_state(full=True)

    @property
    def path(self) -> str:
        return self.db.path

    @property
    def count(self) -> int:
        """How many changes the log holds."""
        return len(self.state.events)

    def commit(self, event: ev.Event) -> None:
        """Into the log, then the state; within a changeset, into the state and held. The caller holds the project's
        lock."""
        if self._held is None:
            self.db.append(self.count + 1, [event.to_row()])
            apply(self.state, event)
            self._soon_write()
            return
        if self._held:
            event.cs = self._held[0].seq
        apply(self.state, event)
        self._held.append(event)

    @property
    def pending(self) -> List[ev.Event]:
        """The changes of the changeset begun, not yet in the log."""
        return list(self._held or [])

    @property
    def holding(self) -> bool:
        """A changeset is open: its changes are not in the log yet."""
        return self._held is not None

    def begin(self) -> None:
        """A changeset starts: the changes until `end` are written together or not at all."""
        assert self._held is None, "a changeset is open already"
        self._held = []
        self._claims_then = dict(self.state.claims)

    def end(self, keep: bool) -> List[ev.Event]:
        """The changeset ends: its changes written to the log (keep), or all taken back. -> the changes written."""
        held, self._held = self._held or [], None
        if not held:
            return []
        if keep:
            try:
                self.db.append(held[0].seq, [e.to_row() for e in held])
            except BaseException:
                self._take_back(held)
                raise
            self._soon_write()
            return held
        self._take_back(held)
        return []

    def _take_back(self, held: List[ev.Event]) -> None:
        was = rebuild(self.state.events[:held[0].seq - 1])
        was.claims = self._claims_then
        vars(self.state).update(vars(was))  # the same state object: whoever holds it sees it as it was

    def write_state(self, full: bool = False) -> None:
        """Write the rows of the current state that changed since the last write (all of them with full)."""
        with self._lock:
            if self.db.closed:
                return
            rows = self._written.since(self.state, full)
            if rows or full:
                self.db.write_state(rows, self.count, full=full)

    def _soon_write(self) -> None:
        if self._flusher and self._flusher.is_alive():
            return
        self._flusher = threading.Timer(1.0, self.write_state)
        self._flusher.daemon = True
        self._flusher.start()

    def changed_at(self) -> float:
        return self.db.changed_at()

    def close(self) -> None:
        with self._lock:
            if self._flusher:
                self._flusher.cancel()
            self.write_state()
            self.db.close()
