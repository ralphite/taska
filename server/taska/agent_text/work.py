"""/next: what an agent should do now. New inputs first (not those another session was given or is on the task of,
T888), then a document's unanswered comments (not a document's another session was given or is on the task of,
T892), then the tasks the user replied on while an agent is working on them (held for the session it is given to, as
a queue task is: T909, two sessions were both given one reply and each did the work)
(in progress), then what another session wrote for it, then the queue (in progress first, then as the list orders the project's tree: domain/order), skipping what another session
holds and what was left in progress for days with nobody on it (T898: the user looks at it first). Any other task the user replied on (open, proposed, a question answered) waits its turn by priority (T606,
Yadong's choice): it comes before the queue's next task only when that one is not in progress and is no more
urgent."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Callable, List, Optional, Set, Tuple

from ..domain import dispatch, history, holds, order, rules
from ..domain.model import Doc, Input, Task, Message
from ..domain.state import ident
from ..domain.vocab import CLOSED
from .render import held_line, Reading, card, doc_text, input_card, proposal_text, proposals_for, rules_head

Holder = Callable[[Task], Optional[Tuple[str, float]]]
Calls = Callable[[], List[Tuple[Task, Message, bool]]]


# T762: the Antigravity session's waker, started (or left running) before each turn ends; it wakes the session
ANTIGRAVITY_WAKER = 'curl -s "BASE/waker" | sh -s "$ANTIGRAVITY_CONVERSATION_ID"'

@dataclass
class Work:
    text: str
    has_work: bool
    given: Optional[int] = None  # the task whose card it holds
    claim: Optional[Tuple[int, str]] = None  # (task, session): the task it takes (from the queue, or replied on, T909)
    replied: bool = False  # given as "resume: the user replied": new work even on a task it already holds (T909)
    stop: Optional[Tuple[int, int]] = None  # (task, the change): told to stop it (T816)
    inputs: List[int] = field(default_factory=list)  # the inputs it gives: held for this session (T888)
    doc: Optional[int] = None  # the document whose comments it gives: held for this session (T892)


@dataclass
class Asker:
    """Who asks: the agent and its session (None for the page), and how to find holds and calls for it."""

    who: Optional[str] = None
    session: str = ""
    holder: Holder = field(default=lambda it: None)
    calls: Calls = field(default=lambda: [])
    told: Callable[[int], bool] = field(default=lambda seq: False)  # was it told of this change already
    input_holder: Callable[[Input], Optional[str]] = field(default=lambda r: None)  # the session an input is for (T888)
    doc_holder: Callable[[Doc], Optional[str]] = field(default=lambda d: None)  # whose a document's comments are (T892)


def _q(s: str) -> str:
    """s for a URL's query (as urllib.parse.quote; this layer does no I/O, so not urllib)."""
    keep = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    return "".join(chr(b) if chr(b) in keep else f"%{b:02X}" for b in s.encode("utf-8"))


def _stop(st, asker: Asker) -> Optional[Tuple[int, int]]:
    """The first task closed under this agent session that it was not told of: the one on it, or any when no one
    was heard on it."""
    if not asker.who:
        return None
    me = ident(asker.who, asker.session)
    for n, seq in history.to_stop(st, time.time()):
        a = st.tasks[n].agent
        if not asker.told(seq) and (not a or ident(a.by, a.ses) == me):
            return n, seq
    return None


@dataclass
class Choice:
    """Which task an asker is given (T915: /next, and the page's mark on the task an idle agent takes next)."""

    back: Optional[Task]  # in progress, the user replied on it: resumed first
    fresh: Optional[Task]  # another the user replied on: before the queue's next when that is no more urgent
    queue: List[Task]  # given in this order (domain.order), what another session is on left out
    lines: List[str]  # why the others are skipped, a line each, as /next says it

    def first(self) -> Optional[Task]:
        if self.back:
            return self.back
        if self.fresh and (not self.queue or (self.queue[0].status != "doing" and self.fresh.pri <= self.queue[0].pri)):
            return self.fresh
        return self.queue[0] if self.queue else None


