"""An agent's asks as records (T910, D166): each is open until the user answers it or the session that asked takes it
back. Their states are worked out from the talk as it is (`settle`), after every change to it, so they stay right
when a message goes or comes back (an input deleted and restored, a filing undone): the one rule of them.

- An ask opens when it is posted.
- A withdraw takes back the asks it names (`withdraws`: its session's own, chosen when it was posted).
- Your reply that names asks (`answers`) answers those, with their values (an ask answered again takes the latest
  answer); your words that name no ask (nothing, or only a document's forms) answer every ask still open on it.
- A comment on one of the task's documents answers nothing.
Pure."""

from __future__ import annotations

from typing import Dict, List

from .model import ANSWERED, OPEN, WITHDRAWN, Answer, Message, Task
from .vocab import PEOPLE, USER_KINDS


def user_word(x: Message) -> bool:
    """A message that is the user's own words: what they wrote there, or what the organizer filed there from one of
    their inputs (often as a decision). The organizer's own notes are not."""
    return x.by == "you" or (x.by == "org" and x.kind in USER_KINDS and bool(x.src))


def is_ask(x: Message) -> bool:
    """A question for the user: an ask from an agent or the organizer."""
    return x.kind == "ask" and x.by not in PEOPLE


def settle(it: Task) -> None:
    """Each ask's state and answer on the task, from its talk as it is now."""
    asks: Dict[int, Message] = {}
    for x in it.thread:
        if is_ask(x):
            x.state, x.answer = OPEN, None
            asks[x.id] = x
        elif x.withdraws:
            for i in x.withdraws:
                q = asks.get(i)
                if q and q.state == OPEN:
                    q.state = WITHDRAWN
        elif user_word(x):
            named = [a for a in x.answers if a.msg is not None]
            if named:
                for a in named:
                    q = asks.get(a.msg)  # type: ignore[arg-type]
                    if q and q.state != WITHDRAWN:
                        q.state, q.answer = ANSWERED, Answer(values=dict(a.values), words=a.words, reply=x.id, t=x.t)
            else:
                for q in asks.values():
                    if q.state == OPEN:
                        q.state, q.answer = ANSWERED, Answer(reply=x.id, t=x.t)


def open_asks(it: Task) -> List[Message]:
    """The asks on the task the user has not answered and nobody took back, in order."""
    return [x for x in it.thread if x.state == OPEN]
