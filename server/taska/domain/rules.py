"""Taska's judgements about a project, as pure functions of its state: what waits on the user, who spoke last, what
an agent should handle, how tasks are ordered, how references are read.

The page, the agent answers and the projects' counts all read these, so they agree.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Callable, Dict, Iterable, List, Optional, Set, Tuple

from . import events as ev, input_states
from .markdown import blocks as md_blocks, block_key
from .model import Comment, Doc, Input, Task, Message
from .state import ProjectState
from .vocab import CLOSED, DOC_KEY, NOTES, OLD_LETTERS, PEOPLE, USER_KINDS, Refused

Held = Callable[[Input], bool]


def user_word(x: Message) -> bool:
    """A message that is the user's own words: what they wrote there, or what the organizer filed there from one of
    their inputs (often as a decision). Any of them answers an open question. The organizer's own notes are not."""
    return x.by == "you" or (x.by == "org" and x.kind in USER_KINDS and bool(x.src))


def open_asks(state: ProjectState, it: Task) -> List[Message]:
    """The questions (asks) an agent posted that the user has not answered yet, in order: the latest, and the ones
    asked in a row with it (T749). Whatever the user says after a question answers it, and so does a comment of theirs
    on one of the task's documents; an answer that names its questions (`of`) answers those, the others still wait."""
    said = [c.t for d in state.docs.values() if d.n == it.n and not d.deleted for c in d.comments if c.by == "you"]
    answered: Set[int] = set()
    out: List[Message] = []
    for x in reversed(it.thread):
        if user_word(x) and x.of:
            answered.update(x.of)
        elif user_word(x) or x.kind == "withdraw":
            break
        elif x.kind == "ask":
            if any(t > x.t for t in said):
                break
            if x.id not in answered:
                out.append(x)
        elif out or answered:  # anything else ends the questions in a row
            break
    return out[::-1]


def waiting(state: ProjectState, it: Task) -> Optional[Message]:
    """The latest open question an agent posted that the user has not answered yet (see open_asks)."""
    asks = open_asks(state, it)
    return asks[-1] if asks else None


def in_progress(it: Task) -> bool:
    """An agent is working on it now (T606, r942): in progress. One that asked the user is not."""
    return it.status == "doing"


def replied(it: Task) -> bool:
    """The user wrote after an agent's last word on this task: an agent should pick it up."""
    user = False
    for x in reversed(it.thread):
        if user_word(x):
            user = True
        elif x.by not in NOTES:  # the organizer's own notes, and Taska's, are neither side's word
            return user
    return False


def talked(state: ProjectState, it: Task) -> bool:
    """For the page: replied, counting comments on the task's documents as words on the task, the user's or an
    agent's, in time with its messages. An agent making the task is its first word."""
    said: List[Tuple[str, int, bool]] = []  # (when, order, the user's)
    if it.by not in (None, "you") and it.t0:
        said.append((it.t0, -1, False))
    for i, x in enumerate(it.thread):
        if user_word(x) or x.by not in NOTES:
            said.append((x.t, i, user_word(x)))
    for d in state.docs.values():
        if d.n == it.n and not d.deleted:
            for c in d.comments:
                if c.t and c.by != "org":
                    said.append((c.t, len(it.thread), c.by == "you"))
    user = False
    for _, _, mine in sorted(said, reverse=True):
        if mine:
            user = True
        else:
            return user
    return False


def needs_you(state: ProjectState, it: Task) -> bool:
    """On the user's list of what needs them, exactly while a form waits on them (T646): an agent's question to
    answer, a proposal to approve or decline, finished work to accept or send back, the last two until the user
    replies there; on a task not finished, archived, merged or deleted. The page's same rule, with the states of
    what a task needs from you and what each place shows of them, is web/src/model/needStates.ts (T728 #3)."""
    return need_kind(state, it) is not None


def need_kind(state: ProjectState, it: Task) -> Optional[str]:
    """What `it` waits on you for (needs_you, T914: Home's list and the counts read it here): the kind of the question
    waiting, or "proposed" / "review" not replied on; None: nothing."""
    if not it.live or it.archived or it.status in CLOSED:
        return None
    w = waiting(state, it)
    if w:
        return w.kind
    return it.status if it.status in ("proposed", "review") and not talked(state, it) else None