def choose(st, live: List[Task], talking: Set[int], holder: Holder, me: Optional[str], now: float) -> Choice:
    """The tasks of `live` (open, not archived, by priority) as /next weighs them for the session `me` (None: anyone's;
    "": no one's, so whatever a session holds is another's): the user's replies first, then the queue, each task given
    or not as domain.dispatch says (T915), what another session holds skipped. `talking`: tasks whose voice note is
    being transcribed (they come next)."""
    gone = [i for i in live if me and holds.left_by(st, i, me, now)]  # T919: it let go of these
    live = [i for i in live if i.n not in talking and i not in gone]
    replied = [i for i in live if rules.replied(i)]
    theirs = (lambda i: bool((h := holder(i)) and h[0] != me)) if me is not None else (lambda i: False)
    others = [i for i in replied if theirs(i)]  # T885: the user's reply on a task another session is on is its
    replied = [i for i in replied if i not in others]
    back = min((i for i in replied if rules.in_progress(i)), key=lambda i: i.t1, default=None)
    fresh = min((i for i in replied if not rules.in_progress(i)), key=lambda i: (i.pri, i.t1), default=None)
    why = {i.n: dispatch.why_not(st, i, holder(i) is not None, now) for i in live if dispatch.in_queue(i)}
    skipped = lambda kind: [(st.tasks[n], w[1]) for n, w in why.items() if w and w[0] == kind]  # noqa: E731
    lines: List[str] = []
    blocked = skipped(dispatch.AFTER)
    if blocked:  # waiting for other tasks (T857): given once they are finished
        lines.append("blocked (skip): " + ", ".join(f"{st.code(i.n)} ← {' '.join(st.code(w.n) for w in ws)}" for i, ws in blocked))
    later = [(i, ks) for i, ks in skipped(dispatch.KIDS) if all(k.when == "later" for k in ks)]
    if later:  # its work is in subtasks put off to Later: nobody is given it until one comes back or it is done
        lines.append("its subtasks are in Later (skip): " + ", ".join(f"{st.code(i.n)} ← {' '.join(st.code(k.n) for k in ks)}" for i, ks in later))
    left = [i for i, _ in skipped(dispatch.LEFT)]
    if left:  # T898 (r1526): in progress for days with nobody on it: the user looks at it first
        lines.append("stuck, the user decides (skip): " + " ".join(st.code(i.n) for i in left))
    queue = order.queue(st, [i for i in live if i.n in why and why[i.n] is None])
    others += [i for i in queue if theirs(i) and i not in others]
    queue = [i for i in queue if i not in others]
    if others:
        lines.append("others are on (skip): " + " ".join(f"{st.code(i.n)} ({held_line(st, i, holder(i) or ('', now))})" for i in others))
    if gone:
        lines.append("you left (skip): " + " ".join(st.code(i.n) for i in gone))
    return Choice(back, fresh, queue, lines)


def _live(st) -> List[Task]:
    """The tasks /next weighs: not finished, archived, merged or deleted, by priority."""
    return rules.by_priority(i for i in st.live_tasks() if i.status not in CLOSED and not i.archived)


def _talking(rd: Reading) -> Set[int]:
    """The tasks a voice note of the user's is on while its words are worked out: they come next."""
    return {n for r in rd.state.inputs.values() if rd.held(r) for n in [r.scope, *r.touched] if n}


def next_task(rd: Reading) -> Optional[int]:
    """The task a session on nothing would be given next, as /next chooses (T915: the page marks it); what a session
    holds is another's."""
    it = choose(rd.state, _live(rd.state), _talking(rd), rd.holder, "", time.time()).first()
    return it.n if it else None


