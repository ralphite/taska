"""T901 (Yadong r1529): an agent may not mark an input handled when nothing came of it. "Handled" with no reply and
no task (T845) is refused; a reply on the task it was said on, a task made from it, or a word elsewhere citing it
lets it through. The user and the organizer ack as they like."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import ProjectCase  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402


class AckNeedsReply(ProjectCase):
    def do(self, text: str, by: str = "claude-code") -> list:
        return self.p.run(parse(text), by)[0]

    def say(self, text: str, scope: str = "") -> str:
        cmd = {"op": "input", "text": text, "q": text, **({"scope": scope} if scope else {})}
        self.p.run([(0, cmd)], "you")
        return max(self.p.state.inputs.values(), key=lambda i: i.number).id

    def setUp(self) -> None:
        super().setUp()
        self.do("new P1 Fix the cart total\n", "you")

    def test_a_bare_ack_is_refused(self) -> None:
        rid = self.say("Export keeps the filter")
        got = self.do(f"ack {rid}\n")
        self.assertIn("nothing came of it yet", got[0])
        self.assertIn(f"new src={rid}", got[0])
        self.assertFalse(self.p.state.inputs[rid].acked)

    def test_a_reply_on_its_task_is_refused_until_the_agent_answers(self) -> None:
        rid = self.say("Round to cents", "T1")
        self.assertIn("reply on T1", self.do(f"ack {rid}\n")[0])
        self.assertEqual(self.do(f"T1 say Rounding to cents now.\nack {rid}\n")[-1], f"ok ack {rid}")
        self.assertTrue(self.p.state.inputs[rid].acked)

    def test_a_task_made_from_it_lets_it_through(self) -> None:
        rid = self.say("Saving drops the last word")
        self.do(f"new src={rid} Saving drops the last word\n")
        self.assertTrue(self.p.state.inputs[rid].acked)  # making it from the input handles it already
        self.assertEqual(self.do(f"ack {rid}\n"), [f"ok ack {rid}"])

    def test_a_word_elsewhere_citing_it_lets_it_through(self) -> None:
        rid = self.say("Same as the cart one")
        self.do(f"T1 say src={rid} That is this one.\n")
        self.assertEqual(self.do(f"ack {rid}\n"), [f"ok ack {rid}"])

    def test_the_user_acks_as_they_like(self) -> None:
        rid = self.say("Never mind")
        self.assertEqual(self.do(f"ack {rid}\n", "you"), [f"ok ack {rid}"])


if __name__ == "__main__":
    unittest.main()
