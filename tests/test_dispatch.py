"""T915 (Yadong r1534): whether /next gives a task, and who is on it, are decided in one place (domain/dispatch.py,
services/agents.py holder). /next, the watch that wakes an idle session, the page's Stuck mark and the page's mark on
the next task all read them, so they never disagree."""

from __future__ import annotations

import os
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.agent_text.language import parse  # noqa: E402
from taska.agent_text.work import Asker, next_task, next_work  # noqa: E402
from taska.domain import dispatch  # noqa: E402
from taska.services.workspace import Workspace  # noqa: E402


class Dispatch(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.ws = Workspace(self.tmp.name)
        self.p = self.ws.projects["default"]

    def tearDown(self) -> None:
        self.ws.close()
        self.tmp.cleanup()

    def do(self, text: str, by: str = "you", session: str = "") -> None:
        self.p.run(parse(text), by, session=session) if session else self.p.run(parse(text), by)

    def ask(self, session: str = "idle one") -> str:
        return next_work(self.p.reading(), "default", False, Asker(
            who="claude-code", session=session, holder=lambda it: self.p.agents.holder(self.p.state, it))).text

    def stuck(self) -> set:
        st = self.p.state
        return {it.n for it in dispatch.unattended(st, lambda it: self.p.agents.holder(st, it) is not None, time.time())}

    def test_a_task_waiting_for_another_is_not_stuck(self) -> None:
        """It waits: the page showed it Stuck while /next said blocked."""
        self.do("new P1 First\nnew P1 Second\nT2 after T1\nT2 doing\n")
        self.assertIn("blocked (skip): T2 ← T1", self.ask())
        self.assertEqual(self.stuck(), set())

    def test_an_archived_subtask_holds_nothing_and_later_ones_are_said(self) -> None:
        """A parent whose open subtask was archived was never given, and /next did not say why."""
        self.do("new P1 Parent\nnew P1 parent=T1 Kid\nT2 archive\n")
        self.assertIn("next T1", self.ask())
        self.do("new P1 parent=T1 Another\nT3 later\n")
        text = self.ask()
        self.assertIn("its subtasks are in Later (skip): T1 ← T3", text)
        self.assertNotIn("next T1", text)

    def test_a_task_held_by_a_session_is_skipped_by_another_and_not_marked_next(self) -> None:
        self.do("new P1 First\nnew P2 Second\n")
        self.assertEqual(next_task(self.p.reading()), 1)
        self.do("T1 doing\n", "claude-code", "busy one")
        self.assertIn("others are on (skip): T1", self.ask())
        self.assertIn("next T2", self.ask())
        self.assertEqual(next_task(self.p.reading()), 2)  # the page marks what an idle session is given

    def test_a_session_putting_its_task_back_to_open_lets_it_go(self) -> None:
        """T913: a session handed a task back with `open`; the task stayed held for it, and the one it was handed to
        had every write refused."""
        self.do("new P1 First\n")
        self.do("T1 doing\n", "claude-code", "busy one")
        self.assertIn("others are on (skip): T1", self.ask())
        self.do("T1 open\n", "claude-code", "busy one")
        self.assertIn("next T1", self.ask())

    def test_a_worker_found_by_its_title_holds_its_task_for_next_too(self) -> None:
        """T810: the watch counted it as on the task; /next gave the task to another session."""
        self.do("new P1 First\nnew P2 Second\n")
        self.p.agents.titled = {"cccccccc-3333-4333-8333-000000000003": 1}
        self.assertIn("others are on (skip): T1", self.ask())
        self.assertEqual(next_task(self.p.reading()), 2)


if __name__ == "__main__":
    unittest.main()