def next_work(rd: Reading, project_name: str, gone: bool, asker: Asker) -> Work:
    st = rd.state
    if gone:
        return Work(f"Project {project_name} was deleted: there is no work here. The user can restore it in Taska "
                    "(Settings › Projects).\n", False)
    out = ["Keep working without stopping. After each task, write back, then GET /next again."]
    if st.rules and st.rules.md.strip():
        out.append(rules_head(st) + " and follow the parts that apply.")
    live = _live(st)
    talking = _talking(rd)
    for label, rows in (
            # answered in part (T749): what was answered is the agent's to pick up, the rest still waits
            ("waiting on the user (skip)", [i for i in live if rules.waiting(i) and not rules.replied(i)]),
            ("proposed, the user has not approved yet (skip)", [i for i in live if i.status == "proposed" and not rules.replied(i)]),
            ("in review, the user accepts them (skip)", [i for i in live if i.status == "review" and not rules.replied(i)]),
            ("the user's voice note on it is being transcribed (skip, it comes next)", [i for i in live if i.n in talking])):
        if rows:
            out.append(f"{label}: " + " ".join(st.code(i.n) for i in rows))
    head = "\n".join(out)
    inbox = rules.for_agent(st, rd.organizer_on, rd.held)
    me = ident(asker.who, asker.session) if asker.who else None
    theirs: List[Tuple[Input, str]] = []
    if me:  # T888: an input given to another session, or on a task another session is on, is that session's
        theirs = [(r, h) for r in inbox for h in [asker.input_holder(r)] if h and h != me]
        inbox = [r for r in inbox if all(r is not x for x, _ in theirs)]
        if theirs:
            out.append("inputs others are on (skip): "
                       + " ".join(f"{r.id} ({h})" for r, h in sorted(theirs, key=lambda x: x[0].number)))
            head = "\n".join(out)
    if inbox:
        inbox = rules.by_number(inbox)
        cards = "".join(input_card(rd, i) + "\n" for i in inbox)
        return Work(f"{head}\nfirst handle the inbox ({len(inbox)}):\n{cards}", True, inputs=[i.number for i in inbox])
    stop = _stop(st, asker)
    if stop:  # you closed what it was doing: at once, before anything else (T816)
        it = st.tasks[stop[0]]
        how = "marked it won't do" if it.status == "dropped" else "closed it"
        return Work(f"{head}\nstop {st.code(it.n)}: the user {how} while you were on it. Stop working on it now (a "
                    f"worker you gave it to as well), and say on it in one line what you leave: `{st.code(it.n)} say ...`\n"
                    + card(rd, it), True, stop=stop)
    docs = [d for d in st.docs.values() if rules.doc_unanswered(d) and not d.deleted and (d.is_rules or (
            st.tasks.get(d.n) and not st.tasks[d.n].merged_into and not st.tasks[d.n].deleted))]
    if me:  # T892: a document's comments given to another session, or on a task another session is on, are its
        held = [(d, h) for d in docs for h in [asker.doc_holder(d)] if h and h != me]
        docs = [d for d in docs if all(d is not x for x, _ in held)]
        if held:
            out.append("comments others are answering (skip): " + " ".join(f"D{d.d} ({h})" for d, h in sorted(held, key=lambda x: x[0].d)))
            head = "\n".join(out)
    if docs:
        d = min(docs, key=lambda d: d.t1)
        return Work(f"{head}\nanswer the user's comments on D{d.d} (GET /D{d.d}):\n" + doc_text(rd, d), True, doc=d.d)
    mine = proposals_for(st, asker.who) if asker.who else []
    if mine:  # the user wrote on its proposed change to the rules, or it was sent back to write again (T693)
        return Work(f"{head}\n" + proposal_text(st, mine[0]), True)
    live = [i for i in live if all(r.scope != i.n for r, _ in theirs)]  # T888: the task of another's input is its too
    c = choose(st, live, talking, asker.holder, me, time.time())
    if c.lines:
        out += c.lines
        head = "\n".join(out)
    if c.back:
        it = c.back
        return Work(f"{head}\nresume {st.code(it.n)}: the user replied\n" + card(rd, it), True, given=it.n,
                    claim=(it.n, me) if me else None, replied=True)
    calls = asker.calls() if asker.who else []
    if calls:  # another agent or session wrote to this one, or on the task it is on
        it, x, to_me = calls[0]
        what = "wrote to you" if to_me else "wrote on it (you are on it)"
        return Work(f"{head}\nresume {st.code(it.n)}: {ident(x.by, x.ses)} {what} (#{x.id})\n" + card(rd, it), True,
                    given=it.n)
    if c.first() is c.fresh and c.fresh:
        it = c.fresh
        return Work(f"{head}\nresume {st.code(it.n)}: the user replied\n" + card(rd, it), True, given=it.n,
                    claim=(it.n, me) if me else None, replied=True)
    if c.queue:
        it = c.queue[0]
        waited = f": {' '.join(st.code(n) for n in it.after)} it waited for {'is' if len(it.after) == 1 else 'are'} done" if it.after else ""
        return Work(f"{head}\nnext {st.code(it.n)}{waited} ({len(c.queue)} in queue: in progress first, then the list's order)\n"
                    + card(rd, it), True, given=it.n, claim=(it.n, me) if me else None)
    end = "nothing to do now. End your turn (Claude Code: with the background wait from /agent running; never wait, poll or set a timer in the foreground)."
    if asker.who and asker.who.startswith("claude"):
        # the command itself, so a session that read the guide long ago keeps listening without spending tokens (T633)
        # quoted (T880: a session named "Taska project T875" gave a command curl refused, so the session never waited)
        who = _q(asker.who) + (f"&session={_q(asker.session)}" if asker.session else "")
        end += ("\nClaude Code: before ending the turn, start Taska's wait with Bash run_in_background, as it is (it costs "
                "no tokens; it ends on any work for you, and that wakes you; never write your own loop, T869):\n"
                f"  curl -s \"BASE/listen?by={who}\" | sh")
    elif asker.who == "antigravity":  # T762: Taska's waker wakes the session with a message when there is work
        end += ("\nAntigravity: before ending the turn, run this (it returns at once: it starts Taska's waker for this "
                "session when none runs, which costs no tokens and wakes you with a message when there is work):\n  "
                + ANTIGRAVITY_WAKER)
    return Work(f"{head}\n{end}\n", False)
