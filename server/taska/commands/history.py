"""Commands that put things back (T939, D169): a changeset reverted, or a task with its subtasks or a document brought
back to how it was before a changeset. Both are a changeset of their own, so a revert can be reverted too."""

from __future__ import annotations

from ..domain import revert as rv
from ..domain.rules import task_at
from ..domain.vocab import Refused
from .base import Args, Outcome, Run, handles


def _cs(a: Args) -> int:
    word = str(a.get("cs") or "").strip().upper().lstrip("C")
    if not word.isdigit():
        raise Refused("name a changeset like C14842: `curl -s BASE/changes` lists them")
    return int(word)


def _apply(r: Run, p: rv.Plan, head: str) -> Outcome:
    if not p.events:
        why = f": left as is: {'; '.join(p.kept)}" if p.kept else ""
        raise Refused(f"{head}: nothing to put back{why}")
    for e in p.events:
        r.emit(e)
    kept = f"; left as is: {'; '.join(p.kept)}" if p.kept else ""
    return Outcome(f"ok {head}: {', '.join(p.back)}{kept}", f"Reverted {head}")


@handles("cs-revert")
def revert_changeset(r: Run, a: Args) -> Outcome:
    """What a changeset changed goes back, where it is still as it left it."""
    cs = _cs(a)
    wanted, kept = rv.changeset(r.state, cs)
    return _apply(r, rv.plan(r.state, wanted, kept, r.by, r.session or None), f"C{cs} reverted")


@handles("back-to")
def back_to(r: Run, a: Args) -> Outcome:
    """A task with its subtasks, or a document, as it was before a changeset."""
    cs = _cs(a)
    s = r.state
    if a.get("d"):
        d = s.docs.get(int(str(a.get("d")).lstrip("Dd") or 0))
        if not d:
            raise Refused(f"no document D{a.get('d')}")
        if d.kind == "rules":
            raise Refused("the rules have versions of their own: restore one of them on the rules' page")
        wanted, kept = rv.to_before(s, cs, set(), {d.d}, r.by)
        head = f"D{d.d} back to before C{cs}"
    else:
        it = task_at(s, a.get("ref", ""), r.ctx)
        wanted, kept = rv.to_before(s, cs, rv.subtree(s, it.n, cs), set(), r.by)
        head = f"{s.code(it.n)} back to before C{cs}"
    return _apply(r, rv.plan(s, wanted, kept, r.by, r.session or None), head)
