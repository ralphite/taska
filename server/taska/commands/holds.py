"""An agent session letting go of a task it holds (T919): `T03 leave`.

{"op": "leave", "ref": "T3"}   its hold on T3 goes (the hold /next gave it, or its mark as the one on it); T3's status
                               stays, and /next gives it to another session (domain.holds.left_by)
"""

from __future__ import annotations

from ..domain import events as ev
from ..domain.rules import task_at
from ..domain.state import ident
from ..domain.vocab import Refused
from .base import Args, Outcome, Run, handles


@handles("leave")
def leave(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    if r.person:
        raise Refused("only an agent session lets go of a task it holds")
    me = ident(r.by, r.session)
    c = s.claims.get(it.n)
    mine = (c and c.who == me) or (it.agent and ident(it.agent.by, it.agent.ses) == me)
    if not mine:
        return Outcome(f"ok {code} no change (you do not hold it)", "")
    r.emit(ev.TaskLeft(n=it.n, by=r.by))
    return Outcome(f"ok {code} left: not yours now, its status stays {it.status}", "")
