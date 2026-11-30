"""Whether /next gives a task, and why not (T915): the one place it is decided. /next (agent_text/work.py), the
watch that wakes an idle session for work nobody is on, and the page's Stuck mark (services/watch.py) all read it,
so a session is never woken for a task /next would not give it, and a task waiting for another is never shown Stuck.

A task is in the queue while it is open or in progress, for now, not a group and not archived. It is not given while
it waits on the user, while subtasks it holds the work of are open (one archived is put away: it holds nothing), while
it waits for other tasks (T857), or while it was left in progress for days with nobody on it (T898). Who holds a
task (services/agents.py holder) is apart: another session's task is skipped by each asker, not by everyone. Pure."""

from __future__ import annotations

from typing import Callable, List, Optional, Tuple

from . import holds, rules
from .model import Task
from .state import ProjectState
from .vocab import CLOSED

# why /next does not give a task: its word in /next ("waiting on the user (skip): T3") comes from agent_text/work.py
YOU, KIDS, AFTER, LEFT = "you", "kids", "after", "left"

Skip = Tuple[str, List[Task]]  # why, and the tasks it is about (the open subtasks, the tasks it waits for)


def in_queue(it: Task) -> bool:
    """The kind of task /next hands out: open or in progress, for now, not a group, archived, merged or deleted."""
    return it.live and not it.archived and not it.group and it.when == "now" and it.status in ("open", "doing")


def working_kids(st: ProjectState, it: Task) -> List[Task]:
    """Its subtasks not finished (at any depth) that hold its work: one archived is put away, and so is all under it."""
    out: List[Task] = []
    todo = [it.n]
    while todo:
        n = todo.pop()
        for k in st.tasks.values():
            if k.parent == n and k.live and not k.archived:
                todo.append(k.n)
                if k.status not in CLOSED:
                    out.append(k)
    return out


def why_not(st: ProjectState, it: Task, held: bool, now: float) -> Optional[Skip]:
    """Why /next does not give a task in the queue (`held`: a session holds it), or None: it is given."""
    if rules.waiting(st, it):
        return YOU, []
    kids = working_kids(st, it)
    if kids:
        return KIDS, kids
    after = rules.waits_for(st, it)
    if after:
        return AFTER, after
    if holds.left(it, now, held):
        return LEFT, []
    return None


def unattended(st: ProjectState, held: Callable[[Task], bool], now: float) -> List[Task]:
    """T898: the tasks in progress that /next would give and no session is on (`held`): shown Stuck. Not one waiting on
    the user, on its subtasks or for another task (it is not idle: it waits)."""
    out = []
    for it in st.live_tasks():
        if it.status != "doing" or not in_queue(it) or held(it):
            continue
        why = why_not(st, it, False, now)
        if why is None or why[0] == LEFT:
            out.append(it)
    return out
