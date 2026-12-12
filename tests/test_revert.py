"""T939 (D169, Yadong r1575): one way to put things back. An agent reshapes the task tree in one call; reverting that
changeset undoes the reshape where nobody changed it since, and a task with its subtasks or a document can go back
to how it was before any changeset. A revert is a changeset too, so it can be reverted; talk stays as it is."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import ProjectCase  # noqa: E402
from taska.agent_text import log as change_log  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402


class Revert(ProjectCase):
    def setUp(self) -> None:
        super().setUp()
        self.you("new Paint the fence\n")

    def agent(self, text: str) -> list:
        return self.p.run(parse(text), "claude-code", session="worker")[0]

    def you(self, text: str) -> list:
        return self.p.run(parse(text), "you")[0]

    def last_cs(self) -> int:
        return self.p.state.events[-1].changeset

    def t(self, n: int):
        return self.p.state.tasks[n]

    def split(self) -> int:
        out = self.agent("new Buy the paint parent=T1\nnew Sand it parent=T1\nT1 title Fence\nT1 body Two parts now\n")
        self.assertTrue(all(x.startswith("ok") for x in out), out)
        return self.last_cs()

    def test_a_split_reverted(self) -> None:
        cs = self.split()
        talk = len(self.t(1).thread)
        out = self.agent(f"revert C{cs}\n")
        self.assertTrue(out[0].startswith(f"ok C{cs} reverted"), out)
        self.assertEqual((self.t(1).title, self.t(1).body), ("Paint the fence", ""))
        self.assertFalse(self.t(2).live or self.t(3).live)
        self.assertEqual(len(self.t(1).thread), talk)  # talk stays

    def test_what_the_user_changed_since_stays(self) -> None:
        cs = self.split()
        self.you("T1 title The fence, painted\n")
        out = self.agent(f"revert C{cs}\n")
        self.assertIn("left as is: T1 title: changed since", out[0])
        self.assertEqual(self.t(1).title, "The fence, painted")
        self.assertEqual(self.t(1).body, "")
        self.assertFalse(self.t(2).live)

    def test_a_task_made_then_approved_stays(self) -> None:
        cs = self.split()
        self.you("T2 open\n")  # the user approved what the agent proposed
        out = self.agent(f"revert C{cs}\n")
        self.assertIn("T2: changed since, so it stays", out[0])
        self.assertTrue(self.t(2).live)
        self.assertFalse(self.t(3).live)
        out = self.agent(f"T1 revert C{cs}\n")
        self.assertIn("T2: the user changed it since, so it stays", out[0])
        self.assertTrue(self.t(2).live)

    def test_a_revert_reverted(self) -> None:
        cs = self.split()
        self.agent(f"revert C{cs}\n")
        self.agent(f"revert C{self.last_cs()}\n")
        self.assertEqual(self.t(1).title, "Fence")
        self.assertTrue(self.t(2).live and self.t(3).live)
        self.assertEqual((self.t(2).parent, self.t(3).parent), (1, 1))

    def test_a_merge_reverted(self) -> None:
        self.agent("new Fix the gate\nnew Oil the hinge parent=T2\n")  # the agent's own: merged without asking
        self.agent("T2 merge T1\n")
        cs = self.last_cs()
        self.assertEqual(self.t(2).merged_into, 1)
        self.agent(f"revert C{cs}\n")
        self.assertIsNone(self.t(2).merged_into)
        self.assertEqual(self.t(3).parent, 2)

    def test_a_task_back_to_before_keeps_the_users_changes(self) -> None:
        cs = self.split()
        self.agent("T2 title Buy white paint\nT1 P0\n")
        self.you("T1 later\n")
        out = self.agent(f"T1 revert C{cs}\n")
        self.assertTrue(out[0].startswith(f"ok T1 back to before C{cs}"), out)
        self.assertIn("T1 when: the user changed it since", out[0])
        self.assertEqual(self.t(1).when, "later")  # theirs
        self.assertEqual((self.t(1).title, self.t(1).pri), ("Paint the fence", "P1"))  # the agent's go back
        self.assertFalse(self.t(2).live or self.t(3).live)  # the subtasks the agent made go

    def test_the_user_brings_a_task_back_whole(self) -> None:
        cs = self.split()
        self.you("T1 later\n")
        self.you(f"T1 revert C{cs}\n")
        self.assertEqual((self.t(1).title, self.t(1).when), ("Paint the fence", "now"))
        self.assertFalse(self.t(2).live)

    def test_a_document_back_to_before(self) -> None:
        self.agent("T1 doc Plan\n  First draft.\n")
        self.agent("D1 doc\n  Second draft.\n")
        cs = self.last_cs()
        out = self.agent(f"D1 revert C{cs}\n")
        self.assertTrue(out[0].startswith("ok D1 back to before"), out)
        self.assertIn("First draft.", self.p.state.docs[1].md)
        self.assertNotIn("Second", self.p.state.docs[1].md)

    def test_nothing_to_put_back_is_refused(self) -> None:
        cs = self.split()
        self.agent(f"revert C{cs}\n")
        out = self.agent(f"revert C{cs}\n")
        self.assertTrue(out[0].startswith("err"), out)
        self.assertIn("nothing to put back", out[0])

    def test_not_a_changeset(self) -> None:
        self.split()
        out = self.agent(f"revert C{len(self.p.state.events)}\n")  # the last change of the split, not its first
        self.assertIn("not a changeset", out[0])
        self.assertIn("use:", str(parse("revert 12\n")[0][1]))

    def test_changes_lists_changesets_of_a_task(self) -> None:
        cs = self.split()
        listed = change_log.changes(self.p.state, task=2)
        self.assertTrue(listed.startswith(f"C{cs} "), listed)
        self.assertIn("claude-code · worker", listed)


if __name__ == "__main__":
    unittest.main()
