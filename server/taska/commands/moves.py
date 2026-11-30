"""Moving a task in the list's order (T913): the server works out the place, and every change goes in together.

{"op": "move", "ref": "T3", "to": "T5", "after": false}   just before T5 (after: just after), under T5's parent;
                                                          "parent": "T2" (or null) puts it under the parent the
                                                          list drew T5 under instead (a list that hides T5's parent)
{"op": "move", "ref": "T3", "first": true}                Do next: first of its priority (domain/order.first)
{"op": "move", "ref": "T3", "back": {"T3": 2, "T5": null}, "parent": null}   Undo: these ranks and parent again
"""

from __future__ import annotations

from typing import Any, Dict, Optional

from ..domain import events as ev, order
from ..domain.model import Task
from ..domain.rules import task_at
from ..domain.vocab import Refused
from .base import Args, Outcome, Run, handles
from .tasks import field_value

_KEEP = object()  # the parent stays as it is


def _put(r: Run, a: Args, it: Task, ranks: Dict[int, Optional[float]], parent: Any) -> int:
    """Every change at once, all worked out and checked before the first is made: the task's parent and rank in one
    change, each other task's rank in its own."""
    s = r.state
    f: Dict[str, Any] = {}
    if parent is not _KEEP and parent != it.parent:
        f["parent"] = parent
    if it.n in ranks and ranks[it.n] != it.rank:
        f["rank"] = ranks[it.n]
    src = a.get("src") or r.ctx.src
    if f:
        r.emit(ev.FieldsSet(n=it.n, by=r.by, f=f, was={k: it.get(k) for k in f}, src=src, keep=r.keep()))
    moved = 1 if f else 0
    for n, rank in ranks.items():
        k = s.tasks[n]
        if n != it.n and k.rank != rank:
            r.emit(ev.FieldsSet(n=n, by=r.by, f={"rank": rank}, was={"rank": k.rank}, src=src, keep=r.keep()))
            moved += 1
    return moved


@handles("move")
def move(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    if not order.in_order(it):
        raise Refused(f"{code} is finished or archived: it has no place in the order")
    parent: Any = field_value(s, "parent", a.get("parent") or "-", r.ctx, it) if a.has("parent") else _KEEP
    if a.get("back") is not None:
        back = dict(a.get("back") or {})
        ranks = {task_at(s, ref, r.ctx).n: field_value(s, "rank", v) for ref, v in back.items()}
        moved = _put(r, a, it, ranks, parent)
        return Outcome(f"ok {code} put back" if moved else f"ok {code} no change", "Moved " + code if moved else "")
    if a.get("first"):
        moved = _put(r, a, it, dict(order.first(s, it)), _KEEP)
        return Outcome(f"ok {code} first of {it.pri}" if moved else f"ok {code} no change (first of {it.pri} already)",
                       "Moved " + code if moved else "")
    to = task_at(s, a.get("to", ""), r.ctx)
    if to.n == it.n:
        raise Refused(f"{code} cannot go beside itself")
    if not order.same_line(it, to):
        raise Refused(f"{code} and {s.code(to.n)} are not in one order (now or later, in progress or not, unfinished)")
    if parent is _KEEP:
        parent = to.parent
    if parent is not None:
        parent = field_value(s, "parent", s.code(parent), r.ctx, it)  # never under itself or its own subtask
    after = bool(a.get("after"))
    moved = _put(r, a, it, dict(order.beside(s, it, to, after)), parent)
    where = f"{'after' if after else 'before'} {s.code(to.n)}"
    return Outcome(f"ok {code} {where}" if moved else f"ok {code} no change", "Moved " + code if moved else "")
