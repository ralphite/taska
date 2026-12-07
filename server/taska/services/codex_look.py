"""T810 r1554: a Codex thread on a task that asked to run a command and has logged nothing for a minute either waits for
the user's approval (Codex logs nothing while it waits) or runs a long command. Taska's computer use looks at the Codex
app to tell which, once per command, and only looks: the approval stays the user's (Yadong #14698). What it saw waiting
goes to agent_sessions.seen_waiting, so the task shows the thread waiting on the user, needs you after a minute and is
pushed after three, as for the other apps. Computer use acts only while the user leaves the Mac alone; until then
Taska looks again on a later round."""

from __future__ import annotations

import re
import threading
from typing import Callable, Dict, Iterable, Optional, Protocol

from ..infra import agent_sessions
from .computer import Outcome
from ..infra.agent_sessions import Session


class Looks(Protocol):  # services.computer.Computer, as this uses it
    def can(self) -> Optional[str]: ...

    def do(self, goal: str, who: str = ..., task: str = ...) -> Outcome: ...

SILENT = 60  # seconds a command may go without a log line before Taska looks
TRIES = 2  # looks at one command at most (one that could not finish, as the user came back, is tried once more)
GOAL = ('In the Codex app, open the conversation "{title}" (folder {folder}) from the list of conversations and look at '
        "it. Tell whether it is waiting for the user to approve something it wants to do: a prompt with buttons such "
        "as Approve, Allow, Run or Deny. Only look: do not click any of those buttons, do not type and do not send "
        'anything. End with one line, either "WAITING: <what it asks to do>" or "NOT WAITING".')
_WAITING = re.compile(r"(?<!NOT )\bWAITING:\s*(.+)", re.I)


def verdict(said: str) -> Optional[str]:
    """What the thread waits on, from the words computer use ended with (None: it does not wait)."""
    if re.search(r"\bNOT WAITING\b", said, re.I):
        return None
    m = _WAITING.search(said)
    return m.group(1).strip().split("\n")[0][:160] or "an approval" if m else None


def _background(fn: Callable[[], None]) -> None:
    threading.Thread(target=fn, daemon=True).start()


class CodexLook:
    def __init__(self, computer: Looks, start: Callable[[Callable[[], None]], None] = _background) -> None:
        self.computer, self.start = computer, start
        self.tries: Dict[str, tuple] = {}  # thread -> (the command it looked at, how many looks)

    def check(self, sessions: Iterable[Session], task_of: Callable[[str], Optional[str]], now: float) -> Optional[str]:
        """Start a look at one Codex thread that may wait on the user (in the background) -> its id (None: none now)."""
        sessions = list(sessions)
        calls = {s.id: s.call for s in sessions if s.agent == "codex"}
        for sid in [k for k, v in agent_sessions.seen_waiting.items() if calls.get(k) != v[0]]:
            agent_sessions.seen_waiting.pop(sid, None)  # that command was answered, or the thread is gone
        for s in sessions:
            if s.agent != "codex" or s.status != "busy" or not s.call or now * 1000 - s.since < SILENT * 1000:
                continue
            call, n = self.tries.get(s.id, ("", 0))
            n = n if call == s.call else 0
            if n >= TRIES:
                continue
            task = task_of(s.id)
            if task is None:  # not working for any project here
                continue
            if self.computer.can() is not None:  # the user is at the Mac, or it does another goal: a later round
                return None
            self.tries[s.id] = (s.call, n + 1)
            self.start(lambda s=s, task=task: self._look(s, task))
            return s.id
        return None

    def _look(self, s: Session, task: str) -> None:
        out = self.computer.do(GOAL.format(title=s.name or s.id, folder=s.cwd or "unknown"), "taska", task)
        what = verdict(out.said) if out.done else None
        if what:
            agent_sessions.seen_waiting[s.id] = (s.call, what)
        elif out.done:
            self.tries[s.id] = (s.call, TRIES)  # it looked: not waiting, so not again for this command
