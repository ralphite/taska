"""The page's JSON interface for one project (under /p/<project>/api/):

    GET  view?cursor=           the project as the page draws it; with a cursor, only what changed since
    GET  changes?cursor=&wait=  the same, as soon as something changed (or after `wait` seconds: {"same": true})
    POST commands?cursor=       {id, commands: [...]}: changes, run once per id; the answer brings what changed
    (a file is sent as an agent sends one: POST /api/file, in agent_routes)
    GET  words?f=   POST words?f=&more=1             a voice note's words (POST waits for them; {live}: the words the
                                                     page heard as they were spoken)
    POST live-words             what a page needs to hear a recording as it is spoken (T938)
    GET  activity?n=&before=    the change log, newest first
    GET  doc?d=&t=              a big web page document's text (T756: not in the view)
    GET  picture-sizes          each picture's width and height
    POST page-log               the page's own records, into the log
    POST diagram-failed         {d, v, key, error}: a document's diagram the page could not draw, to its writer
    POST move-input, move-task  work that belongs in another project
"""

from __future__ import annotations

import logging
import os
import re
import time
from typing import TYPE_CHECKING, Any, Dict, List, Optional

from ..agent_text import log as change_log
from ..agent_text.work import next_task
from ..domain.includes import SharedNow
from ..domain.vocab import MAX_FILE, MAX_TEXT, TASKA
from ..infra import gemini
from ..infra.audio import audio_type
from ..page_api import views
from ..page_api.sync import Cursor
from ..services import live_words, organizer
from ..services.project import Project
from ..services.voice_jobs import answer as voice_answer
from .agent_routes import local_root, presence, scope_of, see_sessions
from .messages import NOT_FOUND, Request, Response, as_json, text

if TYPE_CHECKING:
    from .app import AppContext


_PHONE = re.compile(r"iPhone|Android.*Mobile")


def _view(ctx: "AppContext", req: Request, p: Project, since: Optional[Cursor]) -> Dict[str, Any]:
    """The project for the page (all of it, or what changed since the cursor), with its own facts."""
    ws = ctx.workspace
    pres = presence(p)  # first: a session found waiting on the user bumps the agents' version the cursor carries
    with p.lock:
        at = (p.news.rev, p.agents.version)
        out = ctx.pages(p).feed.view(at, p.news.boot, lambda: views.entities(p.state, p.agents, _shared(p)), since)
        out["project"] = views.project_view(p.state, p.agents, slug=p.slug, title=p.title, organizer_on=p.organizing.on,
                                            organizer_busy=sorted(p.organizing.busy), organizer_model=" + ".join(organizer.MODELS),
                                            presence=pres["agents"], work=pres["work"], db_path=p.store.path,
                                            organizer_key=gemini.key_source(), damaged=p.damaged,
                                            next_n=next_task(p.reading()))
    key = ws.key.value
    if _PHONE.search(req.header("User-Agent")):
        ws.saw_phone()
    # used on a phone (opened there, or a phone gets pushes): the first-run checklist ticks it (D115 #20)
    out["project"]["phone"] = ws.phone_seen or bool(ctx.push.subs)
    out["project"].update(base=f"{req.host()}{req.prefix}/p/{p.slug}", key=key,
                          remote=f"{ws.public}/k/{key}/p/{p.slug}" if ws.public else "",
                          lan=f"{ws.lan}/p/{p.slug}" if ws.lan else "", filesCap=ctx.access.files_cap(p.slug))
    out["server"] = {"page": ctx.page.version(), "update": ctx.status.update_ready(), "dev": not ctx.page.bundled}
    return out


def _shared(p: Project) -> Dict[str, SharedNow]:
    """The shared rules the rules' proposals change (T896), only when there are any: taken while the
    project's lock is held, as a proposal's approve does."""
    d = p.state.rules
    return p.shared_now() if d and any(x.shared for x in d.proposals) else {}


def _changed(p: Project, since: Optional[Cursor]) -> bool:
    return since is None or since.boot != p.news.boot or since.rev != p.news.rev or since.agents != p.agents.version


BLOCKED_LOOK = 2.0  # seconds: how often a waiting page has the agent sessions looked at (T711)


def _wait_news(p: Project, since: Optional[Cursor], wait: float) -> bool:
    """Wait up to `wait` seconds for news; whether there is. While a page waits, the agent sessions are looked at
    every BLOCKED_LOOK seconds (a few small reads), so one that comes to wait on the user, or stops, shows within that
    (T711); with no page waiting, nobody looks."""
    end = time.monotonic() + wait
    while True:
        see_sessions(p)  # a change bumps the agents' version: news
        left = end - time.monotonic()
        if left <= 0:
            return _changed(p, since)
        if p.news.wait_for(lambda: _changed(p, since), timeout=min(BLOCKED_LOOK, left)):
            return True


