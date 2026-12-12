"""Commands that put things back (T939, D169): a changeset reverted, or a task with its subtasks or a document brought
back to how it was before a changeset. Both are a changeset of their own, so a revert can be reverted too."""

from __future__ import annotations

from typing import Any, Dict, List

from ..domain import events as ev, guard, revert as rv
from ..domain.rules import RefContext, task_at
from ..domain.vocab import TASKA, TITLE_MAX, Refused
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


def hold(r: Run, commands: List[Dict[str, Any]], lines: List[str], why: str) -> List[str]:
    """An agent's changeset too big to write by itself (domain.guard): kept on a proposed task that asks the user to
    approve it, nothing else written. -> the answer's lines."""
    s = r.state
    n = s.max_n + 1
    did = "\n".join(f"- {x[3:] if x.startswith('ok ') else x}" for x in lines)
    body = (f"An agent's change, held for your approval (T939): {why}. Approve it and all of it is applied at once; "
            f"drop it and nothing changes.\n\nWhat it does:\n{did}")
    r.emit(ev.TaskAdded(n=n, by=r.by, title=_short(f"Approve a change that {why.removeprefix('it ')}"),
                        status="proposed", body_text=body))
    r.emit(ev.ChangesHeld(n=n, commands=commands, why=why, by=r.by))
    code = s.code(n)
    return [f"held: {why}, so the user approves it first; nothing is written until then. {code} asks for it: once "
            f"they approve {code}, all of this call is applied as yours. Do not send it again."]


def apply_held(r: Run, n: int) -> str:
    """The user approved a held changeset: its commands run as its agent's, in this changeset. -> a note."""
    from .run import run_one  # run imports this module

    s = r.state
    h = s.held[n]
    code = s.code(n)
    who = Run(project=r.project, by=h.by, ctx=RefContext(), session=h.ses or "")
    done: List[str] = []
    for c in h.commands:
        try:
            done.append(run_one(who, c).line)
        except Refused as ex:
            raise Refused(f"{code}: its change cannot be applied as it is any more ({ex}): drop {code} and ask the "
                          "agent again") from ex
    wrong = guard.problems(s, who.made)
    if wrong:
        raise Refused(f"{code}: its change cannot be applied as it is any more ({'; '.join(wrong)}): drop {code} and "
                      "ask the agent again")
    r.emit(ev.FieldsSet(n=n, by=r.by, f={"status": "done"}, was={"status": s.tasks[n].status}))
    r.emit(ev.MessagePosted(n=n, by=TASKA, kind="progress",
                            text="Applied:\n" + "\n".join(f"- {x[3:] if x.startswith('ok ') else x}" for x in done)))
    return f" (approved: its held change is applied: {len(done)} commands)"


def _short(title: str) -> str:
    """A title that fits, cut between words."""
    if len(title) <= TITLE_MAX:
        return title
    return title[:TITLE_MAX - 1].rsplit(" ", 1)[0].rstrip(",") + "…"
