"""T918 (Yadong r1537): a message's lines that are not indented are its lines. An ask written with its points, its
question and its choices on lines of their own went up as its first line alone (a question with nothing to answer),
and every other line was refused as an unknown command; the session then sent the whole ask again."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import support  # noqa: E402,F401  (the server on the path)
from taska.agent_text.language import parse  # noqa: E402

ASK = """T85 ask Made a new one: D164 in English, D165 in Chinese.
- Written from scratch, not over the old draft.
Which next?
- ( ) D164 is good: do the other nine the same way
- ( ) Something else (write it in the reply)"""


def one(text: str) -> list:
    return [c for _, c in parse(text)]


class MessageLines(unittest.TestCase):
    def test_an_ask_keeps_its_points_question_and_choices(self) -> None:
        got = one(ASK)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["kind"], "ask")
        self.assertEqual(got[0]["text"], ASK.split(" ask ", 1)[1])

    def test_a_report_and_a_new_task_keep_theirs(self) -> None:
        got = one("T3 done src=r5 It keeps the sort now.\n**Checked**: on the live list.\nT4 doing")
        self.assertEqual(got[1]["text"], "It keeps the sort now.\n**Checked**: on the live list.")
        self.assertEqual(got[2], {"op": "set", "ref": "T4", "f": {"status": "doing"}, "src": None})
        self.assertEqual(one("new Sort by date\n- keeps the filter")[0]["body"], "- keeps the filter")

    def test_a_command_after_it_is_still_a_command(self) -> None:
        got = one("T3 say First.\nT4 ask Which one?\nD12 reply ¶2 yes\nack r5")
        self.assertEqual([c["op"] for c in got], ["say", "say", "dc", "ack"])

    def test_a_stray_line_after_a_change_is_still_refused(self) -> None:
        got = one("T3 doing\n- a stray line")
        self.assertIn("unknown command", str(got[1]))


if __name__ == "__main__":
    unittest.main()
