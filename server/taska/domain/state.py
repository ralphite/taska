"""A project's current state, as the change log leaves it: the records, and the bookkeeping the rules read back.

Only the projector writes it (applying events); everything else reads it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, NamedTuple, Optional, Set, Union

from .events import Event
from .model import Doc, Input, Task, Message, Voice
from .vocab import CODE_LETTER


class Claim(NamedTuple):
    """An agent session's hold on a task: who, since when (seconds)."""

    who: str
    since: float


class TakenSource(NamedTuple):
    """An input deletion took this input out of a task's sources, at this place."""

    n: int
    at: int


class TakenMessage(NamedTuple):
    """An input deletion took this message of the user's off a task."""

    n: int
    message: Message


Taken = Union[TakenSource, TakenMessage]


@dataclass
class DeletedGroup:
    """Tasks deleted by themselves in one change (a task and its subtasks)."""

    ns: List[int]
    t: str
    seq: int


@dataclass
class ProjectState:
    tasks: Dict[int, Task] = field(default_factory=dict)
    inputs: Dict[str, Input] = field(default_factory=dict)
    docs: Dict[int, Doc] = field(default_factory=dict)
    voices: Dict[str, Voice] = field(default_factory=dict)  # every voice note's words, by its file (T682)
    events: List[Event] = field(default_factory=list)  # the whole log, in order
    title: Optional[str] = None  # what people call the project (its address never changes)
    icon: str = ""  # the project's picture (T743): one of its files, shown in place of its letter; "" for none
    max_n: int = 0
    max_input: int = 0
    max_doc: int = 0
    rules_d: int = 0  # the project's rules document (T693), once it has one
    page_ids: Dict[str, str] = field(default_factory=dict)  # the page's id for an input it sent -> the input
    undone_changes: Set[int] = field(default_factory=set)  # your changes that were put back
    filing_off: Set[int] = field(default_factory=set)  # organizer changes taken back by an undo
    undo_took: Dict[int, List[int]] = field(default_factory=dict)  # each undo's list of them
    deletion_took: Dict[int, List[Taken]] = field(default_factory=dict)  # each input deletion: what it took off
    deleted_groups: List[DeletedGroup] = field(default_factory=list)
    addressed_tasks: Set[int] = field(default_factory=set)  # tasks with a message to an agent session (@name)
    claims: Dict[int, Claim] = field(default_factory=dict)
    left: Dict[int, Claim] = field(default_factory=dict)  # T919: the session that last let go of each task, and when
    first_acts: Dict[str, Dict[int, int]] = field(default_factory=dict)  # agent session -> task -> its first change
    held: Dict[int, Any] = field(default_factory=dict)  # T939: proposed task -> the agent's changeset it asks to approve

    def code(self, n: Optional[int]) -> str:
        """A task's code: T and its number, padded to the width of the largest number."""
        it = self.tasks.get(n) if n is not None else None
        return (CODE_LETTER if it else "?") + str(n).zfill(len(str(self.max_n)))

    def bare_code(self, n: Optional[int]) -> Optional[str]:
        it = self.tasks.get(n) if n is not None else None
        return f"{CODE_LETTER}{it.n}" if it else None

    @property
    def rules(self) -> Optional[Doc]:
        """The project's rules document (T693), None until someone first writes or proposes."""
        return self.docs.get(self.rules_d) if self.rules_d else None

    def docs_of(self, n: int) -> List[Doc]:
        """The documents of a task that are not deleted."""
        return [d for d in self.docs.values() if d.n == n and not d.deleted]

    def live_tasks(self) -> List[Task]:
        """Tasks not merged and not deleted."""
        return [i for i in self.tasks.values() if i.live]

    def children(self, n: int) -> List[Task]:
        return [k for k in self.tasks.values() if k.parent == n and k.live]

    def event(self, seq: int) -> Event:
        return self.events[seq - 1]

    def first_act(self, who: str) -> Dict[int, int]:
        return self.first_acts.get(who, {})

    def claim(self, n: int, who: str, since: float) -> None:
        self.claims[n] = Claim(who, since)


def ident(by: object, ses: object = "") -> str:
    """An agent session as the page and agents name it, "claude-code · worker" (the agent alone without one)."""
    s = " ".join(str(ses or "").split())[:60]
    return f"{by} · {s}" if s else str(by)
