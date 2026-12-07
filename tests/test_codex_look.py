"""T810 r1554 (Yadong #14698): a Codex thread on a task that asked to run a command and logged nothing for a minute is
looked at by Taska's computer use, which only looks; what it saw waiting shows the thread waiting on the user."""

from __future__ import annotations

import os
import sys
import unittest
from typing import List, Optional
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

from taska.infra import agent_sessions  # noqa: E402
from taska.infra.agent_sessions import Session  # noqa: E402
from taska.services.codex_look import SILENT, TRIES, CodexLook, verdict  # noqa: E402
from taska.services.computer import Outcome  # noqa: E402

NOW = 1_800_000_000.0
QUIET = int((NOW - SILENT - 5) * 1000)  # its last log line, longer ago than SILENT


class FakeComputer:
    def __init__(self, said: str = "NOT WAITING", done: bool = True, busy: Optional[str] = None) -> None:
        self.said, self.done, self.busy = said, done, busy
        self.goals: List[tuple] = []

    def can(self) -> Optional[str]:
        return self.busy

    def do(self, goal: str, who: str, task: str) -> Outcome:
        self.goals.append((goal, who, task))
        return Outcome(self.done, self.said)


def thread(call: str = "c1", since: int = QUIET, status: str = "busy", agent: str = "codex") -> Session:
    return Session(agent, "019a-t1", "T28: tutor skill", "/w", status, "", since, call)


class Look(unittest.TestCase):
    def setUp(self) -> None:
        patch = mock.patch.dict(agent_sessions.seen_waiting, clear=True)
        patch.start()
        self.addCleanup(patch.stop)

    def look(self, pc: FakeComputer, s: Session, task: Optional[str] = "T28") -> Optional[str]:
        return CodexLook(pc, start=lambda fn: fn()).check([s], lambda sid: task, NOW)

    def test_waiting_seen_shows_it_waiting_on_the_user(self) -> None:
        pc = FakeComputer("It asks to run a command.\nWAITING: run curl -sI https://example.com")
        self.assertEqual(self.look(pc, thread()), "019a-t1")
        self.assertEqual(agent_sessions.seen_waiting["019a-t1"], ("c1", "run curl -sI https://example.com"))
        goal, who, task = pc.goals[0]
        self.assertIn('"T28: tutor skill"', goal)
        self.assertIn("do not click", goal)  # it only looks: the approval stays the user's
        self.assertEqual((who, task), ("taska", "T28"))

    def test_not_waiting_is_not_looked_at_again_for_that_command(self) -> None:
        pc = FakeComputer("NOT WAITING")
        look = CodexLook(pc, start=lambda fn: fn())
        self.assertEqual(look.check([thread()], lambda sid: "T28", NOW), "019a-t1")
        self.assertIsNone(look.check([thread()], lambda sid: "T28", NOW))
        self.assertEqual(agent_sessions.seen_waiting, {})
        self.assertEqual(look.check([thread("c2")], lambda sid: "T28", NOW), "019a-t1")  # a new command: looked at

    def test_a_look_that_could_not_finish_is_tried_once_more(self) -> None:
        pc = FakeComputer("the user moved the mouse", done=False)
        look = CodexLook(pc, start=lambda fn: fn())
        for _ in range(TRIES):
            self.assertEqual(look.check([thread()], lambda sid: "T28", NOW), "019a-t1")
        self.assertIsNone(look.check([thread()], lambda sid: "T28", NOW))

    def test_not_looked_at(self) -> None:
        self.assertIsNone(self.look(FakeComputer(busy="the user is using this Mac"), thread()))  # a later round
        self.assertIsNone(self.look(FakeComputer(), thread(since=int((NOW - 10) * 1000))))  # logged 10 s ago
        self.assertIsNone(self.look(FakeComputer(), thread(call="")))  # no command waits for a result
        self.assertIsNone(self.look(FakeComputer(), thread(status="idle")))
        self.assertIsNone(self.look(FakeComputer(), thread(agent="claude-code")))  # its app says when it waits
        self.assertIsNone(self.look(FakeComputer(), thread(), task=None))  # not working for a project here

    def test_an_answered_command_is_forgotten(self) -> None:
        agent_sessions.seen_waiting["019a-t1"] = ("c1", "run curl")
        self.look(FakeComputer(), thread(call="", status="busy"))
        self.assertEqual(agent_sessions.seen_waiting, {})

    def test_verdict(self) -> None:
        self.assertEqual(verdict("WAITING: run rm -rf build"), "run rm -rf build")
        self.assertIsNone(verdict("NOT WAITING"))
        self.assertIsNone(verdict("It is running the tests. NOT WAITING"))
        self.assertIsNone(verdict("I could not find the conversation."))


if __name__ == "__main__":
    unittest.main()