def get(ctx: "AppContext", req: Request, p: Project, sub: str) -> Optional[Response]:
    if sub == "/api/codex-notifications":
        return as_json(p.codex_notifications.status())
    if sub == "/api/view":
        return as_json(_view(ctx, req, p, Cursor.parse(req.arg("cursor"))))
    if sub == "/api/changes":  # a long wait for news: a page in the background asks with wait=0 and lets go
        since = Cursor.parse(req.arg("cursor"))
        wait = max(0, min(25, int(req.arg("wait", "25") or 25)))
        if not _wait_news(p, since, wait):
            return as_json({"cursor": req.arg("cursor"), "same": True,
                            "server": {"page": ctx.page.version(), "update": ctx.status.update_ready(),
                                       "dev": not ctx.page.bundled}})
        return as_json(_view(ctx, req, p, since))
    if sub == "/api/activity":
        n, before = min(int(req.arg("n", "300") or 300), 2000), int(req.arg("before", "0") or 0)
        with p.lock:
            return as_json(change_log.entries(p.state, n, before)[::-1])
    if sub == "/api/doc":  # a big web page's text (T756), as text: it is drawn in the page's own sandboxed frame
        with p.lock:
            d = p.state.docs.get(int(req.arg("d"))) if req.arg("d").isdigit() else None
            md = d.md if d and not d.deleted else None
        if md is None:
            return text(404, NOT_FOUND)
        return Response(200, md.encode(), "text/plain; charset=utf-8", headers={"Content-Security-Policy": "sandbox"},
                        cache="private, max-age=31536000, immutable" if req.arg("t") else "no-store")
    if sub == "/api/picture-sizes":
        return as_json({name: list(wh) for name, wh in ctx.pictures.of_folder(p.files.folder).items()})
    if sub == "/api/words":  # a voice note's words, without waiting
        fid = os.path.basename(req.arg("f"))
        with p.lock:
            job = p.voice.job(fid) if fid else None
            voice = p.state.voices.get(fid)
        if not job:
            return as_json({"ok": False, "f": fid, "error": f"no words for {fid} yet"}, 404)
        return as_json(voice_answer(fid, job, voice))
    return None


def post(ctx: "AppContext", req: Request, p: Project, sub: str) -> Response:
    if sub == "/api/codex-notifications":
        d = req.json_body(10_000)
        if not isinstance(d, dict):
            raise ValueError("expected an object")
        if d.get("enabled") is False:
            return as_json(p.codex_notifications.disable())
        return as_json(p.codex_notifications.bind(str(d.get("threadId", ""))))
    if sub == "/api/commands":
        return _commands(ctx, req, p)
    if sub == "/api/words":
        return _words(req, p)
    if sub == "/api/live-words":
        return as_json(live_words.session(p, ctx.workspace.spellings.all(), scope_of(p, req)))
    if sub == "/api/page-log":
        _page_log(ctx, req, p)
        return as_json({"ok": True})
    if sub == "/api/diagram-failed":  # T714 r1181: Taska tells the agent that wrote it
        d = req.json_body(10_000)
        if not isinstance(d, dict):
            raise ValueError("expected an object")
        cmd = {"op": "diagram-failed", **{k: d[k] for k in ("d", "v", "key", "error") if k in d}}
        lines, _ = p.run([(0, cmd)], TASKA)
        return as_json({"ok": not lines[0].startswith("err"), "result": lines[0]})
    if sub == "/api/reconnect":  # T833: bring back a session that lost its connection
        d = req.json_body(10_000)
        if not isinstance(d, dict):
            raise ValueError("expected an object")
        return as_json(ctx.workspace.reconnect(p.slug, str(d.get("sid") or ""), local_root(p, req)))
    if sub == "/api/move-input":
        d = req.json_body(10_000)
        return as_json(ctx.workspace.moves.input(p, ctx.workspace.projects.get(str(d.get("to") or "")), d.get("id")))
    if sub == "/api/move-task":
        cid = req.arg("id")[:64]
        ws, kept = ctx.workspace, ctx.pages(p).once.moves
        with ws.moves.one_at_a_time:  # a move sent again after a lost answer is done once
            done = kept.get(cid)
            if done is None:
                d = req.json_body(10_000)
                done = (ws.moves.task(p, ws.projects.get(str(d.get("to") or "")), d.get("ref"), d.get("under")), 200)
                kept.put(cid, done)
        return as_json(done[0], done[1])
    return text(404, NOT_FOUND)


def _what(c: Any) -> Dict[str, Any]:
    """A change as the log keeps it: what it does and to what, never the words in it."""
    if not isinstance(c, dict):
        return {"op": "?"}
    out: Dict[str, Any] = {k: c[k] for k in ("op", "ref", "id", "d", "n", "mode", "kind", "to", "v") if k in c and not isinstance(c[k], (dict, list))}
    out.update({k: c[k] for k in ("tags", "add", "del") if isinstance(c.get(k), list)})  # tags are labels, not words
    if isinstance(c.get("f"), dict):
        out["fields"] = {k: v for k, v in c["f"].items() if isinstance(v, (bool, int)) or k in ("status", "pri", "when", "tags", "parent")}
    return out


