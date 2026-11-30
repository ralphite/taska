"""T919 (Yadong approved 11-30): a session /next gave a task by mistake, or one handing it to another session, lets
go of it with `T03 leave`: its hold goes, the task's status stays, /next gives it to another session and not back to
the one that left it, and the session it is for can write on it at once."""

from __future__ import annotations

import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from support import ProjectCase
from taska.domain.vocab import CLAIM_TTL  # noqa: E402
from taska.http import agent_routes  # noqa: E402
from taska.http.messages import Request  # noqa: E402
from taska.services.project import Project  # noqa: E402


class Leave(ProjectCase):
    def setUp(self) -> None:
        super().setUp()
        self.p.run([(0, {"op": "new", "pri": "P1", "when": "now", "title": "Export loses the filter"}),
                    (0, {"op": "new", "pri": "P2", "when": "now", "title": "Rename the menu"})], "you")

    def get(self, path: str) -> str:
        req = Request("GET", path, {}, "127.0.0.1", read_body=lambda limit: b"")
        res = agent_routes.get(req, self.p, path.split("?")[0], "http://x/p/demo")
        assert res is not None
        return res.body.decode()

    def do(self, session: str, body: str) -> str:
        req = Request("POST", f"/do?by=claude-code&session={session}", {}, "127.0.0.1", read_body=lambda limit: body.encode())
        return agent_routes.do(req, self.p).body.decode()

    def test_a_task_next_gave_by_mistake_goes_to_another_and_not_back(self) -> None:
        self.assertIn("next T1", self.get("/next?by=claude-code&session=alpha"))
        self.assertIn("ok T1 left", self.do("alpha", "T1 leave\n"))
        self.assertEqual(self.p.state.tasks[1].status, "open")
        again = self.get("/next?by=claude-code&session=alpha")
        self.assertIn("next T2", again)
        self.assertIn("you left (skip): T1", again)
        self.assertIn("next T1", self.get("/next?by=claude-code&session=beta"))

    def test_a_task_in_progress_is_written_on_by_the_session_it_is_handed_to(self) -> None:
        self.do("alpha", "T1 doing\nT1 progress half done\n")
        self.assertIn("T1 is held by claude-code · alpha", self.do("beta", "T1 progress mine now\n"))
        self.assertIn("ok T1 left: not yours now, its status stays doing", self.do("alpha", "T1 leave\n"))
        self.assertIn("ok T1 say → beta", self.do("alpha", "T1 say @beta it is yours\n"))  # a word keeps it let go
        self.assertIn("ok T1 progress", self.do("beta", "T1 progress mine now\n"))
        self.assertEqual(self.p.state.tasks[1].status, "doing")
        self.assertIn("T1 is held by claude-code · beta", self.do("alpha", "T1 progress back\n"))

    def test_a_task_not_yours_is_no_change(self) -> None:
        self.do("alpha", "T1 doing\n")
        self.assertIn("ok T1 no change (you do not hold it)", self.do("beta", "T1 leave\n"))
        self.assertIn("T1 is held by claude-code · alpha", self.do("beta", "T1 progress mine\n"))

    def test_after_a_while_next_may_give_it_back(self) -> None:
        self.get("/next?by=claude-code&session=alpha")
        self.do("alpha", "T1 leave\n")
        st = self.p.state
        st.left[1] = st.left[1]._replace(since=time.time() - CLAIM_TTL - 1)
        self.assertIn("next T1", self.get("/next?by=claude-code&session=alpha"))

    def test_taking_it_up_again_is_holding_it(self) -> None:
        self.do("alpha", "T1 doing\n")
        self.do("alpha", "T1 leave\n")
        self.assertIn("ok T1", self.do("alpha", "T1 doing\n"))
        self.assertIn("T1 is held by claude-code · alpha", self.do("beta", "T1 progress mine\n"))

    def test_the_log_keeps_it_and_a_reload_lets_go_as_well(self) -> None:
        self.do("alpha", "T1 doing\n")
        self.do("alpha", "T1 leave\n")
        p = Project(self.tmp.name, "demo")
        self.assertIsNone(p.state.tasks[1].agent)
        self.assertEqual(p.state.left[1].who, "claude-code · alpha")
