"""The organizer (optional, Gemini): turns what you said into task changes, one input at a time, oldest first.

The model decides what to change and writes it in the agents' command language; the commands check and apply it,
so every change traces back to the input. With no key, inputs wait for the coding agent instead.
"""

from __future__ import annotations

import base64
import logging
import os
import queue
import re
import sys
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from ..agent_text import render
from ..agent_text.language import parse
from ..agent_text.organizer_text import AS_SAID_LABEL, INSTRUCTIONS
from ..domain import events as ev, input_states, rules, skills
from ..domain.form_migration import old_choices
from ..domain.input_states import transient
from ..domain.model import Input
from ..domain.text import hm
from ..domain.vocab import CLOSED, TEXT_VERBS, Refused
from ..domain.voices import for_agents, one_line, words_of
from ..infra import gemini
from .project import Project


def context(p: Project, inp: Input) -> str:
    """What the organizer reads with an input: the open tasks, the rules, the task it is about, and the input."""
    st = p.state
    rows = [render.line(st, i) for i in rules.by_priority(st.live_tasks()) if i.status not in CLOSED][:600]
    listed = skills.listing(p.skills(), "")
    out = ["Open tasks:\n" + ("\n".join(rows) if rows else "(none yet)"), "Project rules:\n" + render.rules_text(st, p.shared_texts())
           + ("\n\n" + listed if listed else "")]
    rd = p.reading()
    if inp.scope in st.tasks:
        out.append("Scope task (the input is about this one):\n" + render.card(rd, st.tasks[inp.scope]))  # type: ignore[index]
    scope = f" [scope: {st.code(inp.scope)}]" if inp.scope else " [no scope: whole project]"
    if inp.history:
        out.append("This is an update to an existing input, not a new submission. The latest text is authoritative. "
                   "Update its linked tasks where relevant instead of duplicating them. Preserve unrelated work. "
                   "Do not repeat completed external actions. The coding agent must see the update: include pass.")
        out.append("Previous input text:\n" + inp.history[-1].text)
        out.append("Linked tasks:\n" + "\n".join(render.card(rd, st.tasks[n]) for n in inp.touched if n in st.tasks))
    # T697 r(D121): a voice note's tidied words are what the body is written from; its words word for word come only
    # to judge whether something was misheard
    said = for_agents(st, inp.text, inp.files, as_said=True, said_as=AS_SAID_LABEL)
    used = skills.applied(one_line(st, inp.text, inp.files), rd.skills)  # T821: a skill the user applied to it
    out.append(f"New input {inp.id} at {hm(inp.t)}{scope}:\n{said or '(no text)'}" + ("\n" + "\n".join(used) if used else ""))
    return "\n\n".join(out)


PARALLEL = int(os.environ.get("TASKA_ORGANIZE_PARALLEL", 4))  # inputs organized at the same time
# T684 (Yadong, #9933): each input is asked of both models at once, and the first good answer is the plan.
# T783 (Yadong, r1335): gemini-4-hydrogen in place of 3.1 Pro (D135: on 20 real inputs judged 4.80 against 4.05,
# none needing a fix, median 3.2 s against 6.5 s, no failure in 40 calls); 3.8 Flash stays as the second.
MODELS = [m.strip() for m in os.environ.get("TASKA_ORGANIZER_MODELS", "gemini-4-hydrogen,gemini-3.8-flash").split(",") if m.strip()]


def echo(p: Project, inp: Input, c: Any) -> bool:
    """A message from the organizer on the task the input was said in (T703, r1144, #10330), or on the task its plan
    just made from it (T714, r1167): the user's own words and files are already there (tidied); with nothing to do
    they stay as said, and anything to do is done by changing things, never by writing them again in a message. So
    no organizer message goes on that task; it is dropped here. The one exception is a question to the user (ask, with
    its choices): when the organizer is unsure, it asks there, so its doubt is seen, not dropped (T714 #10594)."""
    if not isinstance(c, dict) or c.get("op") != "say" or c.get("kind") == "ask":
        return False
    ref = str(c.get("ref") or "").strip()
    num = re.fullmatch(r"[A-Za-z]?(\d+)", ref)
    if ref == "$" or (num and int(num.group(1)) > p.state.max_n):
        return True  # on a task this plan makes from the input: it already shows the input's words and files (T714)
    if inp.scope is None:
        return False
    try:
        return rules.task_at(p.state, c.get("ref") or "").n == inp.scope
    except Refused:
        return False


