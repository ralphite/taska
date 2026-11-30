"""What was said: an input arriving, its edits, deleting, moving and scoping it, the organizer's note."""

from __future__ import annotations

from dataclasses import replace
from typing import List

from .. import events as ev
from ..asks import settle
from ..forms import questions
from ..model import Answer, Input, InputDeletion, InputVersion, Moved
from ..state import ProjectState, Taken, TakenMessage, TakenSource
from .core import reduces
from .steps import by_id, changed_words, link, org_note, post, show_edit


@reduces(ev.InputAdded)
def _input(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputAdded)
    inp = Input(id=e.id, t=e.t, by=e.by, text=e.text, scope=e.scope, files=list(e.files), seq=e.seq, q=e.q)
    if e.kind == "answer":  # a form you sent: in its task's talk as it is, nothing more to do
        inp.kind, inp.acked = "answer", True
    elif e.kind == "cancelled":  # a recording you cancelled: kept to listen to and send later, not work (T627)
        inp.kind = "cancelled"
    state.inputs[inp.id] = inp
    state.max_input = max(state.max_input, inp.number)
    if e.q:
        state.page_ids[e.q] = inp.id
    it = state.tasks.get(inp.scope) if inp.scope is not None else None
    if it:
        post(state, it, e, "say", inp.text, inp.id)
        link(state, it.n, inp.id, handled=False)
        answer_docs(state, e)


def answer_docs(state: ProjectState, e: ev.InputAdded) -> None:
    """Your answer to documents' forms (T910): each question's latest value kept on its document."""
    for a in e.answers:
        d = state.docs.get(a.d) if a.d is not None else None
        if not d:
            continue
        values = dict(d.answer.values) if d.answer else {}
        values.update(a.values)
        mine = {q.id for q in questions(d.form)}
        d.answer = Answer(values={k: v for k, v in values.items() if k in mine}, reply=e.seq, t=e.t)


@reduces(ev.InputsAcked)
def _ack(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputsAcked)
    for rid in e.ids:
        if rid in state.inputs:
            state.inputs[rid].acked = True


@reduces(ev.InputAmended)
def _amend(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputAmended)
    inp = state.inputs[str(e.src)]
    inp.history.append(InputVersion(text=inp.text, t=e.t, mode=e.mode))
    inp.text = e.text
    changed_words(inp, e)
    if e.places:  # T838: where its voice notes are in the words now
        inp.files = [replace(f, at=e.places[f.f]) if f.f in e.places else f for f in inp.files]
    if e.files:
        inp.files = inp.files + list(e.files)
    show_edit(state, inp, e)


@reduces(ev.InputDeleted)
def _delete_input(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputDeleted)
    rid = str(e.src)
    inp = state.inputs.get(rid)
    if inp:
        inp.deleted = InputDeletion(t=e.t, seq=e.seq, ns=list(e.ns), kept=[list(k) for k in e.kept])
    for n in e.ns:
        if n in state.tasks:
            state.tasks[n].deleted = rid
    took: List[Taken] = []
    state.deletion_took[e.seq] = took  # the tasks that stay lose it from their sources, and its words on them
    for it in state.tasks.values():
        if it.deleted == rid:
            continue
        if rid in it.srcs:
            took.append(TakenSource(it.n, it.srcs.index(rid)))
            it.srcs.remove(rid)
        own = [x for x in it.thread if x.src == rid and x.by == "you"]
        if own:
            took += [TakenMessage(it.n, x) for x in own]
            it.thread = [x for x in it.thread if x not in own]
            settle(it)


@reduces(ev.InputRestored)
def _restore_input(state: ProjectState, e: ev.Event) -> None:
    rid = str(e.src)
    inp = state.inputs.get(rid)
    gone = inp.deleted if inp else None
    if inp:
        inp.deleted = None
    for it in state.tasks.values():
        if it.deleted == rid:
            it.deleted = None
    for taken in reversed(state.deletion_took.pop(gone.seq, []) if gone else []):
        it = state.tasks.get(taken.n)
        if not it:
            continue
        if isinstance(taken, TakenSource):
            if rid not in it.srcs:
                it.srcs.insert(min(taken.at, len(it.srcs)), rid)
        elif all(m.id != taken.message.id for m in it.thread):
            it.thread.append(taken.message)
            it.thread.sort(key=by_id)
            settle(it)


@reduces(ev.InputMoved)
def _move_input(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputMoved)
    inp = state.inputs.get(str(e.src))
    if not inp:
        return
    inp.acked, inp.moved = True, Moved(to=e.to, as_=e.as_)
    it = state.tasks.get(inp.scope) if inp.scope is not None else None
    if it:  # its message on the task goes with it
        it.thread = [x for x in it.thread if x.id != inp.seq]
        if inp.id in it.srcs and inp.id not in [x.src for x in it.thread]:
            it.srcs.remove(inp.id)
        settle(it)


@reduces(ev.InputSent)
def _sent(state: ProjectState, e: ev.Event) -> None:
    """A cancelled input sent after all: a new input like any other."""
    inp = state.inputs.get(str(e.src))
    if inp and inp.kind == "cancelled":
        inp.kind = None


@reduces(ev.InputRescoped)
def _rescope(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.InputRescoped)
    inp = state.inputs.get(str(e.src))
    if not inp:
        return
    old = inp.scope
    inp.scope = e.to
    inp.touched = [n for n in inp.touched if n != old] + ([] if e.to in inp.touched else [e.to])
    was = state.tasks.get(old) if old is not None else None
    if was:
        moved = [x for x in was.thread if x.src == e.src and x.by == "you"]
        was.thread = [x for x in was.thread if x not in moved]
        settle(was)
        new = state.tasks.get(e.to)
        if new:
            new.thread = sorted(new.thread + moved, key=by_id)
            settle(new)


@reduces(ev.Organized)
def _organized(state: ProjectState, e: ev.Event) -> None:
    assert isinstance(e, ev.Organized)
    inp = state.inputs.get(str(e.src))
    if inp:
        inp.org = None if e.retry else org_note(e)
