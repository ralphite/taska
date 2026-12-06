"""T926 (Yadong r1546): what Taska ships for agents to read (the guide, the skill, the Antigravity subagents, the
organizer's instructions, the skills it comes with) teaches only what Taska accepts today. A feature that changes
what Taska accepts and leaves an example the old way fails here, so no agent learns a way Taska refuses."""

from __future__ import annotations

import importlib.resources
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.agent_text import guide_text, language, organizer_text  # noqa: E402
from taska.domain.form_migration import old_choices  # noqa: E402

TEXTS = {
    "the grammar": guide_text.GRAMMAR, "the /agent guide": guide_text.AGENT, "the skill": guide_text.SKILL,
    "the Codex workers": guide_text.CODEX_WORKERS, "the Codex delivery": guide_text.CODEX_DELIVERY,
    "the Antigravity guide": guide_text.ANTIGRAVITY, "the connect page": guide_text.CONNECT,
    "the organizer": organizer_text.INSTRUCTIONS,
    **{f"the Antigravity subagent {k}": v for k, v in guide_text.ANTIGRAVITY_AGENTS.items()},
    **{f"the skill /{f.name[:-3]}": f.read_text(encoding="utf-8")
       for f in importlib.resources.files("taska").joinpath("default_skills").iterdir() if f.name.endswith(".md")},
}
# an example command: in backticks, or on an indented line of its own; a line that shows the grammar (a|b, <words>)
# is a pattern, not a command
EXAMPLE = re.compile(r"`((?:new|T\d\d) [^`]+)`|^ {2,}((?:new|T\d\d) \S.*?)(?: {2,}.*)?$", re.M)


class ShippedText(unittest.TestCase):
    def test_no_choices_written_the_old_way(self) -> None:
        for name, text in TEXTS.items():
            self.assertIsNone(old_choices(text), f"{name} shows choices as lines, which Taska refuses (FORMS)")

    def test_every_example_command_is_one_taska_accepts(self) -> None:
        seen = 0
        for name, text in TEXTS.items():
            for m in EXAMPLE.finditer(text):
                line = (m.group(1) or m.group(2)).strip()
                if "|" in line or "<" in line:
                    continue
                seen += 1
                for _, out in language.parse(line):
                    self.assertNotIsInstance(out, Exception, f"{name}: `{line}` is refused: {out}")
        self.assertGreater(seen, 25)  # the examples are found at all


if __name__ == "__main__":
    unittest.main()
