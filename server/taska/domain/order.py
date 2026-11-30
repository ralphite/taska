"""The one order of a project's work (T913): where a task stands in the list, and so when agents take it.

- Unfinished tasks fall in four groups, in this order: now and in progress, now, later and in progress, later.
- Within a group, the tasks you placed (rank: dragged, or Do next) keep their order, and the tasks you never placed go
  in by priority, each just before the first placed task that is less urgent (`flat`).
- The list is a tree: a subtask stands under its parent, among its siblings in that same order (`tree`).
- Agents take the work in progress first, then the rest as the tree lists it (`queue`).
- Moving a task beside another (`beside`) numbers its group again, 0, 1, 2...; Do next (`first`) puts it before the
  first task of its group that is no more urgent, and its parents likewise, changing only their own ranks.

The page has the same rules (web/src/model/order.ts), held to the same cases (tools/rule_cases.py).
"""

from __future__ import annotations

from typing import Callable, Dict, Iterable, List, Optional

from .model import Task
from .state import ProjectState
from .vocab import CLOSED

Rank = Callable[[Task], Optional[float]]


def _rank(it: Task) -> Optional[float]:
    return it.rank


def in_order(it: Task) -> bool:
    """A task the list puts in order: unfinished, not merged, deleted or archived."""
    return it.live and not it.archived and it.status not in CLOSED


def bucket(it: Task) -> int:
    """Its group: now and in progress, now, later and in progress, later."""
    return (0 if it.when == "now" else 2) + (0 if it.status == "doing" else 1)


def flat(tasks: Iterable[Task], rank: Rank = _rank) -> List[Task]:
    """The tasks in order, group by group: the placed ones by rank, the others by priority, each just before the first
    placed task that is less urgent."""
    out: List[Task] = []
    every = list(tasks)
    for b in range(4):
        mine = [i for i in every if bucket(i) == b]
        placed = sorted((i for i in mine if rank(i) is not None), key=lambda i: (rank(i), i.n))
        rest = sorted((i for i in mine if rank(i) is None), key=lambda i: (i.pri, i.n))
        k = 0
        for r in placed:
            while k < len(rest) and rest[k].pri < r.pri:
                out.append(rest[k])
                k += 1
            out.append(r)
        out += rest[k:]
    return out


def tree(tasks: Iterable[Task]) -> List[Task]:
    """The tasks as the list draws them: each under its parent (when that is among them), siblings in `flat` order."""
    order = flat(tasks)
    there = {i.n for i in order}
    kids: Dict[Optional[int], List[Task]] = {}
    for i in order:
        kids.setdefault(i.parent if i.parent in there else None, []).append(i)
    out: List[Task] = []
    todo = list(reversed(kids.get(None, [])))
    while todo:
        i = todo.pop()
        out.append(i)
        todo += reversed(kids.get(i.n, []))
    return out


def queue(st: ProjectState, work: Iterable[Task]) -> List[Task]:
    """The order agents take `work`: in progress first, then as the list shows the project's tree."""
    at = {i.n: k for k, i in enumerate(tree(i for i in st.live_tasks() if in_order(i)))}
    return sorted(work, key=lambda i: (i.status != "doing", at.get(i.n, len(at)), i.n))


def same_line(a: Task, b: Task) -> bool:
    """Two tasks that can be put before or after each other: both in order, in one group."""
    return in_order(a) and in_order(b) and bucket(a) == bucket(b)


def beside(st: ProjectState, it: Task, to: Task, after: bool) -> Dict[int, float]:
    """The ranks that put `it` just before (or after) `to` in their group, numbered 0, 1, 2...: those that change."""
    group = flat(i for i in st.live_tasks() if i.n != it.n and same_line(i, to))
    group.insert(group.index(to) + (1 if after else 0), it)
    return {i.n: float(k) for k, i in enumerate(group) if i.rank != float(k)}


def first(st: ProjectState, it: Task) -> Dict[int, float]:
    """Do next: the ranks that put `it` before the first task of its group that is no more urgent, and each of its
    parents before the first of theirs, so the list and the agents reach it first among its priority. Mostly only their own
    ranks change; one less urgent than tasks never placed before that spot numbers its group again."""
    chain: List[Task] = []
    up: Optional[Task] = it
    while up is not None and up.n not in [c.n for c in chain]:
        chain.insert(0, up)
        up = st.tasks.get(up.parent) if up.parent is not None else None
    ranks: Dict[int, float] = {}
    rank: Rank = lambda i: ranks.get(i.n, i.rank)
    for x in chain:
        if not in_order(x):
            continue
        group = flat((i for i in st.live_tasks() if i.n != x.n and same_line(i, x)), rank)
        j = next((k for k, i in enumerate(group) if i.pri >= it.pri), len(group))
        here = flat([*group, x], rank)
        if here.index(x) == j:
            continue  # first already
        a = next((rank(i) for i in reversed(group[:j]) if rank(i) is not None), None)
        b = next((rank(i) for i in group[j:] if rank(i) is not None), None)
        ranks[x.n] = (a + b) / 2 if a is not None and b is not None else a + 1 if a is not None else b - 1 if b is not None else 0.0
        if flat([*group, x], rank).index(x) != j:  # less urgent than tasks never placed there: the group is numbered
            group.insert(j, x)
            ranks.update({i.n: float(k) for k, i in enumerate(group)})
    return {n: r for n, r in ranks.items() if st.tasks[n].rank != r}