def unclosed(p: Project, scope: Optional[int], cmd: Tuple[int, Any]) -> Tuple[int, Any]:
    """A reply on a task is for the agent on it, who reads it and decides (T760, Yadong r1278 r1281): the organizer
    never changes that task's status (done, drop, open ...) from it; its other changes (priority, Now/Later) stay."""
    no, c = cmd
    if not isinstance(c, dict) or c.get("op") != "set" or "status" not in (c.get("f") or {}):
        return cmd
    try:
        if rules.task_at(p.state, c.get("ref") or "").n != scope:
            return cmd
    except Refused:
        return cmd
    rest = {k: v for k, v in c["f"].items() if k != "status"}
    return (no, dict(c, f=rest) if rest else None)


def first_plan(parts: List[Dict[str, Any]], think: int) -> str:
    """The plan of whichever model answers first with words; an empty or failed answer waits for the other. Every
    model failed: the first failure (a busy service is asked again later by the organizer)."""
    done: "queue.Queue[Tuple[Optional[str], Optional[Exception]]]" = queue.Queue()

    def one(model: str) -> None:
        try:
            done.put((gemini.ask("organizer", INSTRUCTIONS, parts, think=think, model=model), None))
        except Exception as ex:  # one failing must not lose the other's answer
            done.put((None, ex))

    for m in MODELS:
        threading.Thread(target=one, args=(m,), daemon=True).start()
    errors: List[Exception] = []
    for _ in MODELS:
        plan, err = done.get()
        if plan and plan.strip():
            return plan
        if err is not None:
            errors.append(err)
    if errors:
        raise errors[0]
    return ""


_MARKS = re.compile(r"(?im)^\s*(pass|guess\b.*)\s*$")  # the plan's own marks, not commands
AGAIN = ("Taska refused part of the plan you wrote, so nothing of it was done yet:\n{errors}\n\nYour plan was:\n{plan}\n\n"
         "Write the whole plan again with these fixed (the same marks: pass, guess), nothing else.")


def plan_commands(plan: str) -> List[Tuple[int, Any]]:
    """The commands of a plan, as the command language reads them (its marks taken out)."""
    return parse(indent_strays(_MARKS.sub("", plan)))


def plan_errors(plan: str) -> List[str]:
    """What Taska refuses in a plan before running anything: its grammar, and choices written as lines in an ask
    (T926 r1546: "T926 P0 #Taska bug" was refused as a type, and the input was left with nothing done)."""
    out: List[str] = []
    for no, c in plan_commands(plan):
        if isinstance(c, Refused):
            out.append(f"line {no}: {c}")
        elif c.get("op") == "say" and c.get("kind") == "ask" and old_choices(str(c.get("text") or "")) is not None:
            out.append(f"line {no}: choices to tap are a form now (a ```form block), not \"- ( )\" lines")
    return out


def checked_plan(parts: List[Dict[str, Any]], think: int, plan: str) -> str:
    """A plan Taska would refuse part of is written again once, with what was wrong, as an agent sends again what
    Taska refused (T910, T926); the second plan is taken even if it is still wrong, and its errors are reported."""
    errors = plan_errors(plan) if plan.strip() else []
    if not errors:
        return plan
    try:
        again = first_plan(parts + [{"text": AGAIN.format(errors="\n".join(errors), plan=plan)}], think)
    except Exception:  # the service failing now must not lose the first plan
        return plan
    return again if again.strip() else plan


