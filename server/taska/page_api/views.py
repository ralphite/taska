"""The page's view of a project: its tasks, inputs and documents as the page draws them (with the facts the page's
rules need: what waits on the user, whether they spoke last, who read it, what organizing did, what deleting an input
would take), and the project's own facts (agents, what can be undone, what is in Deleted).

Keys are the page's (camelCase); the shapes are this version's own page interface.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Mapping, Optional

from ..domain import forms, rules, sections, versions
from ..domain.includes import SharedNow
from ..domain.history import DeletionPlan, Filing, deletions, filings, undoable
from ..domain.model import Answer, Comment, Doc, FileRef, Input, Task, Message, Voice
from ..domain.state import ProjectState
from ..domain.vocab import Refused
from ..services.agents import AgentActivity

View = Dict[str, Any]


def file_view(f: FileRef) -> View:
    """A file by its name; a voice note's words are its record's (voice_view), read by its file."""
    out: View = {"f": f.f, "name": f.name}
    for k in ("mime", "size", "at"):  # at: a voice note's place in the words of the input it is in (T838)
        v = getattr(f, k)
        if v is not None:
            out[k] = v
    return out


def voice_view(v: Voice) -> View:
    """A voice note's words (T682): the one record every place that shows the note reads."""
    out: View = {"f": v.f, "state": v.state, "said": v.said, "tidied": v.tidied}
    if v.early:
        out["early"] = v.early
    if v.err:
        out["err"] = v.err
    if v.fixed:
        out["fixed"] = v.fixed
    return out


def message_view(m: Message) -> View:
    out: View = {"id": m.id, "by": m.by, "kind": m.kind, "text": m.text, "t": m.t, "src": m.src,
                 "files": [file_view(f) for f in m.files]}
    if m.ses:
        out["ses"] = m.ses
    if m.to:
        out["to"] = list(m.to)
    if m.edited:
        out["edited"] = m.edited
    if m.change:
        out["change"] = True
    if m.hidden:
        out["hidden"] = True
    # T910: an ask's forms and its state as a record, what you answered; a reply of yours, what it answers
    if m.form:
        out["form"] = forms.rows(m.form)
    if m.state:
        out["state"] = m.state
    if m.answer:
        out["answer"] = answer_view(m.answer)
    if m.answers:
        out["answers"] = [a.to_row() for a in m.answers]
        out["note"] = m.note
    return out


def answer_view(a: Answer) -> View:
    out: View = {"values": dict(a.values), "t": a.t}
    if a.words:
        out["words"] = a.words
    if a.reply is not None:
        out["reply"] = a.reply
    return out


def task_view(st: ProjectState, agents: AgentActivity, it: Task) -> View:
    w = rules.waiting(it)
    out: View = {"n": it.n, "code": st.code(it.n), "tags": list(it.tags), "group": it.group, "after": list(it.after), "title": it.title, "body": it.body, "pri": it.pri,
                 "when": it.when, "status": it.status, "parent": it.parent, "next": it.next, "srcs": list(it.srcs),
                 "mergedInto": it.merged_into, "archived": it.archived, "t0": it.t0, "t1": it.t1, "by": it.by,
                 "thread": [message_view(m) for m in it.thread],
                 "wait": {"id": w.id, "kind": w.kind, "text": w.text, "by": w.by, "ses": w.ses,
                          "files": [file_view(f) for f in w.files], "form": forms.rows(w.form)} if w else None,
                 "talked": rules.talked(st, it)}
    if it.agent:
        out["agent"] = {"by": it.agent.by, "t": it.agent.t, "ses": it.agent.ses}
    if it.n in agents.stuck and it.status == "doing":
        out["stuck"] = True  # T898: in progress, and no session is on it
    if it.later_until:
        out["later_until"] = it.later_until
    if it.rank is not None:
        out["rank"] = it.rank
    if it.decided:
        d = it.decided
        out["decided"] = {"from": d.from_, "to": d.to, "msg": d.msg, "t": d.t}
    reads = agents.reads.get(it.n)
    if reads:
        out["readBy"] = {k: int(v * 1000) for k, v in reads.items()}
    return out


