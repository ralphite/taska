"""Commands on what you said: a new input or a reply, fixing or adding to one, marking inputs handled, deleting and
restoring one, moving one to another task, taking a file off one, sending a cancelled recording after all."""

from __future__ import annotations

import os
from dataclasses import replace
from typing import Dict, Iterable, List, Optional, Tuple

from ..domain import events as ev, task_states
from ..domain.asks import is_ask
from ..domain.forms import Question, answer_lines, check_values, questions
from ..domain.history import deletions
from ..domain.model import WITHDRAWN, Answered, FileRef
from ..domain.rules import came_of, task_at
from ..domain.state import ProjectState
from ..domain.vocab import MAX_TEXT, PEOPLE, Refused
from ..domain.voices import words_of
from .base import Args, Outcome, Run, handles


def sent_files(r: Run, a: Args) -> List[FileRef]:
    """The uploaded files a command brings along, checked to exist."""
    files: List[FileRef] = []
    for f in a.get("files") or []:
        fid = os.path.basename(str(f.get("f", "")))
        if not r.project.file_exists(fid):
            raise Refused(f"unknown file {fid}")
        at = f.get("at")  # T838: a voice note's place in the words sent with it
        files.append(FileRef(f=fid, name=str(f.get("name", "")) if "name" in f else "", mime=f.get("mime"),
                             size=f.get("size"), at=max(0, int(at)) if isinstance(at, int) and not isinstance(at, bool) else None))
    return files


def placed(files: List[FileRef], text: str, base: int = 0, last: Optional[int] = None) -> List[FileRef]:
    """T838: the voice notes' places in the words they were sent with, moved by `base` (added after words already
    there) and kept within them; `last`: where one sent without a place goes (None: after all the words, unplaced)."""
    out: List[FileRef] = []
    for f in files:
        if f.at is not None:
            out.append(replace(f, at=base + min(f.at, len(text))))
        elif last is not None and f.is_audio:
            out.append(replace(f, at=last))
        else:
            out.append(f)
    return out


def voice_words(r: Run, a: Args, notes: Iterable[str], src: Optional[str] = None) -> List[ev.VoiceFixed]:
    """The words of voice notes as you left them (in the box before sending, editing what you said: `words`, {file:
    words}) -> the changes that make them a note's words, in its one record, wherever it shows (T682), for the
    notes whose words you changed. Words the page was given for a note (its first, its final ones) change nothing."""
    given = a.get("words") or {}
    if not isinstance(given, dict):
        raise Refused("words: expected {file: words}")
    mine = set(notes)
    out: List[ev.VoiceFixed] = []
    for fid, words in given.items():
        words = str(words or "").strip()[:MAX_TEXT]
        if fid not in mine or not words:
            continue
        v = r.state.voices.get(fid)
        if v and words in {x.strip() for x in (v.tidied, v.early, v.said) if x}:
            continue
        out.append(ev.VoiceFixed(f=fid, tidied=words, src=src, by=r.by))
    return out