def _commands(ctx: "AppContext", req: Request, p: Project) -> Response:
    """Changes from the page, by you: run once per id (one sent again after a lost answer gets the first answer)."""
    body = req.json_body(MAX_FILE)
    cid = str(body.get("id") or "")[:64]
    commands: List[Any] = body.get("commands") or []
    t0 = time.monotonic()
    kept = ctx.pages(p).once.changes
    with p.lock:
        ctx.status.note_lock_wait(req, int((time.monotonic() - t0) * 1000))
        done = kept.get(cid)
        if done is None:
            lines, _ = p.run([(0, c) for c in commands if isinstance(c, dict)], "you")
            code = 400 if any(x.startswith("err") for x in lines) or len(lines) != len(commands) else 200
            done = ({"ok": code == 200, "results": lines}, code)
            if code == 200:  # every change you make, as it was done (T846 r1451: a log for product analysis)
                whats = [_what(c) for c in commands[:20]]
                ctx.log.info("page changes: " + "; ".join(" ".join(str(w.get(k)) for k in ("op", "ref", "d") if k in w)
                                                          for w in whats)[:300], extra={"f": {
                    "source": "server", "kind": "change", "project": p.slug, "via": req.via(),
                    "tab": req.header("X-Taska-Tab") or None, "commands": whats, "results": [x[:120] for x in lines[:20]]}})
            if code == 400:  # what was refused, and why (T792 r1340: three refused changes could not be told apart)
                ctx.log.warning(f"page commands refused: {'; '.join(x for x in lines if x.startswith('err'))[:300]}", extra={"f": {
                    "source": "server", "kind": "refused", "project": p.slug, "via": req.via(),
                    "commands": [_what(c) for c in commands[:20]], "results": [x[:200] for x in lines[:20]]}})
            kept.put(cid, done)
        answer, code = done
    out: Dict[str, Any] = dict(answer)
    if code == 200 and "cursor" in req.query:  # what changed comes with the answer: one trip, not two
        out["changes"] = _view(ctx, req, p, Cursor.parse(req.arg("cursor")))
    return as_json(out, code)


def _words(req: Request, p: Project) -> Response:
    """A voice note's words: waits for them a while (a failed one was tried again already: voice_jobs)."""
    fid = os.path.basename(req.arg("f"))
    path, mime = p.file_path(fid), audio_type(fid)
    with p.lock:
        job = p.voice.jobs.get(fid)
    if fid and mime and os.path.isfile(path) and not job:
        with open(path, "rb") as fh:
            p.voice.start(fid, fh.read(), mime, scope_of(p, req))
    d = req.json_body(MAX_TEXT * 4 + 1000)
    p.voice.said_live(fid, str(d.get("live") or "").strip()[:MAX_TEXT] if isinstance(d, dict) else "")
    more = bool(req.query.get("more"))
    with p.lock:
        job = p.voice.jobs.get(fid)
        if job:  # its words, or its first words while it is worked out (T687); more=1: the final words of one whose
            j = job  # first words came early
            p.news.wait_for(lambda: j.done or (not more and bool(j.early)), timeout=45)
        voice = p.state.voices.get(fid)
    return as_json(voice_answer(fid, job, voice))


def page_line(kind: str, e: Dict[str, Any]) -> str:
    """A page record's line: its words, else what it is about (T842: a request the page found slow or failed says
    which, as 108 slow ones read "page net "; a sheet, which one; a swipe, which way and what it did; any other, what
    it was done to, T846), else where it was."""
    said = e.get("msg") or (f"{e.get('why', '')} {e.get('method', '')} {e.get('url', '')}".strip() if kind == "net" else "") \
        or (f"{e.get('dir', '')} {e.get('what', '')}".strip() if kind == "swipe" else "") \
        or " ".join(str(e[k]) for k in ("what", "on", "into", "to") if e.get(k) not in (None, "")) or e.get("where") or ""
    return f"page {kind} {str(said)[:160]}"


def _page_log(ctx: "AppContext", req: Request, p: Project) -> None:
    """The page's own records (what you did, slow or failed saves, errors), into the log."""
    data = req.json_body(MAX_FILE)
    for e in (data.get("list") or [])[:500]:
        if not isinstance(e, dict):
            continue
        kind = str(e.pop("kind", "") or "action")[:40]
        level = {"error": logging.ERROR, "warn": logging.WARNING}.get(str(e.pop("level", "")), logging.INFO)
        where = re.search(r"/([A-Z]\d+)\b", str(e.get("where", "")))
        ctx.log.log(level, page_line(kind, e), extra={"f": {
            **e, "source": "page", "kind": kind, "project": p.slug, "tab": req.header("X-Taska-Tab") or None, "who": "you",
            "task": where.group(1) if where else None, "via": req.via()}})
        if kind == "error" and level == logging.ERROR:
            ctx.page_bugs.seen(e, p.slug, ctx.page.version(), ctx.workspace.projects.get("taska"))