def came_of(state: ProjectState, inp: Input) -> bool:
    """Something came of an input (T901, Yadong r1529): a task made or changed from it, or a word from an agent on the
    task it was said on, after it. An agent acks only an input something came of, so "Handled" never stands for no
    reply; the user and the organizer ack as they like."""
    if any(n != inp.scope for n in inp.touched):
        return True
    for n in dict.fromkeys(inp.touched + ([inp.scope] if inp.scope is not None else [])):
        it = state.tasks.get(n)
        if not it:
            continue
        th = it.thread
        at = next((i for i, x in enumerate(th) if x.src == inp.id and x.by == inp.by), None)
        if at is not None and any(not user_word(x) and x.by not in NOTES for x in th[at + 1:]):
            return True
        if any(x.src == inp.id and not user_word(x) and x.by not in NOTES for x in th):
            return True
    return False


def pending(state: ProjectState) -> List[Input]:
    """Inputs not handled yet. A cancelled recording kept in the inputs (T627) is no one's work until it is sent."""
    return [i for i in state.inputs.values() if not i.acked and not i.deleted and i.kind != "cancelled"]


def for_agent(state: ProjectState, organizer_on: bool, held: Held) -> List[Input]:
    """Inputs a coding agent should handle (input_states.FOR_AGENTS: the organizer, when on, sees them first; an undone
    filing waits until the user asks again; an input waiting for its voice note's words waits)."""
    return [i for i in pending(state) if input_states.state_of(i, organizer_on, ()) in input_states.FOR_AGENTS
            and not held(i)]


def by_number(inputs: Iterable[Input]) -> List[Input]:
    return sorted(inputs, key=lambda i: i.number)


def by_priority(tasks: Iterable[Task]) -> List[Task]:
    """Now before later, then P0 to P3, then oldest first."""
    return sorted(tasks, key=lambda i: (i.when != "now", i.pri, i.n))


def open_kids(state: ProjectState, it: Task) -> List[Task]:
    """Subtasks not finished yet, at any depth: a parent is done when they are."""
    out: List[Task] = []
    todo = [it.n]
    while todo:
        n = todo.pop()
        for k in state.tasks.values():
            if k.parent == n and k.live:
                todo.append(k.n)
                if k.status not in CLOSED:
                    out.append(k)
    return out


def waits_for(state: ProjectState, it: Task) -> List[Task]:
    """The tasks it waits for that are not done yet (T857), a merged one followed to what it went into: while there are
    any, /next does not give it. One done by its agent and waiting for the user's acceptance (review) is done for this
    (T872, Yadong r1477: the work goes on in order; acceptance does not hold it up)."""
    out: List[Task] = []
    for n in it.after:
        w = state.tasks.get(n)
        while w and w.merged_into:
            w = state.tasks.get(w.merged_into)
        if w and not w.deleted and w.status not in CLOSED and w.status != "review" and w not in out:
            out.append(w)
    return out


def holds_up(state: ProjectState, it: Task) -> List[Task]:
    """The unfinished tasks that wait for it (T857)."""
    return [k for k in state.live_tasks() if it.n in k.after and k.status not in CLOSED]


def descendants(state: ProjectState, n: int) -> List[Task]:
    """Every subtask under a task, at any depth."""
    out: List[Task] = []
    todo = [n]
    while todo:
        m = todo.pop()
        for k in state.tasks.values():
            if k.parent == m and k.live:
                out.append(k)
                todo.append(k.n)
    return out


# ----------------------------------------------------------------------------- references


@dataclass
class RefContext:
    """What a run of commands shares: `$` is the task the last `new` made."""

    src: Optional[str] = None
    keep: bool = False
    last: Optional[int] = None


_TASK_REF = re.compile(r"([A-Za-z]?)0*(\d+)")


def task_at(state: ProjectState, ref: object, ctx: Optional[RefContext] = None, follow: bool = True) -> Task:
    """The task a reference names (B03, b3, 3, $); a merged task leads to the one it went into."""
    s = str(ref).strip()
    if s == "$":
        if not ctx or not ctx.last:
            raise Refused("$ is empty: no task created earlier in this request")
        s = str(ctx.last)
    m = _TASK_REF.fullmatch(s)
    if not m or (m.group(1) and m.group(1).upper() not in OLD_LETTERS):
        raise Refused(f"bad task ref '{s}'")
    it = state.tasks.get(int(m.group(2)))
    if not it:
        raise Refused(f"{s} not found")
    while follow and it.merged_into:
        it = state.tasks[it.merged_into]
    return it


def doc_at(state: ProjectState, ref: object) -> Doc:
    m = re.fullmatch(r"[Dd]?(\d+)", str(ref).strip())
    d = state.docs.get(int(m.group(1))) if m else None
    if not d:
        raise Refused(f"no document {ref}")
    return d


# ----------------------------------------------------------------------------- documents


@dataclass
class DocBlock:
    """A paragraph (or a part of a web page commented on) with its comments."""

    key: str
    kind: str
    text: str
    comments: List[Comment] = field(default_factory=list)


