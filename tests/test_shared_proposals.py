"""T896: an agent may propose a change to a shared rule, and the user approves it the same way as a change to the
project's own rules. `rules propose shared=<name> <why>` with the section edits under it, sent to a project, is kept in
that project (its Rules tab, what needs the user); approved, it is the shared rule's next version, the agent's, with its
why, so every project that puts it in reads it; declined, nothing changes; a section it changes that changed in the
shared rule since it was written sends it back. A name no shared rule has is refused.
Change these only on Yadong's explicit word, and cite it."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.agent_text import render  # noqa: E402
from taska.agent_text.language import parse  # noqa: E402
from taska.domain import versions  # noqa: E402
from taska.page_api import views  # noqa: E402
from taska.services.workspace import Workspace  # noqa: E402

CODING = "## 需求（改功能时）\n\n- 先想清楚。\n\n## 测试\n\n- 按风险测。"
PROPOSE = "rules propose shared=编程 测试要先跑单元测试\n  replace ## 测试\n    - 先跑单元测试，再按风险测。\n"


class SharedProposals(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.ws = Workspace(self.tmp.name)
        self.p = self.ws.add("demo")
        self.other = self.ws.add("other")
        self.s = self.ws.shared_rules.add("编程")
        self.s.run([(0, {"op": "rules", "md": CODING})], "you")
        for q in (self.p, self.other):
            q.run([(0, {"op": "rules", "md": "{{编程}}\n\n## Own\n\n- mine"})], "you")

    def tearDown(self) -> None:
        self.ws.close()
        self.tmp.cleanup()

    def agent(self, text: str, p: object = None) -> str:
        return "\n".join((p or self.p).run(parse(text), "codex", session="s1")[0])  # type: ignore[attr-defined]

    def decide(self, pid: int, ok: bool) -> str:
        return "\n".join(self.p.run([(0, {"op": "rdecide", "p": pid, "ok": ok})], "you")[0])

    def waiting(self) -> list:
        return versions.waiting(self.p.state.rules)

    def test_kept_in_the_project_approved_it_is_the_shared_rules_next_version(self) -> None:
        said = self.agent(PROPOSE)
        self.assertIn("ok rules proposal", said)
        self.assertIn("“编程”", said)
        [prop] = self.waiting()
        self.assertEqual((prop.shared, prop.sname, prop.base), (self.s.slug, "编程", versions.last_write(self.s.state, self.s.state.rules)))
        self.assertEqual(self.p.state.rules.md, "{{编程}}\n\n## Own\n\n- mine")  # the project's own text is not changed
        self.assertIn("on the shared rules “编程”", render.rules_text(self.p.state, self.p.shared_texts()))
        # the page: which shared rules, the diff against their text now, not the project's
        row = views.rules_view(self.p.state, self.p.state.rules, self.p.shared_now())["proposals"][0]
        self.assertEqual(row["shared"], {"slug": self.s.slug, "name": "编程"})
        self.assertEqual((row["was"], row["on"]), (CODING, 1))
        self.assertEqual(row["md"], CODING.replace("- 按风险测。", "- 先跑单元测试，再按风险测。"))
        self.assertIn("ok P", self.decide(prop.id, True))
        vs = versions.versions(self.s.state, self.s.state.rules)
        self.assertEqual((vs[-1].v, vs[-1].by, vs[-1].whys, vs[-1].ses), (2, "codex", ["测试要先跑单元测试"], "s1"))
        self.assertEqual(self.s.state.rules.md, row["md"])
        self.assertEqual(self.p.state.rules.proposals[0].state, "approved")
        done = views.rules_view(self.p.state, self.p.state.rules, self.p.shared_now())["proposals"][0]
        self.assertEqual((done["was"], done["state"]), (self.s.state.rules.md, "approved"))  # decided: their text now
        for q in (self.p, self.other):  # every project that puts it in reads it
            self.assertIn("- 先跑单元测试，再按风险测。", render.rules_text(q.state, q.shared_texts()))
        self.assertEqual(self.p.state.rules.md, "{{编程}}\n\n## Own\n\n- mine")

    def test_declined_nothing_changes(self) -> None:
        self.agent(PROPOSE)
        [prop] = self.waiting()
        self.assertIn("declined", self.decide(prop.id, False))
        self.assertEqual(self.s.state.rules.md, CODING)
        self.assertEqual(self.p.state.rules.proposals[0].state, "declined")

    def test_sent_back_when_its_section_changed_in_the_shared_rule_since(self) -> None:
        self.agent(PROPOSE)
        self.agent("rules propose shared=编程 需求要写清\n  replace ## 需求（改功能时）\n    - 写清楚。\n")
        [first, second] = self.waiting()
        self.s.run([(0, {"op": "rules", "md": CODING.replace("- 按风险测。", "- 测全部。")})], "you")
        self.assertIn("sent back", self.decide(first.id, True))
        self.assertEqual(self.p.state.rules.proposals[0].state, "stale")
        self.assertIn("测试", self.p.state.rules.proposals[0].note)
        self.assertEqual(self.s.state.rules.md, CODING.replace("- 按风险测。", "- 测全部。"))  # nothing written
        self.assertIn("approved", self.decide(second.id, True))  # another section: it still applies
        self.assertIn("- 写清楚。", self.s.state.rules.md)

    def test_the_projects_own_writes_do_not_send_it_back(self) -> None:
        self.agent("rules propose shared=编程 全部重写\n  whole\n    ## 测试\n\n    - 只测改动。\n")
        self.p.run([(0, {"op": "rules", "md": "{{编程}}\n\n## Own\n\n- changed"})], "you")
        [prop] = self.waiting()
        self.assertIn("approved", self.decide(prop.id, True))
        self.assertEqual(self.s.state.rules.md, "## 测试\n\n- 只测改动。")

    def test_refused_unknown_name_no_change_or_an_include(self) -> None:
        self.assertIn("err", self.agent(PROPOSE.replace("shared=编程", "shared=写作")))
        self.assertIn("编程", self.agent(PROPOSE.replace("shared=编程", "shared=写作")))  # the names it has
        self.assertIn("err", self.agent("rules propose shared=编程 同样\n  replace ## 测试\n    - 按风险测。\n"))
        self.assertIn("err", self.agent("rules propose shared=编程 套娃\n  add ## 别的\n    {{通用}}\n"))
        self.assertEqual(self.waiting(), [])
        # its name any case and spacing, in quotes, or its address
        self.ws.shared_rules.add("Code Style")
        self.assertIn("ok", self.agent('rules propose shared="code  style" Start it\n  whole\n    - Short lines.\n'))
        self.assertIn("ok", self.agent(PROPOSE.replace("shared=编程", f"shared={self.s.slug}")))

    def test_only_an_approve_writes_a_shared_rule(self) -> None:
        self.assertIn("err", "\n".join(self.s.run([(0, {"op": "rshared", "edits": [], "base": 0, "why": "x"})], "you")[0]))
        self.assertIn("err", "\n".join(self.p.run([(0, {"op": "rshared", "edits": [], "base": 0, "why": "x"})], "codex")[0]))
        self.assertIn("err", "\n".join(self.p.run(parse(PROPOSE), "you")[0]))  # the user changes it on its own page
        self.assertEqual(self.s.state.rules.md, CODING)

    def test_a_proposal_on_the_projects_own_rules_is_as_before(self) -> None:
        said = self.agent("rules propose Own rule\n  replace ## Own\n    - ours\n")
        self.assertIn("ok rules proposal", said)
        self.assertNotIn("shared", said)
        [prop] = self.waiting()
        self.assertIsNone(prop.shared)
        row = views.rules_view(self.p.state, self.p.state.rules, self.p.shared_now())["proposals"][0]
        self.assertNotIn("shared", row)
        self.assertNotIn("was", row)
        self.assertIn("approved", self.decide(prop.id, True))
        self.assertEqual(self.p.state.rules.md, "{{编程}}\n\n## Own\n\n- ours")
        self.assertEqual(self.s.state.rules.md, CODING)

    def test_it_reads_back_the_same_after_a_restart(self) -> None:
        self.agent(PROPOSE)
        self.ws.close()
        self.ws = Workspace(self.tmp.name)
        self.p = self.ws.projects["demo"]
        self.s = self.ws.shared_rules.get(self.s.slug)
        [prop] = self.waiting()
        self.assertEqual(prop.sname, "编程")
        self.assertIn("approved", self.decide(prop.id, True))
        self.assertIn("先跑单元测试", self.s.state.rules.md)


if __name__ == "__main__":
    unittest.main()
