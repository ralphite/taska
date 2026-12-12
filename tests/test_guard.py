"""T939 (D169, Yadong r1575): an agent's changeset is checked on the state it would leave before it is written, and a
big one waits for the user's approval: kept on a proposed task, applied whole as the agent's when they approve it."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import ProjectCase  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402
from taska.domain import events as ev, guard, history  # noqa: E402


class Guard(ProjectCase):
    def agent(self, text: str) -> list:
        return self.p.run(parse(text), "claude-code", session="worker")[0]

    def you(self, text: str) -> list:
        return self.p.run(parse(text), "you")[0]

    def test_a_merge_into_a_task_deleted_in_the_same_call_is_refused(self) -> None:
        self.agent("new Paint the fence\nnew Fix the gate\n")
        n = len(self.p.state.events)
        out = self.agent("T2 merge T1\nT1 delete\n")
        self.assertTrue(all(x.startswith("err") for x in out), out)
        self.assertIn("T2 is merged into a task that is not there any more", " ".join(out))
        self.assertEqual(len(self.p.state.events), n)

    def test_a_small_change_goes_through(self) -> None:
        self.you("new Paint the fence\nnew Fix the gate\n")
        out = self.agent("T1 title Paint the whole fence\nT2 P2\n")
        self.assertTrue(all(x.startswith("ok") for x in out), out)

    def test_a_change_of_ten_tasks_waits_for_the_user(self) -> None:
        self.you("".join(f"new Task {k}\n" for k in range(1, 13)))
        before = [(i.n, i.pri) for i in self.p.state.tasks.values()]
        out = self.agent("".join(f"T{k} P3\n" for k in range(1, 12)))
        self.assertEqual(len(out), 1)
        self.assertTrue(out[0].startswith("held: it changes 11 tasks"), out)
        held = self.p.state.tasks[13]
        self.assertEqual(held.status, "proposed")
        self.assertIn("T01 pri=P3", held.body)
        self.assertEqual([(i.n, i.pri) for i in self.p.state.tasks.values() if i.n != 13], before)
        out = self.you("T13 open\n")  # the user approves it
        self.assertIn("approved: its held change is applied: 11 commands", out[0])
        self.assertEqual({self.p.state.tasks[k].pri for k in range(1, 12)}, {"P3"})
        self.assertEqual(self.p.state.tasks[13].status, "done")
        applied = [e for e in self.p.state.events if isinstance(e, ev.FieldsSet) and e.n == 1 and e.f.get("pri") == "P3"]
        self.assertEqual(applied[0].by, "claude-code")  # as the agent's
        self.assertEqual(applied[0].ses, "worker")

    def test_the_pages_undo_of_an_approval_takes_the_applied_change_back(self) -> None:
        self.you("new Paint the fence\nnew Fix the gate\n")
        self.agent("T2 merge T1\n")
        self.you("T3 open\n")
        self.assertEqual(self.p.state.tasks[2].merged_into, 1)
        undo = [u for u in history.undoable(self.p.state) if u.n == 3]
        out = self.p.run([(1, {"op": "revert", "seq": undo[0].seq})], "you")[0]
        self.assertTrue(out[0].startswith("ok T3 undone"), out)
        self.assertIsNone(self.p.state.tasks[2].merged_into)
        self.assertEqual(self.p.state.tasks[3].status, "proposed")  # to approve again, or drop

    def test_merging_a_users_task_waits_for_them(self) -> None:
        self.you("new Paint the fence\nnew Fix the gate\n")
        out = self.agent("T2 merge T1\n")
        self.assertIn("held: it merges or deletes T2, made by the user", out[0])
        self.assertIsNone(self.p.state.tasks[2].merged_into)

    def test_dropped_it_changes_nothing(self) -> None:
        self.you("new Paint the fence\nnew Fix the gate\n")
        self.agent("T2 merge T1\n")
        self.you("T3 drop\n")
        self.assertIsNone(self.p.state.tasks[2].merged_into)

    def test_approved_when_it_no_longer_fits_is_refused(self) -> None:
        self.you("new Paint the fence\nnew Fix the gate\n")
        self.agent("T2 merge T1\n")
        self.you("T1 delete\n")
        out = self.you("T3 open\n")
        self.assertTrue(out[0].startswith("err"), out)
        self.assertIn("cannot be applied as it is any more", out[0])
        self.assertEqual(self.p.state.tasks[3].status, "proposed")

    def test_new_tasks_do_not_count_as_reshaping(self) -> None:
        self.you("new Paint the fence\n")
        out = self.agent("".join(f"new Part {k} parent=T1\n" for k in range(15)))
        self.assertTrue(all(x.startswith("ok") for x in out), out)
        self.assertIsNone(guard.big(self.p.state, [], "claude-code"))


if __name__ == "__main__":
    unittest.main()