def input_view(inp: Input, filing: Optional[Filing], plan: Optional[DeletionPlan]) -> View:
    out: View = {"id": inp.id, "t": inp.t, "by": inp.by, "text": inp.text, "scope": inp.scope,
                 "files": [file_view(f) for f in inp.files], "acked": inp.acked, "touched": list(inp.touched),
                 "org": None, "seq": inp.seq, "v": inp.v}
    if inp.org:
        o = inp.org
        out["org"] = {"ok": o.ok, "msg": o.msg, "t": o.t, "keep": o.keep, "changed": bool(o.changed), "undone": o.undone}
        if o.guess:  # T868: where it was filed is the organizer's guess, and why
            out["org"]["guess"] = o.guess
    if inp.kind:
        out["kind"] = inp.kind
    if inp.q:
        out["q"] = inp.q
    if inp.history:
        out["history"] = [{"text": h.text, "t": h.t, "mode": h.mode} for h in inp.history]
        out["updated"] = inp.updated
    if inp.moved:
        out["moved"] = {"to": inp.moved.to, "as": inp.moved.as_}
    if filing:
        out["filing"] = {"can": filing.can, "what": filing.what, "why": filing.why}
    if plan:
        out["deletion"] = {"go": list(plan.go), "keep": [list(k) for k in plan.keep]}
    return out


def comment_view(c: Comment) -> View:
    out: View = {"id": c.id, "key": c.key, "th": c.th, "quote": c.quote, "text": c.text, "by": c.by, "t": c.t,
                 "files": [file_view(f) for f in c.files]}
    if c.edited:
        out["edited"] = c.edited
    if c.ses:
        out["ses"] = c.ses
    return out


def rules_view(st: ProjectState, d: Doc, shared: Mapping[str, SharedNow] = {}) -> View:
    """The rules document's own facts (T693): its versions (who, when, every why, the text each left) and its
    proposals (what each would make of the text now, its thread). One on a shared rule (T896) says which, and is
    about that rule's text now (`was`), its version the shared rule's."""
    vs = versions.versions(st, d)
    props: List[View] = []
    for p in d.proposals:
        sr = shared.get(p.shared) if p.shared else None
        row: View = {"id": p.id, "by": p.by, "t": p.t, "why": p.why, "state": p.state,
                     "on": (sr.versions.get(p.base, 0) if sr else 0) if p.shared else versions.version_of_write(st, d, p.base),
                     "comments": [comment_view(c) for c in rules.proposal_comments(d, p.id)]}
        for k in ("ses", "src", "decided", "note"):
            if getattr(p, k):
                row[k] = getattr(p, k)
        was = (sr.md if sr else "") if p.shared else d.md
        if p.shared:
            row["shared"], row["was"] = {"slug": p.shared, "name": sr.name if sr else p.sname}, was
        if p.state == "wait":
            try:
                row["md"] = sections.apply(was, p.edits)
            except Refused as ex:  # it no longer applies: it goes back to its agent at the next write (or its approve)
                row["md"], row["note"] = was, str(ex)
        props.append(row)
    return {"kind": "rules", "proposals": props,
            "history": [{"v": x.v, "by": x.by, "t0": x.t0, "t": x.t, "md": x.md, "whys": x.whys, "srcs": x.srcs,
                          "seq": x.seqs[-1], **({"restored": x.restored} if x.restored else {}),
                          **({"p": x.p} if x.p else {}), **({"ses": x.ses} if x.ses else {})} for x in vs]}


# T756: a web page bigger than this is not in the project's view: the page asks for it when it is opened (GET
# api/doc), so the project opens fast over a slow connection. T792: ten pages of 85 KB each, their sounds no longer
# written into them (T790), made the view 1.5 MB; a page is seldom opened, so all but a small one waits to be asked for.
BIG_PAGE = 50_000


def doc_view(d: Doc, st: Optional[ProjectState] = None, shared: Mapping[str, SharedNow] = {}) -> View:
    blocks, detached = rules.doc_view(d)
    more = rules_view(st, d, shared) if st is not None and d.is_rules else {}
    big = d.fmt == "html" and len(d.md) > BIG_PAGE
    if big:
        more["size"] = len(d.md)
    return {**more, "d": d.d, "n": d.n, "title": d.title, "md": "" if big else d.md, "t0": d.t0, "t1": d.t1, "by": d.by,
            "versions": d.versions, "fmt": d.fmt or "md",
            "blocks": [{"key": b.key, "kind": b.kind, "text": b.text, "comments": [comment_view(c) for c in b.comments]}
                       for b in blocks],
            "detached": [{"key": t.key, "quote": t.quote, "comments": [comment_view(c) for c in t.comments]} for t in detached],
            "whole": [comment_view(c) for c in rules.doc_whole(d)], "unanswered": rules.doc_unanswered(d),
            "resolved": dict(d.resolved), "form": forms.rows(d.form),
            **({"answer": answer_view(d.answer)} if d.answer else {})}


