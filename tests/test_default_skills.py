"""r1450 (Yadong, 11-20, on T848: "release 自带这些 skill"): Taska comes with its skills. A data folder that has never
had one gets it, with its text, added by Taska; one here already (changed or not) stays as it is; one added before and
then renamed does not come back; starting again adds nothing. Change these only on Yadong's explicit word.
r1548 (Yadong, 12-06, on T926: "你没改过的那几个跟着 Taska 换"): one no one has changed follows Taska when Taska changes
it; one changed by anyone stays as it is."""

from __future__ import annotations

import importlib.resources
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.services import shared_rules  # noqa: E402
from taska.services.shared_rules import fingerprint, shipped  # noqa: E402
from taska.services.workspace import Workspace  # noqa: E402

PKG = importlib.resources.files("taska").joinpath("default_skills")
SHIPPED_NOW = shipped()
QA = PKG.joinpath("qa.md").read_text(encoding="utf-8")
COMES_WITH = sorted("/" + f.name[:-3] for f in importlib.resources.files("taska").joinpath("default_skills").iterdir() if f.name.endswith(".md"))


class DefaultSkills(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.ws = Workspace(self.tmp.name)

    def tearDown(self) -> None:
        self.ws.close()
        self.tmp.cleanup()

    def test_new_data_gets_every_skill_taska_comes_with_once(self) -> None:
        self.assertIn("/qa", COMES_WITH)
        self.assertEqual(sorted(self.ws.shared_rules.seed()), COMES_WITH)
        qa = importlib.resources.files("taska").joinpath("default_skills/qa.md").read_text(encoding="utf-8")
        self.assertEqual(self.ws.skills()["/qa"], qa.strip())
        self.assertEqual(self.ws.shared_rules.seed(), [])
        self.ws.close()
        self.ws = Workspace(self.tmp.name)  # started again
        self.assertEqual(self.ws.shared_rules.seed(), [])
        self.assertEqual(sorted(self.ws.skills()), COMES_WITH)

    def test_a_skill_here_already_is_kept_and_one_renamed_does_not_come_back(self) -> None:
        mine = self.ws.shared_rules.add("/qa")
        mine.run([(0, {"op": "rules", "md": "My own words."})], "you")
        self.ws.shared_rules.seed()
        self.assertEqual(self.ws.skills()["/qa"], "My own words.")
        why = next(p for p in self.ws.shared_rules.rules.values() if p.title == "/why")
        why.run([(0, {"op": "cfg", "name": "/reason"})], "you")
        self.assertEqual(self.ws.shared_rules.seed(), [])
        self.assertNotIn("/why", self.ws.skills())

    def _qa(self):
        return next(p for p in self.ws.shared_rules.rules.values() if p.title == "/qa")

    def test_one_no_one_changed_follows_taska(self):
        """r1548: /qa as an older Taska shipped it (here: the text a release before T923 had) becomes today's."""
        self.ws.shared_rules.seed()
        older = "回答问题，只答不做。\n\n- an older Taska's words"
        with mock.patch.object(shared_rules, "shipped", lambda: {"qa": [fingerprint(older), fingerprint(QA)]}):
            self._qa().run([(0, {"op": "rules", "md": older, "why": "an older Taska"})], "taska")
            self.assertEqual(self.ws.shared_rules.update_untouched(), ["/qa"])
            self.assertEqual(self.ws.skills()["/qa"], QA.strip())
            self.assertEqual(self.ws.shared_rules.update_untouched(), [])  # today's already

    def test_one_someone_changed_stays(self):
        self.ws.shared_rules.seed()
        self._qa().run([(0, {"op": "rules", "md": "My own words."})], "you")
        self.assertEqual(self.ws.shared_rules.update_untouched(), [])
        self.assertEqual(self.ws.skills()["/qa"], "My own words.")


class Shipped(unittest.TestCase):
    def test_every_skill_records_the_text_it_ships_now(self):
        """Changing a skill Taska comes with: add the new text's fingerprint at the end of its list in
        default_skills/shipped.json and keep the older ones, so the copies no one changed follow it (r1548)."""
        self.assertEqual(sorted(SHIPPED_NOW), [n[1:] for n in COMES_WITH])
        for name, prints in SHIPPED_NOW.items():
            text = PKG.joinpath(name + ".md").read_text(encoding="utf-8")
            self.assertEqual(prints[-1], fingerprint(text), f"/{name} changed: add {fingerprint(text)} to its list")
            self.assertEqual(len(prints), len(set(prints)))


if __name__ == "__main__":
    unittest.main()
