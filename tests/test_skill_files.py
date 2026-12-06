"""T926 (Yadong r1541, r1546): every file Taska writes for an agent keeps up with Taska once installed; nothing is
installed where none was."""

import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.agent_text.guide_text import ANTIGRAVITY_AGENTS, CONNECT, SKILL  # noqa: E402
from taska.cli import keep_agent_files_current  # noqa: E402
from taska.infra.skill_files import SKILL_DIRS, agent_files, install, refresh  # noqa: E402


def _put(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def _read(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read()


class Refresh(unittest.TestCase):
    def test_only_an_installed_file_that_differs_is_written(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            claude = os.path.join(home, ".claude/skills/taska/SKILL.md")
            codex = os.path.join(home, ".codex/skills/taska/SKILL.md")
            _put(claude, "old")
            _put(codex, "new")
            files = agent_files("new", {"taska-work": "sub"})
            self.assertEqual(refresh(files), [f"updated the Taska skill for Claude Code: {claude}"])
            self.assertEqual(_read(claude), "new")
            self.assertFalse(os.path.exists(os.path.join(home, ".gemini")))  # not installed there: left alone
            self.assertEqual(refresh(files), [])

    def test_the_antigravity_subagents_keep_up_too(self):
        """r1546: they were written once at install and kept the words of that day."""
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            sub = os.path.join(home, ".gemini/config/agents/taska-work.md")
            _put(sub, "Does one Taska item")
            self.assertEqual(refresh(agent_files("skill", {"taska-work": "Does one Taska task"})),
                             [f"updated the Antigravity subagent taska-work: {sub}"])
            self.assertEqual(_read(sub), "Does one Taska task")

    def test_install_writes_for_each_agent_found(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            os.makedirs(os.path.join(home, ".codex"))
            os.makedirs(os.path.join(home, ".gemini/config"))
            with mock.patch("builtins.print"):
                install(agent_files("skill", {"taska-code": "sub"}))
            self.assertEqual(_read(os.path.join(home, ".codex/skills/taska/SKILL.md")), "skill")
            self.assertEqual(_read(os.path.join(home, ".gemini/config/skills/taska/SKILL.md")), "skill")
            self.assertEqual(_read(os.path.join(home, ".gemini/config/agents/taska-code.md")), "sub")
            self.assertFalse(os.path.exists(os.path.join(home, ".claude")))


class AtStart(unittest.TestCase):
    """r1547: after a release or a local change alike, starting the live Taska brings the installed skill up to date;
    a Taska on any other data folder (the checks') never touches it."""

    def test_the_live_taska_updates_it_and_another_never_does(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            skill = os.path.join(home, ".codex/skills/taska/SKILL.md")
            _put(skill, "the words of an older Taska")
            self.assertEqual(keep_agent_files_current(os.path.join(home, "other-data")), [])
            self.assertEqual(_read(skill), "the words of an older Taska")
            self.assertEqual(keep_agent_files_current("~/.taska"), [f"updated the Taska skill for Codex: {skill}"])
            self.assertEqual(_read(skill), SKILL)


class Connect(unittest.TestCase):
    def test_the_connect_script_installs_the_same_files(self):
        """`/connect | sh` writes the files with the shell; it must write every one Taska keeps up to date."""
        for d in SKILL_DIRS.values():
            self.assertIn(d.replace("~", '"$HOME'), CONNECT)
        self.assertIn(f"for a in {' '.join(ANTIGRAVITY_AGENTS)}; do", CONNECT)


if __name__ == "__main__":
    unittest.main()
