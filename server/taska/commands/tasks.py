"""Commands on tasks: make one, change its fields, write on its talk, merge, archive, delete, hide a message."""

from __future__ import annotations

import mimetypes
import os
import re
from datetime import date
from typing import Any, Dict, List, Optional

from ..domain import events as ev, task_states, rules
from ..domain.asks import open_asks
from ..domain.form_migration import old_choices
from ..domain.forms import no_forms, read_forms
from ..domain.history import followed, last_archive, status_set_by
from ..domain.model import FileRef, Task
from ..domain.rules import RefContext, descendants, task_at, open_kids, replied, user_word
from ..domain.state import ProjectState
from ..domain.vocab import CLOSED, DEFAULT_PRI, MAX_TEXT, MESSAGE_KINDS, PEOPLE, PRIORITIES, STATUSES, TAG, WHENS, Refused
from .base import Args, Outcome, Run, handles
from .history import apply_held

_NONE_WORDS = ("", "-", "none", "null")
_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
MAX_TAGS = 10
NO_TYPES = "there are no types any more: write a tag instead"


def tags_value(v: Any) -> List[str]:
    """Tags as sent (a list, or words with or without #), checked: lower case, without the #, each once."""
    words = v if isinstance(v, (list, tuple)) else str(v or "").replace(",", " ").split()
    out: List[str] = []
    for w in words:
        t = str(w).strip().lstrip("#").lower()
        if not t:
            continue
        if not TAG.fullmatch("#" + t):
            raise Refused(f"bad tag '{w}': a tag is letters, digits, - and _ (up to 30), like #bug or #手机")
        if t not in out:
            out.append(t)
    if len(out) > MAX_TAGS:
        raise Refused(f"at most {MAX_TAGS} tags")
    return out


def after_value(state: ProjectState, v: Any, ctx: Optional[RefContext], me: Optional[Task]) -> List[int]:
    """What a task waits for, as sent (refs, a list or words), checked (T857): never itself, a group (never done) or
    a task that waits for it, at any remove (they would wait for each other for ever)."""
    refs = v if isinstance(v, (list, tuple)) else str(v or "").replace(",", " ").split()
    out: List[int] = []
    for ref in refs:
        if str(ref).strip().lower() in _NONE_WORDS:
            continue
        w = task_at(state, ref, ctx)
        code = state.code(w.n)
        if me is not None and w.n == me.n:
            raise Refused(f"{code} cannot wait for itself")
        if w.group:
            raise Refused(f"{code} is a group, never done by itself: wait for one of its tasks instead")
        if me is not None and _waits_on(state, w, me.n):
            raise Refused(f"{code} already waits for {state.code(me.n)}: they would wait for each other for ever")
        if w.n not in out:
            out.append(w.n)
    return out


def _waits_on(state: ProjectState, it: Task, n: int) -> bool:
    seen: set = set()
    todo = list(it.after)
    while todo:
        k = todo.pop()
        if k == n:
            return True
        if k not in seen and k in state.tasks:
            seen.add(k)
            todo.extend(state.tasks[k].after)
    return False


def tag_words(tags: List[str]) -> str:
    return " ".join("#" + t for t in tags)