@dataclass
class Detached:
    """Comments whose paragraph was rewritten or removed."""

    key: str
    quote: str
    comments: List[Comment] = field(default_factory=list)


def detached_threads(d: Doc) -> List[Tuple[str, int, str]]:
    """Each thread whose paragraph was rewritten or removed, in order: its paragraph's key, the thread, its quote.
    ¶x1 is the first (T837): so a reply goes into it."""
    return [(t.key, th, t.quote) for t in doc_view(d)[1] for th in dict.fromkeys(c.th for c in t.comments)]


def doc_view(d: Doc) -> Tuple[List[DocBlock], List[Detached]]:
    """The document's blocks with their comments; comments whose paragraph changed come back detached. A web page
    has no paragraphs: each part commented on is a block of its own."""
    out: List[DocBlock] = []
    keys: Set[str] = set()
    if d.is_page:
        for c in d.comments:
            if c.key == DOC_KEY:
                continue
            if c.key not in keys:
                keys.add(c.key)
                out.append(DocBlock(key=c.key, kind="html", text=c.quote))
            next(b for b in out if b.key == c.key).comments.append(c)
        return out, []
    for kind, text in md_blocks(d.md):
        key = block_key(text)
        first = key not in keys
        keys.add(key)
        out.append(DocBlock(key=key, kind=kind, text=text, comments=[c for c in d.comments if c.key == key] if first else []))
    detached: Dict[str, Detached] = {}
    for c in d.comments:
        if c.key not in keys and c.key != DOC_KEY and not is_proposal_key(c.key):
            detached.setdefault(c.key, Detached(key=c.key, quote=c.quote)).comments.append(c)
    return out, list(detached.values())


def is_proposal_key(key: str) -> bool:
    """The thread on a proposed change to the rules (T693) is keyed "p<its number>"; a paragraph's key is hex."""
    return key[:1] == "p" and key[1:].isdigit()


def proposal_comments(d: Doc, pid: int) -> List[Comment]:
    return [c for c in d.comments if c.key == f"p{pid}"]


def doc_whole(d: Doc) -> List[Comment]:
    """The comments on the document as a whole."""
    return [c for c in d.comments if c.key == DOC_KEY]


def doc_unanswered(d: Doc) -> int:
    """Threads whose last word is the user's and that are not resolved: an agent should answer them."""
    last: Dict[str, str] = {}
    for c in d.comments:
        if not is_proposal_key(c.key):  # a proposal's thread is its agent's (T693)
            last[f"{c.key}#{c.th}"] = c.by
    return sum(1 for k, by in last.items() if by == "you" and k not in d.resolved)


# ----------------------------------------------------------------------------- what a change is about


def touches(state: ProjectState, e: ev.Event) -> List[int]:
    """The tasks an event changes or adds to: a change, a message, a reply, a subtask, a document, a comment."""
    out = list(e.tasks_touched())
    if isinstance(e, (ev.CommentAdded, ev.CommentEdited, ev.CommentDeleted, ev.CommentRestored, ev.ThreadResolved,
                      ev.DocDeleted, ev.DocMoved, ev.CommentMoved)) and e.d in state.docs and state.docs[e.d].n:
        out.append(state.docs[e.d].n)
    return out


def touched_since(state: ProjectState, n: int, seq: int) -> bool:
    return any(n in touches(state, e) for e in state.events[seq:])


def agent_hands(state: ProjectState) -> Set[int]:
    """Tasks an agent changed, wrote on, or added a subtask, document or comment to (making a task is not working
    on it)."""
    hands: Set[int] = set()
    for e in state.events:
        if e.by and e.by not in PEOPLE:
            made = e.n if isinstance(e, ev.TaskAdded) else None
            hands.update(m for m in touches(state, e) if m != made)
    return hands


def queue_order(tasks: List[Task]) -> List[Task]:
    """The order agents take the work: in progress first; then the user's own order comes before priority: what
    they dragged or put next keeps its place (rank), and what they never placed goes in by priority, each just before
    the first task of their order that has a lower priority."""
    out: List[Task] = []
    for doing in (True, False):
        mine = [i for i in tasks if (i.status == "doing") == doing]
        ranked = sorted((i for i in mine if i.rank is not None), key=lambda i: (i.rank, i.n))
        rest = sorted((i for i in mine if i.rank is None), key=lambda i: (i.pri, i.n))
        k = 0
        for r in ranked:
            while k < len(rest) and rest[k].pri < r.pri:
                out.append(rest[k])
                k += 1
            out.append(r)
        out += rest[k:]
    return out
