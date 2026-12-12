"""T939 (D169, Yadong r1575): one call is one changeset. Its changes are written together or not at all, so an agent
reshaping the task tree never leaves it half done; each change after the first names the changeset it belongs to."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import ProjectCase  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402
from taska.services.store import ProjectStore  # noqa: E402


class Changesets(ProjectCase):
    def agent(self, text: str) -> list:
        return self.p.run(parse(text), "claude-code", session="worker")[0]

    def stored(self) -> list:
        return [row for _, row, _ in self.p.store.db.rows()]

    def test_a_call_with_a_refused_line_writes_nothing(self) -> None:
        self.agent("new Paint the fence\n")
        before = (len(self.p.state.events), len(self.stored()), sorted(self.p.state.tasks))
        out = self.agent("new Buy the paint parent=T1\nT1 progress Started\nT9 progress No such task\n")
        self.assertEqual(len(out), 3)
        self.assertTrue(all(x.startswith("err") for x in out), out)
        self.assertIn("all or nothing", out[0])
        self.assertIn("T9", out[2])
        self.assertEqual((len(self.p.state.events), len(self.stored()), sorted(self.p.state.tasks)), before)
        self.assertEqual(self.p.state.tasks[1].thread, [])

    def test_a_call_that_goes_through_is_one_changeset(self) -> None:
        self.agent("new Paint the fence\n")
        first = len(self.p.state.events) + 1
        out = self.agent("new Buy the paint parent=T1\nnew Sand it parent=T1\nT1 progress Split in two\n")
        self.assertTrue(all(x.startswith("ok") for x in out), out)
        made = self.p.state.events[first - 1:]
        self.assertEqual({e.changeset for e in made}, {first})
        rows = self.stored()[first - 1:]
        self.assertNotIn("cs", rows[0])  # the first change is the changeset's own number
        self.assertEqual({r.get("cs") for r in rows[1:]}, {first})

    def test_changesets_read_back_the_same(self) -> None:
        self.agent("new Paint the fence\nnew Buy the paint parent=T1\n")
        self.p.store.write_state(full=True)
        again = ProjectStore(self.p.store.db.path.rsplit(os.sep, 1)[0], self.p.lock, lambda s, m: None)
        try:
            self.assertEqual([e.changeset for e in again.state.events], [e.changeset for e in self.p.state.events])
        finally:
            again.db.close()

    def test_a_refused_call_keeps_who_holds_what(self) -> None:
        self.agent("new Paint the fence\n")
        self.p.state.claim(1, "claude-code · worker", 1.0)  # held by an agent: not a change in the log
        self.agent("T1 progress Started\nT9 progress No such task\n")
        self.assertIn(1, self.p.state.claims)

    def test_up_to_200_lines_in_one_call(self) -> None:
        out = self.agent("".join(f"new Task {k}\n" for k in range(200)))
        self.assertTrue(all(x.startswith("ok") for x in out))
        self.assertEqual(len(self.p.state.tasks), 200)


if __name__ == "__main__":
    unittest.main()