def field_value(state: ProjectState, name: str, v: Any, ctx: Optional[RefContext] = None, me: Optional[Task] = None) -> Any:
    """A field's value as sent, checked and in its stored form."""
    if name == "type":
        raise Refused(f"{NO_TYPES} (#bug)")
    elif name == "tags":
        return tags_value(v)
    elif name == "pri":
        v = str(v).upper()
        if v not in PRIORITIES:
            raise Refused("pri must be P0-P3")
    elif name == "when":
        v = str(v).lower()
        if v not in WHENS:
            raise Refused("when must be now/later")
    elif name == "status":
        v = {"drop": "dropped"}.get(str(v).lower(), str(v).lower())
        if v not in STATUSES:
            raise Refused("status must be open/doing/review/done/dropped (proposed is set for you)")
    elif name == "title":
        v = " ".join(str(v).split())
        if not v:
            raise Refused("empty title")
        v = v[:300]
    elif name in ("body", "next"):
        v = str(v).strip()[:MAX_TEXT]
        no_forms(v, f"a task's {name}")
    elif name in ("archived", "group"):
        v = v if isinstance(v, bool) else str(v).lower() in ("1", "true", "yes", "on")
    elif name == "later_until":  # Later until a day (D115 #21); none: Later with no day
        if v is None or str(v).strip().lower() in _NONE_WORDS:
            return None
        v = str(v).strip()
        if not _DAY.fullmatch(v):
            raise Refused("later until needs a day: YYYY-MM-DD")
        try:
            date.fromisoformat(v)
        except ValueError:
            raise Refused(f"no such day: {v}")
    elif name == "rank":  # "do this next": first in its priority (smaller goes first); none keeps the usual order
        if v is None or str(v).strip().lower() in _NONE_WORDS:
            return None
        try:
            v = float(v)
        except ValueError:
            raise Refused("rank must be a number, or - for the usual order")
    elif name == "after":
        return after_value(state, v, ctx, me)
    elif name == "parent":
        if str(v).strip().lower() in _NONE_WORDS:
            return None
        p = task_at(state, v, ctx)
        if me is not None:
            up: Optional[Task] = p
            while up:
                if up.n == me.n:
                    raise Refused("parent loop")
                up = state.tasks.get(up.parent) if up.parent is not None else None
        return p.n
    else:
        raise Refused(f"unknown field '{name}'")
    return v


@handles("new")
def new_task(r: Run, a: Args) -> Outcome:
    s = r.state
    title = field_value(s, "title", a.get("title", ""))  # checked in this order, so the first problem is the one told
    if a.get("type"):
        field_value(s, "type", a.get("type"))
    tags = tags_value(a.get("tags") or [])
    group = field_value(s, "group", a.get("group") or False)
    after = after_value(s, a.get("after") or [], r.ctx, None)
    pri = field_value(s, "pri", a.get("pri") or DEFAULT_PRI)
    when = field_value(s, "when", a.get("when") or "now")
    body = field_value(s, "body", a.get("body") or "")
    nxt = field_value(s, "next", a.get("next") or "")
    parent = field_value(s, "parent", a.get("parent"), r.ctx) if a.get("parent") else None
    src = a.get("src") or r.ctx.src
    said = s.inputs.get(str(src)) if src else None
    # the user asked for it: a part of a task they asked for (T818), or the task for an input of theirs to the whole
    # project that has none yet (dev2 T76, r313: the agent then does what the organizer would have done)
    asked_for = said is not None and said.by in PEOPLE and (
        parent is not None or (said.scope is None and not said.touched))
    # a group holds work and does none: an agent's group needs no approval (T856, D153)
    status = task_states.starts(r.by, asked_for or group) if not r.person else field_value(s, "status", a.get("status") or "open")
    e = ev.TaskAdded(n=s.max_n + 1, by=r.by, title=title, src=src, tags=tags, pri=pri, when=when,
                     status=status, body_text=body, next=nxt, parent=parent, keep=r.keep(), group=group, after=after)
    if r.by == "org" and e.status == "review":  # only an agent finishing its work puts a task in review
        e.status = "open"
    r.emit(e)
    r.ctx.last = e.n
    proposed = " (proposed: the user approves it before anyone works on it)" if e.status == "proposed" else ""
    if group:
        c = s.code(e.n)
        return Outcome(f"ok {c} new group (a group holds tasks: put them in with parent={c}; /next never gives it)",
                       "Created " + c)
    return Outcome(f"ok {s.code(e.n)} new{proposed}", "Created " + s.code(e.n))


def cascade(r: Run, it: Task, f: Dict[str, Any], was: Dict[str, Any], src: Optional[str]) -> None:
    """What you do to a task is done to the tasks under it: put Later, they go Later; marked won't do, the
    unfinished ones too; archived, the finished ones too. Each such change says which task it followed, so putting
    that task back puts back only the ones that followed it."""
    s = r.state
    for k in descendants(s, it.n):
        g: Dict[str, Any] = {}
        if "when" in f:
            if f["when"] == "later" and k.status not in CLOSED and k.when != "later":
                g["when"] = "later"
            elif f["when"] != "later" and k.when == "later" and followed(s, k, "when")[0] == it.n:
                g["when"] = f["when"]
        if "status" in f:
            if f["status"] == "dropped" and k.status not in CLOSED:
                g["status"] = "dropped"
            elif was.get("status") == "dropped" and f["status"] not in CLOSED and k.status == "dropped":
                by_it, before = followed(s, k, "status")
                if by_it == it.n and before:
                    g["status"] = before
        if "archived" in f:
            if f["archived"] and k.status in CLOSED and not k.archived:
                g["archived"] = True
            elif not f["archived"] and k.archived and followed(s, k, "archived")[0] == it.n:
                g["archived"] = False
        if g:
            r.emit(ev.FieldsSet(n=k.n, by=r.by, f=g, was={x: k.get(x) for x in g}, src=src, cascade=it.n,
                                        keep=r.keep()))


