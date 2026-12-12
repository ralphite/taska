"""What an agent's changeset is checked against before it is written (T939, D169), on the state it would leave:

- nothing is lost: a task merged ends, through any chain of merges, in a task that is there;
- the tree holds: no task that is there sits under one that is not;
- the user's words keep a home: an input that had a task still has one (a task deleted takes its inputs with it
  only when the input goes too).

A changeset that breaks one is refused whole. One that passes but reshapes much of the tree, or merges or deletes a
task the user made, waits for the user's approval instead of being written (`big`). Pure functions of the state.
"""

from __future__ import annotations

from typing import List, Optional, Set

from . import events as ev
from .state import ProjectState
from .vocab import PEOPLE

BIG = 10  # existing tasks a changeset may reshape before the user approves it


def problems(state: ProjectState, changes: List[ev.Event]) -> List[str]:
    """What the state left by `changes` (its last events) breaks, in words; [] when it holds."""
    out: List[str] = []
    gone: Set[int] = set()
    touched: Set[int] = set()
    for e in changes:
        touched.update(_tasks(e))
        if isinstance(e, ev.TasksDeleted):
            gone.update(e.ns)
        if isinstance(e, ev.TaskMerged):
            gone.add(e.n)
    for n in sorted(touched):
        it = state.tasks.get(n)
        if not it:
            continue
        if it.merged_into is not None and _end(state, n) is None:
            out.append(f"{state.code(n)} is merged into a task that is not there any more")
        if it.live and it.parent is not None:
            up = state.tasks.get(it.parent)
            if not up or not up.live:
                out.append(f"{state.code(n)} is under {state.code(it.parent)}, which is not there any more")
    for k in state.tasks.values():  # subtasks of what went
        if k.live and k.parent in gone and k.n not in touched:
            out.append(f"{state.code(k.n)} is under {state.code(k.parent)}, which is not there any more")
    for n in sorted(gone):
        it = state.tasks.get(n)
        for rid in it.srcs if it else []:
            inp = state.inputs.get(rid)
            if inp and not inp.deleted and not any(_home(state, m) for m in inp.touched):
                out.append(f"input {rid} would have no task left (it was on {state.code(n)})")
    return out


def big(state: ProjectState, changes: List[ev.Event], by: str) -> Optional[str]:
    """Why an agent's changeset waits for the user (None: it does not): it reshapes BIG or more existing tasks, or
    merges or deletes a task the user made."""
    if by in PEOPLE or by in ("taska",):
        return None
    made = {e.n for e in changes if isinstance(e, ev.TaskAdded)}
    reshaped: Set[int] = set()
    theirs: Set[int] = set()
    for e in changes:
        ns: List[int] = []
        if isinstance(e, ev.FieldsSet):
            ns = [e.n]
        elif isinstance(e, (ev.TaskMerged, ev.TaskUnmerged)):
            ns = [e.n]
        elif isinstance(e, (ev.TasksDeleted, ev.TasksRestored, ev.TasksArchived)):
            ns = list(e.ns)
        for n in ns:
            if n in made:
                continue
            reshaped.add(n)
            it = state.tasks.get(n)
            if isinstance(e, (ev.TaskMerged, ev.TasksDeleted)) and it and it.by in PEOPLE:
                theirs.add(n)
    if theirs:
        return f"it merges or deletes {', '.join(state.code(n) for n in sorted(theirs))}, made by the user"
    if len(reshaped) >= BIG:
        return f"it changes {len(reshaped)} tasks"
    return None


def _tasks(e: ev.Event) -> Set[int]:
    return {*e.tasks_touched(), *(getattr(e, "ns", None) or [])}


def _end(state: ProjectState, n: int) -> Optional[int]:
    """The task a merged task's merges end in, if it is there."""
    seen: Set[int] = set()
    it = state.tasks.get(n)
    while it and it.merged_into is not None and it.n not in seen:
        seen.add(it.n)
        it = state.tasks.get(it.merged_into)
    return it.n if it and it.live else None


def _home(state: ProjectState, n: int) -> bool:
    """A task an input can live in: there, or merged into one that is."""
    it = state.tasks.get(n)
    return bool(it and (it.live or (it.merged_into is not None and _end(state, n) is not None)))
