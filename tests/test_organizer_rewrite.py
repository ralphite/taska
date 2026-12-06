"""T926 (Yadong r1546): a plan Taska would refuse part of is written again once by the model, with what was wrong,
as an agent sends again what Taska refused. On 12-06 the organizer wrote "T926 P0 #Taska bug", Taska refused it as
a type, and the input was left with nothing done."""

import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from support import ProjectCase
from taska.domain import events as ev  # noqa: E402
from taska.services import organizer as org  # noqa: E402


class Rewrite(ProjectCase):
    def setUp(self):
        super().setUp()
        self.p.emit(ev.InputAdded(by="you", id="r1", text="Export loses the filter, it is a bug"))
        self.o = org.Organizer(self.p)

    def organize(self, *answers):
        asked = []

        def ask(use, instructions, parts, **kw):
            asked.append(parts)
            return answers[min(len(asked), len(answers)) - 1]

        with mock.patch.object(org, "MODELS", ["one"]), mock.patch.object(org.gemini, "ask", side_effect=ask):
            self.o.organize("r1")
        return asked

    def test_a_refused_plan_is_written_again_with_the_reason(self):
        asked = self.organize("new P1 now bug Export loses the filter", "new P1 now #bug Export loses the filter")
        self.assertEqual(len(asked), 2)
        self.assertIn("there are no types any more", asked[1][-1]["text"])
        self.assertIn("new P1 now bug Export loses the filter", asked[1][-1]["text"])  # its plan, to fix
        task = next(iter(self.p.state.tasks.values()))
        self.assertEqual((task.title, task.tags), ("Export loses the filter", ["bug"]))
        self.assertTrue(self.p.state.inputs["r1"].org.ok)

    def test_choices_as_lines_are_written_again_as_a_form(self):
        lines = "new P1 now Export format\nT01 ask Which format?\n  - ( ) CSV\n  - ( ) Excel"
        asked = self.organize(lines, "new P1 now Export format\npass")
        self.assertEqual(len(asked), 2)
        self.assertIn("form", asked[1][-1]["text"])

    def test_a_plan_taska_accepts_is_asked_once(self):
        self.assertEqual(len(self.organize("new P1 now Export loses the filter")), 1)

    def test_only_once_and_its_errors_are_reported(self):
        asked = self.organize("new P1 now bug Export", "new P1 now bug Export")
        self.assertEqual(len(asked), 2)
        self.assertFalse(self.p.state.inputs["r1"].org.ok)
        self.assertIn("there are no types any more", self.p.state.inputs["r1"].org.msg)


if __name__ == "__main__":
    unittest.main()
