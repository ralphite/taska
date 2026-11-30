"""T913 (D165, Yadong r1534): the order of the work is defined in one place (domain/order.py). A task moved in the list
lands where you put it however many tasks its group has, all saved at once or not at all; Do next puts it first of
its priority, never before more urgent work you placed; agents take the work in the order the list draws its tree."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import ProjectCase  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402
from taska.agent_text.work import Asker, next_work  # noqa: E402
from taska.domain import order  # noqa: E402


class Order(ProjectCase):
    def you(self, *commands: dict) -> list:
        return self.p.run(list(enumerate(commands, 1)), "you")[0]

    def drawn(self) -> list:
        """The unfinished tasks as the list draws them, by number."""
        return [i.n for i in order.tree(i for i in self.p.state.live_tasks() if order.in_order(i))]

    def next_n(self) -> int:
        return next_work(self.p.reading(), "test", False, Asker(who="codex")).given

    def test_a_group_of_sixty_moves_at_once(self) -> None:
        # the page sent a rank for each task of the group, and the server ran only the first 50: the rest stayed
        for part in (range(1, 31), range(31, 61)):  # a run takes at most 50 commands
            self.p.run(parse("".join(f"new P2 Task {k}\n" for k in part)), "you")
        self.assertEqual(self.you({"op": "move", "ref": "T60", "to": "T1"}), ["ok T60 before T01"])
        self.assertEqual(self.drawn(), [60, *range(1, 60)])
        self.you({"op": "move", "ref": "T2", "to": "T59", "after": True})
        self.assertEqual(self.drawn(), [60, 1, *range(3, 60), 2])

    def test_a_move_refused_changes_nothing(self) -> None:
        self.p.run(parse("new Paint the fence\nnew Buy the paint parent=T1\nnew Sand it parent=T2\nnew Fix the gate\n"), "you")
        before = {i.n: (i.rank, i.parent) for i in self.p.state.tasks.values()}
        out = self.you({"op": "move", "ref": "T1", "to": "T3"})  # beside its own subtask: under itself
        self.assertTrue(out[0].startswith("err"), out)
        self.assertEqual({i.n: (i.rank, i.parent) for i in self.p.state.tasks.values()}, before)

    def test_do_next_never_puts_it_before_more_urgent_work_you_placed(self) -> None:
        # you dragged once (the group numbered 0, 1, 2...), then Do next on a P3: it went before your P0 (a negative time)
        self.p.run(parse("new P0 Urgent\nnew P1 Soon\nnew P3 Some day\nnew P3 Later on\n"), "you")
        self.you({"op": "move", "ref": "T2", "to": "T1", "after": True})
        self.assertEqual(self.you({"op": "move", "ref": "T4", "first": True}), ["ok T4 first of P3"])
        self.assertEqual(self.drawn(), [1, 2, 4, 3])
        self.assertEqual(self.you({"op": "move", "ref": "T4", "first": True}), ["ok T4 no change (first of P3 already)"])

    def test_agents_take_the_work_as_the_list_draws_the_tree(self) -> None:
        # a P0 subtask under a P2 task stands under it in the list: the agent finished the P1 standing before it first
        self.p.run(parse("new P2 Paint the fence\nnew P1 Fix the gate\nnew P0 Buy the paint parent=T1\n"), "you")
        self.assertEqual(self.drawn(), [2, 1, 3])
        self.assertEqual(self.next_n(), 2)
        self.you({"op": "move", "ref": "T1", "to": "T2"})
        self.assertEqual(self.drawn(), [1, 3, 2])
        self.assertEqual(self.next_n(), 3)

    def test_a_subtask_put_next_brings_its_parent_first(self) -> None:
        self.p.run(parse("new P1 Fix the gate\nnew P1 Paint the fence\nnew P1 Buy the paint parent=T2\n"), "you")
        self.assertEqual(self.next_n(), 1)
        self.you({"op": "move", "ref": "T3", "first": True})
        self.assertEqual(self.drawn(), [2, 3, 1])
        self.assertEqual(self.next_n(), 3)

    def test_undo_puts_back_ranks_and_parent(self) -> None:
        self.p.run(parse("new Paint the fence\nnew Buy the paint parent=T1\nnew Fix the gate\n"), "you")
        self.you({"op": "move", "ref": "T3", "to": "T2"})
        self.assertEqual(self.p.state.tasks[3].parent, 1)
        self.you({"op": "move", "ref": "T3", "back": {"T1": None, "T2": None, "T3": None}, "parent": None})
        self.assertEqual({(i.n, i.rank, i.parent) for i in self.p.state.tasks.values()}, {(1, None, None), (2, None, 1), (3, None, None)})


if __name__ == "__main__":
    unittest.main()
