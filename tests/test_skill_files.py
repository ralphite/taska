"""T926 (Yadong r1541): the Taska skill installed for an agent keeps up with Taska; nothing is installed where none was."""

import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.infra.skill_files import refresh_skill  # noqa: E402


class Refresh(unittest.TestCase):
    def test_only_an_installed_skill_that_differs_is_written(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            claude = os.path.join(home, ".claude/skills/taska/SKILL.md")
            codex = os.path.join(home, ".codex/skills/taska/SKILL.md")
            for path, text in ((claude, "old"), (codex, "new")):
                os.makedirs(os.path.dirname(path))
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text)
            self.assertEqual(refresh_skill("new"), [f"updated the Taska skill for Claude Code: {claude}"])
            with open(claude, encoding="utf-8") as f:
                self.assertEqual(f.read(), "new")
            self.assertFalse(os.path.exists(os.path.join(home, ".gemini")))  # not installed there: left alone
            self.assertEqual(refresh_skill("new"), [])


if __name__ == "__main__":
    unittest.main()