def answers_of(s: ProjectState, n: int, raw: object) -> Tuple[List[Answered], List[str]]:
    """What an answer of yours answers (T910), checked: each an agent's ask on its task (not taken back), with a value
    per question of its forms, or words to an ask that has no form; or a document of its task, with values for its
    forms -> them, and the lines that say them (what the reply says before your own words)."""
    if not isinstance(raw, list) or not raw:
        raise Refused("answers: expected a list of {msg|d, values}")
    it = s.tasks[n]
    out: List[Answered] = []
    lines: List[str] = []
    for a in raw:
        if not isinstance(a, dict) or ("msg" in a) == ("d" in a):
            raise Refused("answers: each names one ask (msg) or one document (d)")
        words = str(a.get("words") or "").strip()[:MAX_TEXT]
        if "msg" in a:
            x = next((m for m in it.thread if m.id == a.get("msg") and is_ask(m)), None)
            if not x:
                raise Refused(f"answers: #{a.get('msg')} is not a question on {s.code(n)}")
            if x.state == WITHDRAWN:
                raise Refused(f"answers: #{x.id} was taken back")
            if any(b.msg == x.id for b in out):
                raise Refused(f"answers: #{x.id} twice")
            qs = questions(x.form)
            values = _values(qs, a, words, f"answer to #{x.id}")
            out.append(Answered(msg=x.id, values=values, words=words))
            head = " ".join(x.text.split("\n", 1)[0].split())[:120]
            lines += answer_lines(qs, values) if qs else [f"- {head} → {words}" if len(raw) > 1 else words]
        else:
            dn = a.get("d")
            d = s.docs.get(dn) if isinstance(dn, int) else None
            if not d or d.deleted or d.n != n or not d.form:
                raise Refused(f"answers: D{dn} has no form on {s.code(n)}")
            if any(b.d == d.d for b in out):
                raise Refused(f"answers: D{d.d} twice")
            qs = questions(d.form)
            values = _values(qs, a, words, f"answer to D{d.d}")
            out.append(Answered(d=d.d, values=values))
            lines += [f"Answered in D{d.d}:"] + [f"- {x}" for x in answer_lines(qs, values)]
    return out, lines


def _values(qs: List[Question], a: Dict[str, object], words: str, where: str) -> Dict[str, object]:
    """An answer's values checked against its questions; words only to an ask without a form; something answered."""
    values = check_values(qs, a.get("values") or {}, where)
    if words and qs:
        raise Refused(f"{where}: its questions take values, not words")
    if not values and not words:
        raise Refused(f"{where}: nothing answered")
    return values


@handles("input")
def new_input(r: Run, a: Args) -> Outcome:
    s = r.state
    q = a.text("q")[:64]
    if q in s.page_ids:  # the page sent it again because the answer got lost: it is in already
        return Outcome(f"ok {s.page_ids[q]}", "Received")
    text, files = a.text("text").strip()[:MAX_TEXT], sent_files(r, a)
    scope = task_at(s, a.get("scope")).n if a.get("scope") else None  # a merged task's replies go where it went
    answer = a.get("kind") == "answer" and scope is not None  # a form you sent: it goes to its task as it is
    if a.get("answers") and not answer:
        raise Refused("answers go with kind answer, on a task")
    answers, said = answers_of(s, scope, a.get("answers")) if answer and scope is not None and a.get("answers") else ([], [])
    # T910: the reply says what you answered (for people and agents to read), then your own words, the voice notes'
    # places moved after what it says
    head, note = "\n".join(said), text if answers else ""
    files = placed(files, text, base=len(head) + 2 if head and text else len(head))
    text = "\n\n".join(x for x in (head, text) if x)
    if not text and not files:
        raise Refused("empty input")
    rid = f"r{s.max_input + 1}"
    cancelled = a.get("kind") == "cancelled"  # a recording you cancelled: kept, not sent to anyone (T627)
    if cancelled and scope is not None:
        raise Refused("only a new input can be kept as cancelled")
    r.emit(ev.InputAdded(id=rid, by=r.by, text=text, scope=scope, files=files, q=q,
                         kind="answer" if answer else "cancelled" if cancelled else None, answers=answers, note=note))
    for fix in voice_words(r, a, (f.f for f in files), rid):
        r.emit(fix)
    if cancelled:
        return Outcome(f"ok {rid} kept as cancelled", "Kept in Inputs")
    # your words on a task give the agent its turn: they approve a proposal (T818), take a task in review or done
    # back to open (r961, r1082); see task_states.on_your_words
    it = s.tasks.get(scope) if scope is not None else None
    to = task_states.on_your_words(it.status) if it is not None and r.by == "you" else None
    if it is not None and to:
        r.emit(ev.FieldsSet(n=it.n, by=r.by, f={"status": to}, was={"status": it.status}, src=rid))
    return Outcome(f"ok {rid}", "Received")