def deleted_inputs(st: ProjectState) -> List[View]:
    """Deleted inputs, newest deletion first, with what went with them."""
    rows = sorted((i for i in st.inputs.values() if i.deleted), key=lambda i: -(i.deleted.seq if i.deleted else 0))

    def task(n: int) -> View:
        it = st.tasks[n]
        return {"n": n, "code": st.code(n), "title": it.title, "tags": list(it.tags)}

    out: List[View] = []
    for i in rows:
        gone = i.deleted
        assert gone is not None
        out.append({"id": i.id, "t": i.t, "at": gone.t, "text": i.text, "files": len(i.files), "scope": i.scope,
                    "tasks": [task(n) for n in gone.ns if n in st.tasks],
                    "kept": [dict(task(n), why=why) for n, why in gone.kept if n in st.tasks]})
    return out


def deleted_things(st: ProjectState) -> List[View]:
    """Tasks and documents deleted by themselves, newest first."""
    tasks = [{"kind": "task", "n": g.ns[0], "code": st.code(g.ns[0]), "title": st.tasks[g.ns[0]].title, "at": g.t,
              "more": len(g.ns) - 1}
             for g in st.deleted_groups if g.ns and g.ns[0] in st.tasks and st.tasks[g.ns[0]].deleted == "#task"]
    docs = [{"kind": "doc", "d": d.d, "title": d.title, "at": d.deleted, "on": st.code(d.n) if d.n in st.tasks else ""}
            for d in st.docs.values() if d.deleted]
    return sorted(tasks + docs, key=lambda x: str(x["at"]), reverse=True)


def home_short(path: str) -> str:
    home = os.path.expanduser("~")
    return "~" + path[len(home):] if path == home or path.startswith(home + os.sep) else path


def entities(st: ProjectState, agents: AgentActivity, shared: Mapping[str, SharedNow] = {}) -> Dict[str, List[View]]:
    """Every task, input and document the page shows, and the words of every voice note; `shared`: the shared rules
    as the rules' proposals on them read them (T896)."""
    plans = deletions(st)
    filed = filings(st)
    return {
        "tasks": [task_view(st, agents, it) for it in st.tasks.values() if not it.deleted],
        "inputs": [input_view(i, filed.get(i.id), plans.get(i.id)) for i in st.inputs.values() if not i.deleted],
        "docs": [doc_view(d, st, shared) for d in st.docs.values()
                 if not d.deleted and not (st.tasks[d.n].deleted if d.n in st.tasks else None)],
        "voices": [voice_view(v) for v in st.voices.values()],
    }


def project_view(st: ProjectState, agents: AgentActivity, *, slug: str, title: str, organizer_on: bool,
                 organizer_busy: List[str], organizer_model: str, presence: List[View], work: bool,
                 db_path: str, organizer_key: Optional[Dict[str, str]] = None, damaged: int = 0,
                 next_n: Optional[int] = None) -> View:
    """The project's own facts: its name, who is around, what can be undone, what is in Deleted, and (only when there
    were any) how many changes were skipped when it opened (T806 #3)."""
    return {**({"damaged": damaged} if damaged else {}), "slug": slug, "title": title, "icon": st.icon, "width": len(str(st.max_n)), "file": home_short(db_path),
            "organizer": {"on": organizer_on, "model": organizer_model, "busy": organizer_busy,
                          "key": organizer_key or {"from": "", "tail": ""}},
            "agents": presence, "work": work, "agentsVersion": agents.version,
            **({"next": next_n} if next_n is not None else {}),  # the task /next gives next (T915: marked on the list)
            "undo": [{"seq": u.seq, "n": u.n, "f": u.f, "was": u.was, "t": u.t} for u in undoable(st)],
            "deletedInputs": deleted_inputs(st), "deleted": deleted_things(st)}
