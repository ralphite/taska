"""One project at run time, put together from its parts: its stored changes (`store`), its files, who waits for its
news (`news`), what agents do in it (`agents`), its voice notes being worked out (`voice`) and what the organizer is
doing (`organizing`). One lock for all of them: a change and what follows from it are seen whole.

Every change goes through `emit`: into the store, then those waiting for news hear it. Command handlers see the
project through `commands.base.Changes`, which this implements by handing each question to the part that knows.
"""

from __future__ import annotations

import os
import sys
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Protocol, Sequence, Set, Tuple

from ..agent_text.render import Reading
from ..commands.base import Run, Taken
from ..commands.history import hold
from ..commands.run import Command, run_all
from ..domain import events as ev, guard, holds
from ..domain import includes
from ..domain.includes import SharedNow
from ..domain.model import Input, SectionEdit
from ..domain.rules import Held
from ..domain.state import ProjectState
from ..domain.vocab import Refused
from ..infra.files import FileStore
from ..infra.logs import log
from .agents import AgentActivity
from .codex_notifications import CodexNotifications
from .waker import Waker
from .news import News
from .store import ProjectStore
from .voice_jobs import VoiceJobs


class Shared(Protocol):
    """What a project asks of the workspace it is in."""

    def remember_spelling(self, wrong: str, right: str) -> None: ...

    def note_voice_fix(self, wrong: str, right: str, **where: Any) -> None: ...

    def input_moving(self, slug: str, rid: str) -> bool: ...

    def changed(self, slug: str) -> None: ...

    def shared_texts(self) -> Dict[str, str]:
        """Each shared rule's text, by its name (T779): what a project's rules put in by a line `{{name}}`."""
        ...

    def skills(self) -> Dict[str, str]:
        """The skills (T821), by name: their text as it was last changed, read without any lock."""
        ...

    def shared_now(self) -> Dict[str, SharedNow]:
        """Each shared rule as a proposal on it reads it (T896), by its address."""
        ...

    def take_shared(self, slug: str, edits: List[SectionEdit], base: int, why: str, by: str, ses: str) -> Taken:
        """A proposal on a shared rule approved (T896): see commands.base.Changes.take_shared."""
        ...


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


@dataclass
class Organizing:
    """What the organizer is doing here: whether it runs, and the inputs it is working on now (several at once, T684)."""

    on: bool = False
    busy: Set[str] = field(default_factory=set)