def _src(r: Run, a: Args) -> Optional[str]:
    return a.get("src") or r.ctx.src


@handles("set")
def set_fields(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    f: Dict[str, Any] = {}
    was: Dict[str, Any] = {}
    for k, v in dict(a.get("f") or {}).items():
        v = field_value(s, k, v, r.ctx, it)
        if v != it.get(k):
            f[k], was[k] = v, it.get(k)
    # Later until a day is Later; back to Now, or Later with no day, the day goes (D115 #21)
    if f.get("later_until") and it.when != "later":
        f["when"], was["when"] = "later", it.when
    if it.later_until and "later_until" not in f and f.get("when") in WHENS:
        f["later_until"], was["later_until"] = None, it.later_until
    if f.get("when") == "now" and f.get("later_until"):
        raise Refused(f"{code}: later until a day is later; say `{code} later until <day>` or `{code} now`")
    note = ""
    if "status" in dict(a.get("f") or {}) and f.get("group", it.group):
        raise Refused(f"{code} is a group: it has no status (it is never done by itself: archive it when you are "
                      f"finished with it)")
    if f.get("group") and it.status != "open":  # made a group: it holds tasks, open, whatever it was
        f["status"], was["status"] = "open", it.status
    elif "status" in f:  # the one place that says which changes of status are allowed (domain/task_states)
        to = task_states.asked(it.status, f["status"], r.by)
        why = task_states.refusal(code, it.status, to, r.by, status_set_by(s, it))
        if why:
            raise Refused(why)
        if to != f["status"]:
            f["status"], note = to, " (the user accepts it to make it done)"
            if it.status == to:
                del f["status"], was["status"]
    status = f.get("status", it.status)
    # any task can be archived, in any state; only setting it open again brings it back
    if it.archived and "status" in f and status not in CLOSED and "archived" not in f:
        f["archived"], was["archived"] = False, True
    src = _src(r, a)
    if not f:
        again = not r.person and (a.get("f") or {}).get("status") == "done" and it.status == "review"
        mine = own_asks(r, it)
        if again and mine:  # asked again while in review, then handed in: its result answers it
            r.emit(ev.MessagePosted(n=it.n, by=r.by, kind="withdraw", text="Result handed in: the open question is taken back.",
                                    src=src, keep=r.keep(), of=mine))
            return Outcome(f"ok {code} back with the user for review (its open question is taken back)", "Updated " + code)
        if again and replied(it):
            r.emit(ev.MessagePosted(n=it.n, by=r.by, kind="progress", text="Ready for your review again.", src=src,
                                            keep=r.keep()))
            return Outcome(f"ok {code} back with the user for review (to say what changed, post `{code} progress ...`)",
                           "Updated " + code)
        return Outcome(f"ok {code} no change{note}", "")
    if not r.person and f.get("status") in ("review", "done"):
        left = open_kids(s, it)
        if left:
            note += f" (note: its subtasks {' '.join(s.code(k.n) for k in left)} are not finished yet)"
        par = s.tasks.get(it.parent) if it.parent else None
        if par and par.group:  # T867: the group's line says where it stands
            note += f" (it is in group {s.code(par.n)}: if where that stands changed, say it in one line: `{s.code(par.n)} update ...`)"
    mine = own_asks(r, it) if not r.person and f.get("status") == task_states.REVIEW else []
    r.emit(ev.FieldsSet(n=it.n, by=r.by, f=f, was=was, src=src, keep=r.keep(), undo_of=a.get("undo_of") or None))
    if r.by == "you" and was.get("status") == "proposed" and f.get("status") in ("open", "doing") and it.n in s.held:
        return Outcome(f"ok {code} approved{apply_held(r, it.n)}", "Updated " + code)  # T939: an agent's held change
    if mine:  # its result answers its own questions
        r.emit(ev.MessagePosted(n=it.n, by=r.by, kind="withdraw", text="Result handed in: the open question is taken back.",
                                src=src, keep=r.keep(), of=mine))
        note += " (its open question is taken back: the user only accepts the result now)"
    if r.person:  # what you do from the page goes to the subtasks; an agent's changes stay as they were
        cascade(r, it, f, was, src)
    if "group" in f:
        what = ("group (/next no longer gives it; its subtasks stay under it)" if f["group"] else
                "task (/next gives it again once its subtasks are finished)")
        rest = {k: v for k, v in f.items() if k not in ("group", "status")}
        more = " ".join(f"{k}={v}" for k, v in rest.items())
        return Outcome(f"ok {code} {what}{(' ' + more) if more else ''}{r.gone_note(it)}", "Updated " + code)
    said = " ".join(f"{k}={v}" if k in ("pri", "when", "status", "parent", "archived", "later_until")
                    else f"tags={tag_words(v) or '-'}" if k == "tags" else k for k, v in f.items())
    return Outcome(f"ok {code} {said}{note}{r.gone_note(it)}", "Updated " + code)


@handles("after")
def after(r: Run, a: Args) -> Outcome:
    """What a task waits for, put on and taken off (`T13 after T12`, `T13 after -T12`): /next gives it once they
    are finished (T857). {"op": "after", "ref": "T13", "add": ["T12"], "del": []}."""
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    add = after_value(s, a.get("add") or [], r.ctx, it)
    off = [task_at(s, x, r.ctx).n for x in a.get("del") or []]
    now = [n for n in it.after if n not in off] + [n for n in add if n not in it.after]
    if now == it.after:
        return Outcome(f"ok {code} no change", "")
    r.emit(ev.FieldsSet(n=it.n, by=r.by, f={"after": now}, was={"after": list(it.after)}, src=_src(r, a), keep=r.keep()))
    left = rules.waits_for(s, it)
    said = " ".join([f"after {s.code(n)}" for n in add] + [f"after -{s.code(n)}" for n in off])
    how = (f"blocked: /next gives it once {' and '.join(s.code(w.n) for w in left)} "
           f"{'is' if len(left) == 1 else 'are'} done") if left else "not blocked any more" if off else "its wait is done already"
    return Outcome(f"ok {code} {said} ({how}){r.gone_note(it)}", "Updated " + code)


@handles("tag")
def tag(r: Run, a: Args) -> Outcome:
    """Tags put on and taken off (`B03 #bug -#手机`): {"op": "tag", "ref": "B03", "add": ["bug"], "del": ["手机"]}."""
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    add, off = tags_value(a.get("add") or []), tags_value(a.get("del") or [])
    now = tags_value([t for t in it.tags if t not in off] + add)
    said = " ".join([f"+#{t}" for t in add] + [f"-#{t}" for t in off])
    if now == it.tags:
        return Outcome(f"ok {code} no change (tags now: {tag_words(now) or 'none'})", "")
    r.emit(ev.FieldsSet(n=it.n, by=r.by, f={"tags": now}, was={"tags": list(it.tags)}, src=_src(r, a), keep=r.keep()))
    return Outcome(f"ok {code} {said} (tags now: {tag_words(now) or 'none'}){r.gone_note(it)}", "Updated " + code)


def _message_files(r: Run, a: Args) -> List[FileRef]:
    """Images or other files shown with a message, uploaded first with POST /api/file."""
    files: List[FileRef] = []
    for f_ in a.get("files") or []:
        fid = os.path.basename(str(f_.get("f", "") if isinstance(f_, dict) else f_))
        if not r.project.file_exists(fid):
            if r.by == "org":  # the organizer took a link in your words for a file: the link stays in the text
                continue
            raise Refused(f"unknown file {fid}: upload it first with POST /api/file?name=<name>")
        files.append(FileRef(f=fid, name=fid.split("-", 1)[-1], mime=mimetypes.guess_type(fid)[0] or "application/octet-stream"))
    return files


def own_asks(r: Run, it: Task) -> List[int]:
    """The asks on the task still open that this session asked (T910): only these can it take back."""
    return [x.id for x in open_asks(it) if x.by == r.by and (x.ses or "") == (r.session or "")]


def _no_old_choices(text: str, head: str) -> None:
    """T926: choices are a form; "- ( ) option" lines are refused with the same words written as a form."""
    new = old_choices(text)
    if new is not None:
        again = "\n".join(("    " + x) if x.strip() else "" for x in new.split("\n"))
        raise Refused("choices to tap are a form now (FORMS in /agent), not \"- ( )\" or \"- [ ]\" lines: "
                      f"nothing was kept; send this instead:\n{head}\n{again}")


@handles("say")
def say(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    kind = a.get("kind", "say")
    if kind not in MESSAGE_KINDS:
        raise Refused(f"kind must be one of {'/'.join(MESSAGE_KINDS)}")
    text = str(a.get("text", "")).strip()[:MAX_TEXT]
    if not text:
        raise Refused("empty text")
    # T910: a form is read (and a wrong one refused) before anything is kept; it asks the user, so only an ask has one
    form = read_forms(text) if not r.person else []
    if form and kind != "ask":
        raise Refused(f"a form asks the user: post it with `{code} ask`, not {kind}")
    if kind == "ask" and not r.person:
        _no_old_choices(text, f"{code} ask")
    withdraws: List[int] = []
    if kind == "withdraw":
        withdraws = own_asks(r, it)
        if not withdraws:
            raise Refused(f"{code} has no open question of yours to take back")
    files = _message_files(r, a)
    src = _src(r, a)
    if r.by == "org" and src in s.inputs:  # what the organizer files from your input keeps its files and links
        inp = s.inputs[str(src)]
        have = {x.f for x in files}
        files += [FileRef(f=x.f, name=x.name, mime=x.mime) for x in inp.files if x.f not in have]
        links = [u for u in re.findall(r"https?://\S+", inp.text or "") if u not in text]
        if links:
            text += "\n\n" + "\n".join(links)
    to, unknown = r.project.mentions(text) if not r.person else ([], [])
    to = [x for x in to if not r.session or _key(x) != _key(r.session)]  # not to itself
    r.emit(ev.MessagePosted(n=it.n, by=r.by, kind=kind, text=text, src=src, files=files, to=to, keep=r.keep(),
                            form=form, of=withdraws))
    sent = (" → " + ", ".join(to)) if to else ""
    if withdraws:
        sent += f" (took back {' '.join('#' + str(i) for i in withdraws)})"
    if unknown:
        sent += (f" ({', '.join(unknown)}: no session by that name has called Taska yet; it hears this once it calls "
                 "with session=<that name>)")
    label = {"ask": "Asked on ", "decide": "Decided on "}.get(kind, "Noted on ") + code
    return Outcome(f"ok {code} {kind}{sent}{r.gone_note(it)}", label)


def _key(name: object) -> str:
    return "-".join(str(name).lower().split())


@handles("merge")
def merge(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    into = task_at(s, a.get("into", ""), r.ctx)
    if into.n == it.n:
        raise Refused("cannot merge into itself")
    kids = [k for k in s.tasks.values() if k.parent == it.n and k.live]
    src = _src(r, a)
    r.emit(ev.TaskMerged(n=it.n, into=into.n, by=r.by, src=src, keep=r.keep()))
    for k in kids if r.person else []:  # its subtasks go under what it was merged into (your merges)
        if k.n != into.n:
            r.emit(ev.FieldsSet(n=k.n, by=r.by, f={"parent": into.n}, was={"parent": it.n}, src=src,
                                        cascade=it.n, keep=r.keep()))
    return Outcome(f"ok {code} merged into {s.code(into.n)}{r.gone_note(it)}", f"Merged {code}")


@handles("unmerge")
def unmerge(r: Run, a: Args) -> Outcome:
    """A merged task back on its own."""
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx, follow=False)
    code = s.code(it.n)
    if it.merged_into is None:
        raise Refused(f"{code} is not merged")
    into = it.merged_into
    r.emit(ev.TaskUnmerged(n=it.n, into=into, by=r.by, src=_src(r, a)))
    return Outcome(f"ok {code} taken out of {s.code(into)}", f"Took out {code}")


@handles("archive")
def archive(r: Run, a: Args) -> Outcome:
    """Many tasks in one change: the page's "Archive N" and its Undo, any number."""
    s = r.state
    on = bool(a.get("on", True))
    ns: List[int] = []
    skip: List[str] = []
    for ref in a.get("refs") or []:
        it = task_at(s, ref, r.ctx, follow=False)
        if it.archived == on or it.n in ns:
            continue
        if on and it.status not in CLOSED:
            skip.append(s.code(it.n))
            continue
        ns.append(it.n)
    word = "archived" if on else "unarchived"
    asked = len(ns)
    follow: Dict[str, int] = {}  # the subtasks that go along, and which task each followed
    for n in list(ns) if r.person else []:
        if on:
            kids = [k for k in descendants(s, n) if k.status in CLOSED and not k.archived]
        else:
            last = last_archive(s, n)
            kids = [s.tasks[int(k)] for k, p in (last.follow if last else {}).items()
                    if p == n and int(k) in s.tasks and s.tasks[int(k)].archived]
        for k in kids:
            if k.n not in ns:
                ns.append(k.n)
                follow[str(k.n)] = n
    if ns:
        r.emit(ev.TasksArchived(ns=ns, on=on, by=r.by, follow=follow))
    left = f"; not finished, so not archived: {' '.join(skip)}" if skip else ""
    return Outcome(f"ok {word} {asked}{left}", f"{word.capitalize()} {asked}")


@handles("idel", "iundel")
def delete_task(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref"), r.ctx, follow=False)
    code = s.code(it.n)
    if a.name == "iundel":
        g = next((g for g in reversed(s.deleted_groups) if it.n in g.ns), None)
        if not g:
            raise Refused(f"{code} is not deleted")
        r.emit(ev.TasksRestored(ns=g.ns, by=r.by))
        return Outcome(f"ok {code} restored", f"Restored {code}")
    if it.deleted:
        raise Refused(f"{code} is deleted already")
    if r.by not in PEOPLE and not (it.by == r.by and it.status == "proposed" and not any(user_word(x) for x in it.thread)):
        # an agent deletes only what it proposed itself and the user has not taken up (r1069: a monitor's alarm that
        # went away); everything else is the user's to delete
        raise Refused(f"{code}: an agent deletes only a task it proposed that the user has not answered")
    ns: List[int] = []
    todo = [it.n]
    while todo:  # its subtasks go with it
        n = todo.pop()
        ns.append(n)
        todo += [k.n for k in s.tasks.values() if k.parent == n and k.live]
    r.emit(ev.TasksDeleted(ns=ns, by=r.by))
    more = f" with {len(ns) - 1} subtasks" if len(ns) > 1 else ""
    return Outcome(f"ok {code} deleted{more}", f"Deleted {code}")


@handles("hide")
def hide(r: Run, a: Args) -> Outcome:
    s = r.state
    it = task_at(s, a.get("ref"), r.ctx)
    mid, on = a.number("id"), a.on()
    x = next((x for x in it.thread if x.id == mid), None)
    if not x or x.by in PEOPLE:
        raise Refused("only an agent's message can be hidden")
    r.emit(ev.MessageHidden(n=it.n, id=mid, on=on, by=r.by))
    return Outcome(f"ok {'hidden' if on else 'shown'}", f"{'Hid' if on else 'Showed'} a message on {s.code(it.n)}")


@handles("due")
def later_ended(r: Run, a: Args) -> Outcome:
    """Taska's own (D115 #21): a task Later until `today` or before is back to Now, with the subtasks that followed it
    to Later."""
    if r.by != "taska":
        raise Refused("only Taska brings a task back from Later on its day")
    s = r.state
    it = task_at(s, a.get("ref", ""), r.ctx)
    code = s.code(it.n)
    if it.when != "later" or not it.later_until or it.later_until > str(a.get("today") or ""):
        return Outcome(f"ok {code} no change", "")
    r.emit(ev.LaterEnded(n=it.n, by=r.by))
    cascade(r, it, {"when": "now"}, {"when": "later"}, None)
    return Outcome(f"ok {code} back to now (its day came)", "Back to now: " + code)