@handles("send")
def send(r: Run, a: Args) -> Outcome:
    """A cancelled recording sent after all (T627): the organizer and the agents get it as a new input."""
    rid = a.text("id")
    inp = r.state.inputs.get(rid)
    if not inp:
        raise Refused(f"unknown input {rid}")
    if r.by not in PEOPLE:
        raise Refused("only the user sends a cancelled input")
    if inp.kind != "cancelled":
        raise Refused(f"{rid} was sent already")
    if inp.deleted:
        raise Refused(f"{rid} is deleted; restore it first (Settings, Deleted)")
    if inp.moved or r.project.is_moving(rid):
        raise Refused(f"{rid} has moved to another project; send it there")
    r.emit(ev.InputSent(src=rid, by=r.by))
    return Outcome(f"ok {rid} sent", "Sent")


@handles("correct")
def correct(r: Run, a: Args) -> Outcome:
    """The wrong words in an input, fixed there and remembered for every project: in what was typed, or in one of
    its voice notes' words (then the note's words are yours, wherever it shows)."""
    rid = a.text("id")
    inp = r.state.inputs.get(rid)
    if not inp:
        raise Refused(f"unknown input {rid}")
    wrong, right = " ".join(a.text("wrong").split()), " ".join(a.text("right").split())
    note = next((f.f for f in inp.files if wrong and wrong in words_of(r.state, f.f)), None)
    if not wrong or (wrong not in inp.text and not note):
        raise Refused(f"{rid} does not say that")
    r.project.remember_spelling(wrong, right)
    r.project.note_voice_fix(wrong, right, inp, r.by)
    if wrong not in inp.text and note:
        if inp.moved or r.project.is_moving(rid):
            raise Refused("this input has moved; edit it in the destination project")
        r.emit(ev.VoiceFixed(f=note, tidied=words_of(r.state, note).replace(wrong, right), src=rid, by=r.by))
        return Outcome(f"ok {rid} updated", "Updated")
    return amend(r, Args({"op": "amend", "id": rid, "mode": "edit", "v": a.get("v"), "text": inp.text.replace(wrong, right)}))


@handles("amend")
def amend(r: Run, a: Args) -> Outcome:
    s = r.state
    rid = a.text("id")
    inp = s.inputs.get(rid)
    if not inp:
        raise Refused(f"unknown input {rid}")
    if inp.moved or r.project.is_moving(rid):
        raise Refused("this input has moved; edit it in the destination project")
    if inp.deleted:
        raise Refused(f"{rid} is deleted; restore it first (Settings, Deleted)")
    mode = a.get("mode")
    if mode not in ("edit", "append"):
        raise Refused("choose edit or append")
    # an append goes after whatever is there by then (words transcribed meanwhile are no reason to refuse it)
    if mode == "edit" and a.get("v") != inp.v:
        raise Refused("this input changed in another window; reopen it before saving")
    text, files = a.text("text").strip(), sent_files(r, a)
    fixes = voice_words(r, a, [f.f for f in inp.files + files], rid)
    fixed = bool(fixes)
    if not text and not files and not fixed and not (mode == "edit" and inp.files):
        raise Refused("enter some text")
    places: Dict[str, int] = {}
    if mode == "append":
        added = text
        text = (inp.text + ("\n\n" + added if added else "")).strip()
        # T838: added words and notes go after what is there, a note sent with no place after all of it
        files = placed(files, added, base=len(text) - len(added), last=len(text))
    else:
        files = placed(files, text)
        given = a.get("places") or {}  # where its voice notes are in the words as you left them
        if not isinstance(given, dict):
            raise Refused("places: expected {file: place}")
        mine = {f.f for f in inp.files if f.is_audio}
        places = {str(k): max(0, min(int(v), len(text))) for k, v in given.items() if str(k) in mine and isinstance(v, int) and not isinstance(v, bool)}
    if len(text) > MAX_TEXT:
        raise Refused(f"input is too long (maximum {MAX_TEXT} characters)")
    for fix in fixes:
        r.emit(fix)
    moved = any(f.at != places[f.f] for f in inp.files if f.f in places)
    if text == inp.text and not files and not moved:
        return Outcome(f"ok {rid} {'updated' if fixed else 'unchanged'}", "Updated" if fixed else "Unchanged")
    r.emit(ev.InputAmended(src=rid, mode=str(mode), text=text, by=r.by, files=files, places=places))
    return Outcome(f"ok {rid} updated", "Updated")


