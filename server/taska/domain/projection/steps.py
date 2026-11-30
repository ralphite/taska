"""The bookkeeping that several kinds of change share: posting to a task's talk, linking an input to what it
became, noting what an agent did, showing an edit."""

from __future__ import annotations

from typing import List, Optional

from .. import events as ev
from ..asks import settle
from ..model import AgentMark, FileRef, Input, Task, Message, OrgNote
from ..state import ProjectState, ident
from ..text import edit_note, seconds
from ..vocab import CLAIM_TTL, PEOPLE, TASKA


def post(state: ProjectState, it: Task, e: ev.Event, kind: str, text: str, src: Optional[str],
          files: Optional[List[FileRef]] = None) -> None:
    """A message on the task's talk, written by this change: an ask with its forms, a withdraw with the asks it takes
    back, your answer with what it answers (T910); the task's asks settled after it."""
    said = isinstance(e, ev.MessagePosted)
    to = list(e.to) if said else []
    it.thread.append(Message(id=e.seq, by=e.by, kind=kind, text=text, t=e.t, src=src, files=list(files or []),
                             ses=e.ses, to=to or None, form=list(e.form) if said else [],
                             withdraws=list(e.of) if said else [],
                             answers=list(e.answers) if isinstance(e, ev.InputAdded) else [],
                             note=e.note if isinstance(e, ev.InputAdded) else ""))
    it.t1 = e.t
    if to:
        state.addressed_tasks.add(it.n)
    settle(it)


def message_of(x: ev.MessagePosted, kind: Optional[str] = None, text: Optional[str] = None) -> Message:
    """A message as its change wrote it (put back in its talk: a filing redone)."""
    return Message(id=x.seq, by=x.by, kind=kind or x.kind, text=x.text if text is None else text, t=x.t, src=x.src,
                   files=list(x.files), ses=x.ses, form=list(x.form), withdraws=list(x.of))


def link(state: ProjectState, n: Optional[int], rid: Optional[str], handled: bool = True) -> None:
    """The task and the input it came from know each other; `handled` marks the input done with."""
    it = state.tasks.get(n) if n is not None else None
    inp = state.inputs.get(rid) if rid else None
    if it and rid and rid not in it.srcs:
        it.srcs.append(rid)
    if inp:
        if n not in inp.touched:
            inp.touched.append(n)  # type: ignore[arg-type]
        if handled:
            inp.acked = True


def note_agent(state: ProjectState, e: ev.Event) -> None:
    """Who works on a task: an agent's change or message there (another session's message leaves the work with
    the session on it); its first change or word on each task, per session."""
    if not e.by or e.by in PEOPLE or not isinstance(e, (ev.TaskAdded, ev.FieldsSet, ev.MessagePosted)):
        return
    if isinstance(e, ev.MessagePosted) and e.by == TASKA:  # Taska's note to an agent: nobody works on it for that
        return
    it = state.tasks.get(e.n)
    if not it:
        return
    a = it.agent
    me = ident(e.by, e.ses)
    gone = state.left.get(e.n)
    if gone and gone.who == me:  # T919: it let go of the task; a word from it there does not take it back
        if isinstance(e, ev.MessagePosted):
            state.first_acts.setdefault(me, {}).setdefault(e.n, e.seq)
            return
        del state.left[e.n]  # a change it makes there does
    if isinstance(e, ev.FieldsSet) and e.f.get("status") == "open" and e.was.get("status") == "doing":
        # T915: a session putting its task back to open lets it go (a hold it kept was another session's /next's)
        c = state.claims.get(e.n)
        if c and c.who == me:
            del state.claims[e.n]
        state.first_acts.setdefault(me, {}).setdefault(e.n, e.seq)
        return
    if not isinstance(e, ev.MessagePosted) or not a or it.status != "doing" or ident(a.by, a.ses) == me \
            or seconds(e.t) - seconds(a.t) >= CLAIM_TTL:
        it.agent = AgentMark(by=e.by, t=e.t, ses=e.ses)
        if not isinstance(e, (ev.MessagePosted, ev.TaskAdded)):  # making a task is not working on it (T772)
            state.claim(e.n, me, seconds(e.t))
    state.first_acts.setdefault(me, {}).setdefault(e.n, e.seq)


def show_edit(state: ProjectState, inp: Input, e: ev.Event, mark: bool = True, edited: bool = True) -> None:
    """An input you changed shows as its one message, with the new words, marked edited, wherever it is in a talk.
    When someone wrote there since, a short note after theirs says what changed; where the input only started an
    task, one "rN updated" message carries the latest words. `edited`: False when the words are not yours to have
    changed (a voice note's words, in after it was sent: T626), so the message is not marked edited."""
    rid, head = inp.id, f"{inp.id} updated:\n"
    old = inp.history[-1].text if inp.history else ""
    for n in dict.fromkeys(inp.touched + ([inp.scope] if inp.scope else [])):
        it = state.tasks.get(n)
        if not it:
            continue
        th = it.thread
        own = next((x for x in th if x.src == rid and x.id == inp.seq), None)
        if own:
            own.text = inp.text
            if mark:
                if edited:
                    own.edited = e.t
                if any(x.by not in (inp.by, "org") for x in th[th.index(own) + 1:]):
                    post(state, it, e, "say", edit_note(rid, old, inp.text), rid)
                    th[-1].change = True
            continue
        note = next((x for x in reversed(th) if x.src == rid and x.text.startswith(head)), None)
        if note:
            note.text = head + inp.text
            if mark and edited:
                note.edited = e.t
        elif mark:
            post(state, it, e, "say", head + inp.text, rid)


def changed_words(inp: Input, e: ev.Event) -> None:
    inp.v += 1
    inp.edit_seq = e.seq
    inp.updated = e.t
    inp.acked = False
    inp.org = None


def by_id(m: Message) -> int:
    return m.id


def org_note(e: ev.Organized) -> OrgNote:
    keep = e.keep if e.keep is not None else "Left for your coding agent" in e.msg
    return OrgNote(ok=e.ok, msg=e.msg, t=e.t, keep=bool(keep), changed=bool(e.changed) if e.changed is not None else False,
                   guess=e.guess or None)
