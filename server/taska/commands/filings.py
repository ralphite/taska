"""Commands from the page about what the organizer did with an input, and about your own earlier changes: take its
filing back, put it back, ask the organizer again, put back one change of yours."""

from __future__ import annotations

from ..domain import events as ev, revert as rv
from ..domain.history import filings, redo_blocked, undoable as changes_undoable
from ..domain.input_states import undoable
from ..domain.vocab import Refused
from .base import Args, Outcome, Run, handles
from .rules import undo_filing as undo_rules


@handles("filing-undo")
def undo_filing(r: Run, a: Args) -> Outcome:
    rid = a.get("id")
    inp = r.state.inputs.get(rid)
    # the organizer filed it (its note says so: it did not fail, and it was not taken back already), and what it filed
    # is there to take back (T728: one that failed, or only an agent changed things for, was let through)
    if not inp or not undoable(inp):
        raise Refused(f"nothing to undo for {rid}")
    f = filings(r.state).get(rid)
    if not f:
        raise Refused(f"nothing the organizer filed for {rid}")
    if not f.can:  # only the organizer's own work, as it left it
        raise Refused(f"{f.why}: undo that by hand")
    r.emit(ev.FilingUndone(src=rid, by="you"))
    undo_rules(r, rid)  # its change to the rules too (T693)
    return Outcome(f"ok {rid} filing undone", "")


@handles("filing-redo")
def redo_filing(r: Run, a: Args) -> Outcome:
    rid = a.get("id")
    why = redo_blocked(r.state, rid)
    if why:
        raise Refused(why)
    r.emit(ev.FilingRedone(src=rid, by="you"))
    return Outcome(f"ok {rid} filing back", "")


@handles("organize-again")
def organize_again(r: Run, a: Args) -> Outcome:
    rid = a.get("id")
    if rid not in r.state.inputs:
        raise Refused(f"unknown input {rid}")
    if r.state.inputs[rid].deleted:
        raise Refused(f"{rid} is deleted; restore it first")
    r.emit(ev.Organized(src=rid, retry=True, by="you"))
    return Outcome(f"ok {rid} to the organizer again", "")


@handles("revert")
def revert(r: Run, a: Args) -> Outcome:
    """Put back one of your changes (the page's Undo of something done earlier): its whole changeset (T939), so an
    approval that applied an agent's held change takes that back too."""
    seq = a.number("seq")
    u = next((u for u in changes_undoable(r.state, 50) if u.seq == seq), None)
    if not u:
        raise Refused("that change can't be undone any more: it was undone already, or changed again since")
    cs = r.state.event(seq).changeset
    wanted, kept = rv.changeset(r.state, cs)
    p = rv.plan(r.state, wanted, kept, r.by, r.session or None, undo_of=seq)
    for e in p.events:
        r.emit(e)
    code = r.state.code(u.n)
    return Outcome(f"ok {code} undone: {', '.join(p.back) or 'nothing left to put back'}", "Updated " + code)