@handles("ack")
def ack(r: Run, a: Args) -> Outcome:
    asked = list(a.get("ids", []))
    ids = [i for i in asked if i in r.state.inputs]
    bad = [i for i in asked if i not in r.state.inputs]
    if bad:
        raise Refused(f"unknown input {' '.join(bad)}")
    if r.by not in PEOPLE:  # T901 (r1529): an agent says what came of it first
        bare = [r.state.inputs[i] for i in ids if r.state.inputs[i].kind != "answer" and not came_of(r.state, r.state.inputs[i])]
        if bare:
            how = "; ".join(f"{i.id}: reply on {r.state.code(i.scope)} (`{r.state.code(i.scope)} say ...`)" if i.scope is not None
                            and i.scope in r.state.tasks else f"{i.id}: make a task from it (`new src={i.id} ...`) or reply where it belongs (`T.. say src={i.id} ...`)"
                            for i in bare)
            raise Refused(f"nothing came of it yet, so it cannot be handled: {how}; then ack")
    r.emit(ev.InputsAcked(ids=ids, by=r.by))
    return Outcome("ok ack " + " ".join(ids), "")


@handles("delete", "restore")
def delete_input(r: Run, a: Args) -> Outcome:
    """An input to Deleted with the tasks only it made, and back."""
    s = r.state
    rid = a.text("id")
    inp = s.inputs.get(rid)
    if not inp:
        raise Refused(f"unknown input {rid}")
    if r.by not in PEOPLE:
        raise Refused("only the user deletes inputs")
    if a.name == "restore":
        gone = inp.deleted
        if not gone:
            raise Refused(f"{rid} is not deleted")
        r.emit(ev.InputRestored(src=rid, ns=list(gone.ns), by=r.by))
        with_ = (" with " + " ".join(s.code(n) for n in gone.ns)) if gone.ns else ""
        return Outcome(f"ok {rid} restored{with_}", f"Restored {rid}")
    if inp.deleted:
        raise Refused(f"{rid} is deleted already")
    if inp.moved or r.project.is_moving(rid):
        raise Refused(f"{rid} has moved to another project; delete it there")
    plan = deletions(s, [rid]).get(rid)
    go, keep = (plan.go, plan.keep) if plan else ([], [])
    r.emit(ev.InputDeleted(src=rid, ns=go, kept=keep, by=r.by))
    with_ = (" with " + " ".join(s.code(n) for n in go)) if go else ""
    kept = ("; kept " + ", ".join(f"{s.code(n)} ({why})" for n, why in keep)) if keep else ""
    return Outcome(f"ok {rid} deleted{with_}{kept}", f"Deleted {rid}")


@handles("rescope")
def rescope(r: Run, a: Args) -> Outcome:
    s = r.state
    inp = s.inputs.get(a.text("id"))
    if not inp:
        raise Refused("no such input")
    if inp.kind == "cancelled":
        raise Refused(f"{inp.id} was not sent; send it first")
    it = task_at(s, a.get("to"), r.ctx)
    r.emit(ev.InputRescoped(src=inp.id, to=it.n, by=r.by))
    return Outcome(f"ok {inp.id} now goes with {s.code(it.n)}", f"Moved {inp.id} to {s.code(it.n)}")
