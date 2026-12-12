"""Putting things back (T939, D169): the one way any change is reverted. A state at any point is the log replayed up to
it; reverting compares what is now with what is wanted, over a scope, and makes the few changes that bring it back.
Nothing in the log is taken out: the revert is a changeset of its own, and can itself be reverted.

Two scopes:
- a changeset: what it changed goes back to what it was before, where it is still as the changeset left it; what
  someone changed since is left as it is and named (`kept`);
- a task with its subtasks, or a document: back to how it was before a changeset. An agent's revert keeps what the
  user changed since (their decisions are theirs), and names it.

Tasks keep their talk (r1575): a revert brings back their fields, words, place in the tree, merges and deletions.
The project's rules have versions of their own and are not reverted here. Pure functions of the state.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

from . import events as ev
from .model import TASK_FIELDS
from .projection import rebuild
from .state import ProjectState
from .vocab import PEOPLE, Refused

Key = Tuple[str, int, str]  # ("t", task, field) or ("d", document, field)
GONE = "#task"  # a task that was not there, or was deleted by itself


@dataclass
class Plan:
    events: List[ev.Event] = field(default_factory=list)  # the changes that put things back, in order
    back: List[str] = field(default_factory=list)  # what goes back, in words ("T12 title", "T13 removed")
    kept: List[str] = field(default_factory=list)  # what stays as it is, and why


def bounds(state: ProjectState, cs: int) -> Tuple[int, int]:
    """A changeset's first and last change, by its number (the place in the log of its first change)."""
    if not 1 <= cs <= len(state.events) or state.event(cs).changeset != cs:
        raise Refused(f"C{cs} is not a changeset: `curl -s BASE/changes` lists them")
    last = cs
    while last < len(state.events) and state.event(last + 1).changeset == cs:
        last += 1
    return cs, last


def at(state: ProjectState, seq: int) -> ProjectState:
    """The project as it was after change `seq` (0: before any)."""
    return rebuild(state.events[:seq])


def values(state: ProjectState, tasks: Optional[Iterable[int]] = None, docs: Optional[Iterable[int]] = None) -> Dict[Key, Any]:
    """What a revert can bring back, by key: every task's and document's (or only those named)."""
    out: Dict[Key, Any] = {}
    for n in (state.tasks if tasks is None else tasks):
        it = state.tasks.get(n)
        if not it:
            out[("t", n, "deleted")] = GONE
            continue
        for name in TASK_FIELDS:
            v = it.get(name)
            out[("t", n, name)] = list(v) if isinstance(v, list) else v
        out[("t", n, "deleted")] = it.deleted
        out[("t", n, "merged_into")] = it.merged_into
    for dn in (state.docs if docs is None else docs):
        d = state.docs.get(dn)
        if d and d.kind == "rules":
            continue
        out[("d", dn, "deleted")] = bool(d.deleted) if d else True
        if d:
            out[("d", dn, "text")] = (d.title, d.md, d.fmt)
            out[("d", dn, "n")] = d.n
    return out


def changeset(state: ProjectState, cs: int) -> Tuple[Dict[Key, Any], List[str]]:
    """What reverting changeset `cs` brings back: {key: the value before it}, and what it leaves, with why."""
    first, last = bounds(state, cs)
    before, after, now = values(at(state, first - 1)), values(at(state, last)), values(state)
    wanted: Dict[Key, Any] = {}
    kept: List[str] = []
    for k in sorted(set(before) | set(after)):
        if k not in before and k[2] != "deleted":  # made by it: taking it out is enough
            continue
        b, a = before.get(k, _absent(k)), after.get(k, _absent(k))
        if b == a:
            continue
        if now.get(k, _absent(k)) != a:
            kept.append(f"{_name(state, k)}: changed since")
        elif _removes(k, b) and (k[0], k[1]) in {(x[0], x[1]) for x in now if now[x] != after.get(x, _absent(x))}:
            kept.append(f"{_who(state, k)}: changed since, so it stays")
        else:
            wanted[k] = b
    return wanted, kept


def to_before(state: ProjectState, cs: int, tasks: Set[int], docs: Set[int], by: str) -> Tuple[Dict[Key, Any], List[str]]:
    """What bringing the tasks and documents named back to how they were before changeset `cs` changes: {key: its
    value then}, and what it leaves (an agent's revert keeps what the user changed since)."""
    first, _ = bounds(state, cs)
    then, now = values(at(state, first - 1), tasks, docs), values(state, tasks, docs)
    theirs, own = _changed_by_people(state, first) if by not in PEOPLE else (set(), set())
    wanted: Dict[Key, Any] = {}
    kept: List[str] = []
    for k in sorted(set(then) | set(now)):
        if k not in then and k[2] != "deleted":  # not there then: taking it out is enough
            continue
        t, n = then.get(k, _absent(k)), now.get(k, _absent(k))
        if t == n:
            continue
        if k in theirs:
            kept.append(f"{_name(state, k)}: the user changed it since")
        elif _removes(k, t) and (k[0], k[1]) in own:
            kept.append(f"{_who(state, k)}: the user changed it since, so it stays")
        else:
            wanted[k] = t
    return wanted, kept


def subtree(state: ProjectState, n: int, since: int) -> Set[int]:
    """A task with its subtasks, now and before change `since` (a subtask moved out since comes back too)."""
    then = at(state, since - 1)
    out = {n}
    grew = True
    while grew:
        grew = False
        for st in (state, then):
            for k in st.tasks.values():
                if k.parent in out and k.n not in out:
                    out.add(k.n)
                    grew = True
    return out