class Organizer(threading.Thread):
    def __init__(self, project: Project, clock: Any = time.time):
        super().__init__(daemon=True)
        self.p = project
        self.clock = clock
        self.later: Dict[str, Tuple[float, int]] = {}  # an input the service could not take yet: when to ask again, tries

    def due(self, inp: Input) -> bool:
        """An input to organize now: for the organizer (input_states: not organized yet, or failed only because the
        service was busy, slow or out of reach; T424: Taska asks again by itself, the user never has to press Retry),
        and not waiting to be asked again (`later`: a busy answer just now, kept in memory; the input stays queued)."""
        if input_states.state_of(inp, True, ()) not in input_states.FOR_ORGANIZER:
            return False
        return self.later.get(inp.id, (0.0, 0))[0] <= self.clock()

    def nap(self) -> float:
        """How long to wait for news: until the next input is to be asked again, at most 30 s."""
        now = self.clock()
        return max(1.0, min([30.0] + [until - now for until, _ in self.later.values() if until > now]))

    def run(self) -> None:
        """Inputs are organized several at once, as they come (T684: one at a time was not needed), at most
        PARALLEL; each in its own thread, the oldest first."""
        p = self.p
        while True:
            with p.lock:
                while True:
                    if p.gone:  # the project was deleted: its organizer stops; restoring it starts a new one
                        return
                    room = PARALLEL - len(p.organizing.busy)
                    todo = [i for i in rules.pending(p.state) if i.id not in p.organizing.busy and self.due(i) and not p.held(i)]
                    if todo and room > 0:
                        break
                    p.news.wait(timeout=self.nap())
                for inp in sorted(todo, key=lambda i: i.number)[:room]:
                    p.organizing.busy.add(inp.id)
                    threading.Thread(target=self.organize, args=(inp.id,), daemon=True).start()
                p.news.bump()

    def organize(self, rid: str) -> None:
        p, t0 = self.p, time.time()
        with p.lock:  # changes may land while the request is made
            inp = p.state.inputs[rid]
            version = inp.v
            parts: List[Dict[str, Any]] = [{"text": context(p, inp)}]
            files = list(inp.files)
            heard = {f.f: words_of(p.state, f.f) for f in files}  # a voice note without words goes as its audio
            scope, had_history = inp.scope, bool(inp.history)
            reply = scope in p.state.tasks  # a reply on a task: for the agent on it (T760)
        err: Optional[str] = None
        try:
            for f in files:
                path = p.file_path(f.f)
                mime = f.mime or ""
                if mime.startswith("image/") or (mime.startswith("audio/") and not heard[f.f]):
                    if os.path.getsize(path) < 12 * 1024 * 1024:
                        with open(path, "rb") as fh:
                            parts.append({"inline_data": {"mime_type": mime.split(";")[0], "data": base64.b64encode(fh.read()).decode()}})
            think = int(os.environ.get("TASKA_THINK", "512"))
            plan = checked_plan(parts, think, first_plan(parts, think))
            if not plan.strip():  # an empty answer (MALFORMED_RESPONSE and the like) is not "no changes needed"
                err = "Gemini gave an empty answer"
        except Exception as ex:
            plan, err = "", str(ex)
        with p.lock:
            p.organizing.busy.discard(rid)
            current = p.state.inputs[rid]
            if current.v != version or current.moved or current.acked:
                p.news.bump()  # a plan made for older words must not overwrite or handle the newer input
                return
            if err:
                print(f"[organizer] {time.strftime('%Y-%m-%d %H:%M:%S')} {p.slug} {rid} failed: {err[:300]}",
                      file=sys.stderr, flush=True)
                if transient(err):  # asked again later, longer each time (up to 10 min); the input stays waiting
                    tries = self.later.get(rid, (0.0, 0))[1] + 1
                    self.later[rid] = (self.clock() + min(600, 15 * 2 ** (tries - 1)), tries)
                    p.news.bump()
                    return
                p.emit(ev.Organized(src=rid, ok=False, msg=err, by="org"))
                return
            self.later.pop(rid, None)
            keep = had_history or reply or bool(re.search(r"(?im)^\s*pass\s*$", plan))
            guessed = re.search(r"(?im)^\s*guess\s+(\S.*)$", plan)  # T868: where it filed it is a guess, and why
            commands = plan_commands(plan)
            commands = [(no, c) for no, c in commands if not echo(p, current, c)]
            if reply:
                commands = [(no, c) for no, c in (unclosed(p, scope, c) for c in commands) if c is not None]
            if keep:  # the input is for the coding agent: changes may be made, but it stays in the inbox
                commands = [(no, c) for no, c in commands if isinstance(c, Refused) or c.get("op") != "ack"]
            lines, labels = p.run(commands, "org", src=rid, keep=keep)
            bad = [x for x in lines if x.startswith("err")]
            if keep and not reply and not had_history and not bad and not p.state.inputs[rid].touched:
                # dev2 T76 (r313): every input said to the whole project ends in a task. A question for the agent that the
                # model only passed on (`pass` and nothing else, as r312 and r313 were) gets one, in its first words,
                # so the agent does not have to make it (an agent's own task would wait as a proposal)
                more, made = p.run([(0, {"op": "new", "title": fallback_title(p.state, current), "body": "",
                                         "pri": "P1", "when": "now"})], "org", src=rid, keep=True)
                lines, labels = lines + list(more), list(labels) + list(made)
                bad = [x for x in lines if x.startswith("err")]
            if not p.state.inputs[rid].acked and not bad and not keep:
                p.emit(ev.InputsAcked(ids=[rid], by="org"))
            noted = f"Added to {p.state.code(scope)}" if scope in p.state.tasks else "No changes needed"
            msg = " · ".join(labels) if labels else ("" if keep else noted)
            if keep:
                msg = (msg + " · " if msg else "") + "Left for agent"
            if bad:
                msg += " · Some commands failed: " + "; ".join(bad)
            guess = guessed.group(1).strip()[:200] if guessed and labels else None
            p.emit(ev.Organized(src=rid, ok=not bad, msg=msg, plan=plan, keep=keep, changed=bool(labels), guess=guess,
                                ms=int((time.time() - t0) * 1000), by="org"))
            logging.getLogger("taska").info(f"organized {rid}: {msg}"[:300], extra={"f": {  # T846: what it did, in the log
                "source": "server", "kind": "organized", "project": p.slug, "input": rid, "ok": not bad, "kept": keep,
                "ms": int((time.time() - t0) * 1000)}})


