"""Which agent session holds a task (T769, T772, T877), from the projected state alone: the last one /next gave it to or
that wrote to it, while fresh (CLAIM_TTL); past that, while its app says it is still at work on it."""

from __future__ import annotations

from typing import Callable, Dict, List, Mapping, Optional, Tuple

from .model import Doc, Input, Task
from .state import ProjectState, ident
from .text import seconds
from .vocab import CLAIM_TTL

Hold = Tuple[str, float]  # the session ("claude-code · worker") and when it took the task or last wrote on it

# T898 (Yadong r1526): a task in progress nobody is on, unchanged this long, is left for the user to look at (shown
# Stuck); an agent is not sent to it until the user writes on it or changes it
LEFT = 2 * 86400


def left(it: Task, now: float, held: bool) -> bool:
    """Whether the task is in progress, nobody holds it (`held`), and it has not changed in LEFT."""
    return it.status == "doing" and not held and now - seconds(it.t1) > LEFT


def left_by(state: ProjectState, it: Task, who: str, now: float) -> bool:
    """T919: whether the session `who` let go of the task lately (CLAIM_TTL): /next gives it to another session."""
    c = state.left.get(it.n)
    return bool(c and c.who == who and now - c.since < CLAIM_TTL)


def fresh(state: ProjectState, it: Task, now: float) -> Optional[Hold]:
    """The session on the task while its hold is fresh: the latest of its claim and its last change while doing."""
    c = state.claims.get(it.n)
    best = (c.who, c.since) if c and now - c.since < CLAIM_TTL else None
    a = it.agent
    if a and it.status == "doing":
        t = seconds(a.t)
        if now - t < CLAIM_TTL and (not best or t >= best[1]):
            best = (ident(a.by, a.ses), t)
    return best


def kept(state: ProjectState, it: Task, status: Callable[[str], str]) -> Optional[Hold]:
    """T877: a hold past CLAIM_TTL on a task doing stays while its session is at work in its app (`status` of the
    session: busy, also while an agent of its own works on in the background, or waiting on the user) and this is the
    task it took last (of the one holding it and the one that wrote on it last, the latest at work; a word another
    session wrote on it does not take it from the holder still at work). A session that hands the work to its own agent goes quiet on Taska, and another session was
    sent to do the same work."""
    if it.status != "doing":
        return None
    c, a = state.claims.get(it.n), it.agent
    found = ([(c.who, c.since)] if c else []) + ([(ident(a.by, a.ses), seconds(a.t))] if a else [])
    if not found:
        return None
    for who, since in sorted(found, key=lambda x: -x[1]):  # the holder, or one that wrote on it later, at work still
        if status(who) not in ("busy", "waiting"):
            continue
        later = any(n != it.n and x.who == who and x.since > since for n, x in state.claims.items()) or any(
            n != it.n and t.agent and t.status == "doing" and ident(t.agent.by, t.agent.ses) == who
            and seconds(t.agent.t) > since for n, t in state.tasks.items())
        if not later:
            return (who, since)
    return None


def sid_of(who: str, named: Dict[str, str], found: Mapping[str, object], called: Dict[str, float]) -> str:
    """The id its app gave the agent session `who` ("claude-code · worker"), '' when none: by the name it gave (`named`:
    its agent's session names to ids), else (a call with sid= alone is named by its app's title or the id's start, T862)
    by what its app says of each session now (`found`: by id), the one that called most lately (`called`) first."""
    by, _, ses = who.partition(" · ")
    short = lambda name: " ".join(str(name or "").split())[:60]
    return next((v for k, v in named.items() if short(k) == ses), "") or next(
        (sid for sid, s in sorted(found.items(), key=lambda x: -called.get(x[0], 0))
         if getattr(s, "agent", "") == by and ses in (short(getattr(s, "name", "")), sid[:8])), "")


class Given:
    """T888: the inputs /next gave each session, held for it while fresh (CLAIM_TTL), so another session's /next leaves
    them: two sessions woken by one input in the same minute both took it and did the same work. T892: so are the
    documents whose comments it gave a session to answer (three sessions answered one comment on D34)."""

    def __init__(self) -> None:
        self.by_input: Dict[int, Hold] = {}
        self.by_doc: Dict[int, Hold] = {}  # T892: a document whose comments /next gave a session to answer

    def give(self, numbers: List[int], who: str, now: float) -> None:
        for n in numbers:
            self.by_input[n] = (who, now)

    def holder(self, state: ProjectState, inp: Input, task_holder: Callable[[Task], Optional[Hold]],
               now: float) -> Optional[str]:
        """The session an input is for: the one it was given to while fresh, else the one on its task."""
        g = self.by_input.get(inp.number)
        if g and now - g[1] < CLAIM_TTL:
            return g[0]
        it = state.tasks.get(inp.scope) if inp.scope else None
        h = task_holder(it) if it else None
        return h[0] if h else None

    def give_doc(self, d: int, who: str, now: float) -> None:
        self.by_doc[d] = (who, now)

    def doc_holder(self, state: ProjectState, doc: Doc, task_holder: Callable[[Task], Optional[Hold]],
                   now: float) -> Optional[str]:
        """The session a document's comments are for: the one they were given to while fresh, else the one on its task."""
        g = self.by_doc.get(doc.d)
        if g and now - g[1] < CLAIM_TTL:
            return g[0]
        it = state.tasks.get(doc.n) if doc.n else None
        h = task_holder(it) if it else None
        return h[0] if h else None