def plan(state: ProjectState, wanted: Dict[Key, Any], kept: List[str], by: str, ses: Optional[str],
         undo_of: Optional[int] = None) -> Plan:
    """The changes that give each key its wanted value, in an order that works: brought back, taken out of merges,
    fields, merged, removed; then documents. `undo_of`: the page's Undo of your change (its field changes say so)."""
    p = Plan(kept=list(kept))
    restore: List[int] = []
    remove: List[int] = []
    unmerge: List[Tuple[int, int]] = []
    merge: List[Tuple[int, int]] = []
    fields: Dict[int, Dict[str, Any]] = {}
    for (kind, num, name), v in wanted.items():
        if kind != "t":
            continue
        it = state.tasks.get(num)
        if name == "deleted":
            if v == GONE and it and not it.deleted:
                remove.append(num)
                p.back.append(f"{state.code(num)} removed")
            elif v is None and it and it.deleted == GONE:
                restore.append(num)
                p.back.append(f"{state.code(num)} back")
            elif it and it.deleted and it.deleted != GONE:
                p.kept.append(f"{state.code(num)}: deleted with its input {it.deleted}: restore the input instead")
        elif name == "merged_into" and it:
            if it.merged_into is not None:
                unmerge.append((num, it.merged_into))
            if v is not None:
                merge.append((num, int(v)))
            p.back.append(f"{state.code(num)} merge")
        elif it and name in TASK_FIELDS:
            fields.setdefault(num, {})[name] = v
    for n in sorted(fields):
        p.back.append(f"{state.code(n)} {', '.join(sorted(fields[n]))}")
    if restore:
        p.events.append(ev.TasksRestored(ns=sorted(restore), by=by, ses=ses))
    p.events += [ev.TaskUnmerged(n=n, into=into, by=by, ses=ses) for n, into in unmerge]
    p.events += [ev.FieldsSet(n=n, f=f, was={k: state.tasks[n].get(k) for k in f}, by=by, ses=ses, undo_of=undo_of)
                 for n, f in sorted(fields.items())]
    p.events += [ev.TaskMerged(n=n, into=into, by=by, ses=ses) for n, into in merge]
    if remove:
        p.events.append(ev.TasksDeleted(ns=sorted(remove), by=by, ses=ses))
    for (kind, num, name), v in wanted.items():
        if kind != "d":
            continue
        d = state.docs.get(num)
        code = f"D{num}"
        if name == "deleted" and d:
            p.events.append(ev.DocDeleted(d=num, on=bool(v), by=by, ses=ses))
            p.back.append(f"{code} {'removed' if v else 'back'}")
        elif name == "text" and d and v:
            title, md, fmt = v
            p.events.append(ev.DocWritten(d=num, n=d.n, title=title, md=md, fmt=fmt, kind=d.kind, form=_form_then(state, num, md),
                                          why="Reverted", by=by, ses=ses))
            p.back.append(f"{code} text")
        elif name == "n" and d and v in state.tasks:
            p.events.append(ev.DocMoved(d=num, to=int(v), by=by, ses=ses))
            p.back.append(f"{code} back on {state.code(int(v))}")
    return p


def _form_then(state: ProjectState, d: int, md: str) -> list:
    """The forms of a document's earlier text, as they were read when it was written."""
    for e in reversed(state.events):
        if isinstance(e, ev.DocWritten) and e.d == d and e.md == md:
            return list(e.form)
    return []


def _changed_by_people(state: ProjectState, since: int) -> Tuple[Set[Key], Set[Tuple[str, int]]]:
    """What the user changed from change `since` on, by key; and the tasks and documents they changed themselves (not
    a subtask that only followed its parent's change)."""
    out: Set[Key] = set()
    own: Set[Tuple[str, int]] = set()
    for e in state.events[since - 1:]:
        if e.by not in PEOPLE:
            continue
        if isinstance(e, ev.FieldsSet):
            out.update(("t", e.n, f) for f in e.f)
            if e.cascade is None:
                own.add(("t", e.n))
            continue
        elif isinstance(e, (ev.TaskMerged, ev.TaskUnmerged)):
            out.add(("t", e.n, "merged_into"))
        elif isinstance(e, (ev.TasksDeleted, ev.TasksRestored)):
            out.update(("t", n, "deleted") for n in e.ns)
        elif isinstance(e, ev.TasksArchived):
            out.update(("t", n, "archived") for n in e.ns)
        elif isinstance(e, ev.TaskAdded):
            out.add(("t", e.n, "deleted"))
        elif isinstance(e, ev.DocWritten):
            out.add(("d", e.d, "text"))
        elif isinstance(e, ev.DocDeleted):
            out.add(("d", e.d, "deleted"))
        elif isinstance(e, ev.DocMoved):
            out.add(("d", e.d, "n"))
        own.update((k[0], k[1]) for k in out if k[0] == "d" or k[1] in _tasks(e))
    return out, own


def _tasks(e: ev.Event) -> Set[int]:
    return {*e.tasks_touched(), *(getattr(e, "ns", None) or [])}


def _absent(k: Key) -> Any:
    """A key's value when its task or document was not there."""
    if k[2] == "deleted":
        return GONE if k[0] == "t" else True
    return None


def _removes(k: Key, wanted: Any) -> bool:
    """Whether giving key k this value takes its task or document away (one changed since stays)."""
    return k[2] == "deleted" and wanted in (GONE, True)


def _who(state: ProjectState, k: Key) -> str:
    return state.code(k[1]) if k[0] == "t" else f"D{k[1]}"


def _name(state: ProjectState, k: Key) -> str:
    return f"{_who(state, k)} {k[2]}"