def fallback_title(st: Any, inp: Input) -> str:
    """The title of the task made for an input the model only passed on: its first sentence, at most 60 characters
    (the task shows the input's own words, files and voice notes with it)."""
    first = one_line(st, inp.text, inp.files).strip() or "Input " + inp.id
    sentence = re.split(r"(?<=[。？！?!])", first, maxsplit=1)[0].strip() or first
    return sentence if len(sentence) <= 60 else sentence[:59].rstrip() + "…"


# a line that starts a command: new, ack, pass, or a task or document code ($ is the task made just before)
_HEAD = re.compile(r"(?i)(new|ack|pass)\b|\$|[A-Za-z]?\d+\b")


def indent_strays(plan: str) -> str:
    """T623: the model sometimes writes a body or a message over several lines and leaves the later ones unindented,
    which the command language reads as commands of their own (unknown command). A line that starts no command, after a
    command that takes text, is that command's text."""
    out: List[str] = []
    takes_text = False
    for line in plan.split("\n"):
        if line.strip() and not line[:1].isspace() and not line.startswith(("```", "#")):
            if _HEAD.match(line):
                word, _, rest = line.strip().partition(" ")
                verb = rest.split(" ", 1)[0].lower()
                takes_text = word.lower() == "new" or verb in TEXT_VERBS or verb in ("doc", "html")
            elif takes_text:
                line = "  " + line
        out.append(line)
    return "\n".join(out)


class Organizers:
    """One organizer per project, when a key is set."""

    def __init__(self, enabled: bool):
        self.enabled = enabled

    def start(self, p: Project) -> None:
        if self.enabled:
            Organizer(p).start()