class Project:
    def __init__(self, folder: str, slug: str, shared: Optional[Shared] = None):
        self.folder = os.path.abspath(folder)
        self.slug = slug  # its address and folder name: never changes
        self.shared = shared
        self.lock = threading.RLock()
        self.damaged = 0  # changes skipped when it opened (_warn)
        self.store = ProjectStore(self.folder, self.lock, self._warn)
        self.files = FileStore(self.folder)
        self.news = News(self.lock, rev=self.store.count)
        self.gone = False  # deleted while this ran
        self.holds_shared = False  # one of the shared rules (T779): it keeps only its rules document
        self.organizing = Organizing()
        self.agents = AgentActivity(self.store.db, self.state, changed=self.news.wake, gone=lambda: self.gone)
        self.given_inputs = holds.Given()  # T888: the inputs /next gave each session
        self.voice = VoiceJobs(self)
        self.codex_notifications = CodexNotifications(self)
        self.waker = Waker(self)  # T762: wakes the Antigravity session that runs it

    def _warn(self, seq: int, what: str) -> None:
        """A change in the log that could not be read or applied when the project opened: skipped. Logged, and counted
        for the page, which says so (T806 #3: it was only printed, and a task gone from the page went unnoticed)."""
        self.damaged += 1
        print(f"taska: {self.slug}: change {seq} {what}", file=sys.stderr)
        log.error(f"change {seq} skipped: {what}"[:300], extra={"f": {"source": "server", "kind": "replay",
                                                                      "project": self.slug, "seq": seq}})

    # -- reading -------------------------------------------------------------------

    @property
    def state(self) -> ProjectState:
        return self.store.state

    @property
    def title(self) -> str:
        """What the project is called: any name; its address was made from it once."""
        return self.state.title or self.slug

    def shared_texts(self) -> Dict[str, str]:
        """The shared rules a line of this project's rules can put in, by name (T779)."""
        return self.shared.shared_texts() if self.shared and not self.holds_shared else {}

    def skills(self) -> Dict[str, str]:
        """The skills the user may apply to what they say (T821), by name."""
        return self.shared.skills() if self.shared and not self.holds_shared else {}

    def shared_now(self) -> Dict[str, SharedNow]:
        """The shared rules a proposal here can change, by address (T896); what its waiting ones would make of them."""
        return self.shared.shared_now() if self.shared and not self.holds_shared else {}

    def held(self, inp: Input) -> bool:
        return self.voice.held(inp)

    @property
    def held_fn(self) -> Held:
        return self.voice.held

    def reading(self, file_ref: Optional[Callable[[str], str]] = None) -> Reading:
        return Reading(state=self.state, held=self.voice.held, organizer_on=self.organizing.on,
                       file_ref=file_ref or self.file_path, file_path=self.file_path, skills=self.skills(),
                       holder=lambda it: self.agents.holder(self.state, it))

    def file_path(self, fid: str) -> str:
        return self.files.path(fid)

    # -- changing ---------------------------------------------------------------------

    def emit(self, event: ev.Event) -> None:
        """One change: into the store; whoever waits for news hears it."""
        with self.lock:
            if self.gone:
                raise Refused(f"project {self.slug} was deleted")
            event.t = now_iso()
            self.store.commit(event)
            if not self.store.holding:  # a changeset's changes are told when it is written
                self._tell([event])

    def _tell(self, events: Sequence[ev.Event]) -> None:
        """Changes written: whoever waits for news hears them."""
        self.news.bump()
        for event in events:
            self.codex_notifications.on_event(event)
            self.waker.on_event(event)
        if self.shared:
            self.shared.changed(self.slug)  # what is found by meaning catches up soon

    def bring_back_laters(self, today: str) -> int:
        """Tasks Later until `today` (YYYY-MM-DD, local) or before go back to Now by themselves (D115 #21). -> how many."""
        with self.lock:
            due = [self.state.code(i.n) for i in self.state.live_tasks() if i.when == "later" and i.later_until and i.later_until <= today]
            if due:
                self.run([(0, {"op": "due", "ref": c, "today": today}) for c in due], "taska")
            return len(due)

    def run(self, commands: Sequence[Tuple[int, Command]], by: str, src: Optional[str] = None, keep: bool = False,
            session: str = "") -> Tuple[List[str], List[str]]:
        """One call's commands, one changeset (T939): all of them written, or none when one is refused."""
        with self.lock:
            session = " ".join(session.split())[:60]
            self.store.begin()
            try:
                lines, labels = run_all(self, commands, by, src=src, keep=keep, session=session)
                ok = not any(x.startswith("err") for x in lines)
                why = None
                if ok and by != "you":  # T939: what an agent's changeset would leave is checked before it is written
                    wrong = guard.problems(self.state, self.store.pending)
                    if wrong:
                        lines, labels, ok = [f"err: none of this call was written: {w}" for w in wrong], [], False
                    else:
                        why = guard.big(self.state, self.store.pending, by)
                if why:
                    self.store.end(False)
                    self.store.begin()
                    lines, labels = hold(Run(project=self, by=by, session=session),
                                         [dict(c) for _, c in commands if not isinstance(c, Refused)], lines, why), []
            except BaseException:
                self.store.end(False)
                raise
            written = self.store.end(ok)
            if written:
                self._tell(written)
            return lines, labels

    # -- what command handlers ask (commands.base.Changes) ------------------------------

    def file_exists(self, fid: str) -> bool:
        return self.files.exists(fid)

    def file_size(self, fid: str) -> int:
        return self.files.size(fid)

    def is_moving(self, rid: str) -> bool:
        return bool(self.shared and self.shared.input_moving(self.slug, rid))

    def shared_rule(self, key: str) -> Optional[SharedNow]:
        return includes.find_shared(key, self.shared_now())

    def shared_names(self) -> List[str]:
        return [x.name for x in self.shared_now().values()]

    def take_shared(self, slug: str, edits: List[SectionEdit], base: int, why: str, by: str, ses: str) -> Taken:
        if not self.shared or self.holds_shared:
            raise Refused("no shared rules here")
        return self.shared.take_shared(slug, edits, base, why, by, ses)

    def mentions(self, text: str) -> Tuple[List[str], List[str]]:
        return self.agents.mentions(self.state, text)

    def remember_spelling(self, wrong: str, right: str) -> None:
        if self.shared:
            self.shared.remember_spelling(wrong, right)

    def note_voice_fix(self, wrong: str, right: str, inp: Input, by: str) -> None:
        if not self.shared:
            return
        audio = self.voice.notes_of(inp)
        said = [fid for fid in audio if self.voice.heard(fid, wrong)]
        self.shared.note_voice_fix(wrong, right, project=self.slug, task=self.state.bare_code(inp.scope), input=inp.id,
                                   who=by, via="input", file=" ".join(said or audio) or None)

    # -- the file ------------------------------------------------------------------------

    def close(self) -> None:
        self.codex_notifications.close()
        self.store.close()
