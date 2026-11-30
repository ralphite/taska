"""An agent's asks as records (T910, D166; first T749, Yadong r1248, D132): each waits until the user answers it or the
session that asked takes it back; an answer may answer some of them (r1253: the others keep waiting), and the agent
picks up what was answered."""

import unittest

from support import ProjectCase
from taska.agent_text import render
from taska.domain import rules

FORM = '```form\n{"form": [{"id": "turn", "type": "one", "ask": "Turn the page by itself?", "options": ["Yes", "No"]}]}\n```'
FORM2 = '```form\n{"form": [{"id": "part", "type": "one", "ask": "Send a part?", "options": ["Yes", "No"]}]}\n```'


class QuestionsInARow(ProjectCase):
    def setUp(self):
        super().setUp()
        self.run_one({"op": "new", "title": "Export"}, "claude")
        self.asks = [self.ask(q) for q in (FORM, FORM2, "What else?")]

    def run_one(self, cmd, by="you", session=""):
        lines, _ = self.p.run([(0, cmd)], by, session=session)
        self.assertTrue(lines[0].startswith("ok"), lines)
        return lines[0]

    def refused(self, cmd, by="you", session=""):
        lines, _ = self.p.run([(0, cmd)], by, session=session)
        self.assertTrue(lines[0].startswith("err"), lines)
        return lines[0]

    def ask(self, text, session=""):
        self.run_one({"op": "say", "ref": "T1", "kind": "ask", "text": text}, "claude", session)
        return self.p.state.tasks[1].thread[-1].id

    def open_ids(self):
        return [x.id for x in rules.open_asks(self.p.state.tasks[1])]

    def answer(self, text, answers=None):
        self.run_one({"op": "input", "text": text, "scope": "T1", "kind": "answer", **({"answers": answers} if answers else {})})

    def test_all_the_questions_wait(self):
        self.assertEqual(self.open_ids(), self.asks)
        self.assertEqual(rules.waiting(self.p.state.tasks[1]).id, self.asks[-1])

    def test_an_answer_to_some_leaves_the_others_waiting_and_the_agent_picks_it_up(self):
        a, b, c = self.asks
        self.answer("", [{"msg": a, "values": {"turn": 0}}, {"msg": b, "values": {"part": 1}}])
        self.assertEqual(self.open_ids(), [c])
        it = self.p.state.tasks[1]
        reply = it.thread[-1]
        self.assertEqual([x.msg for x in reply.answers], [a, b])
        self.assertEqual(reply.text, "Turn the page by itself? → Yes\nSend a part? → No")
        self.assertEqual(next(x for x in it.thread if x.id == a).answer.values, {"turn": 0})
        card = render.card(self.p.reading(), it)
        self.assertIn("still waiting on: What else?", card)
        self.assertIn('[answers #%d {"turn": 0}; #%d {"part": 1}]' % (a, b), card)
        self.assertTrue(rules.replied(it))  # the agent is given it: not skipped as waiting on the user
        self.answer("", [{"msg": c, "words": "A long one"}])
        self.assertEqual(self.open_ids(), [])
        self.assertEqual(next(x for x in it.thread if x.id == c).answer.words, "A long one")

    def test_words_naming_no_question_answer_them_all(self):
        self.answer("Yes to all")
        self.assertEqual(self.open_ids(), [])

    def test_a_later_word_of_the_agent_does_not_end_the_questions(self):
        self.run_one({"op": "say", "ref": "T1", "kind": "progress", "text": "On it."}, "claude")
        d = self.ask("One more?")
        self.assertEqual(self.open_ids(), self.asks + [d])

    def test_only_its_questions_can_be_named(self):
        self.refused({"op": "input", "text": "x", "scope": "T1", "kind": "answer", "answers": [{"msg": 999, "words": "x"}]})
        a = self.asks[0]
        self.assertIn("option by its number", self.refused(
            {"op": "input", "scope": "T1", "kind": "answer", "answers": [{"msg": a, "values": {"turn": 2}}]}))
        self.assertIn("no question 'nope'", self.refused(
            {"op": "input", "scope": "T1", "kind": "answer", "answers": [{"msg": a, "values": {"nope": 0}}]}))
        self.assertIn("take values, not words", self.refused(
            {"op": "input", "scope": "T1", "kind": "answer", "answers": [{"msg": a, "values": {"turn": 0}, "words": "x"}]}))

    def test_answered_again_the_latest_counts(self):
        a = self.asks[0]
        self.answer("", [{"msg": a, "values": {"turn": 0}}])
        self.answer("Changed my mind", [{"msg": a, "values": {"turn": 1}}])
        x = next(m for m in self.p.state.tasks[1].thread if m.id == a)
        self.assertEqual((x.state, x.answer.values), ("answered", {"turn": 1}))
        self.assertEqual(self.p.state.tasks[1].thread[-1].text, "Turn the page by itself? → No\n\nChanged my mind")

    def test_a_comment_on_a_document_answers_nothing(self):
        self.run_one({"op": "doc", "ref": "T1", "md": "# Plan\n\nStep one."}, "claude")
        self.run_one({"op": "dc", "d": "D1", "para": "0", "text": "Looks fine"})
        self.assertEqual(self.open_ids(), self.asks)


class TakingBack(ProjectCase):
    """withdraw takes back the asking session's own open questions, and is refused when there are none (D166)."""

    def setUp(self):
        super().setUp()
        lines, _ = self.p.run([(0, {"op": "new", "title": "Export"})], "claude")
        self.assertTrue(lines[0].startswith("ok"), lines)

    def say(self, kind, text, session):
        lines, _ = self.p.run([(0, {"op": "say", "ref": "T1", "kind": kind, "text": text})], "claude", session=session)
        return lines[0]

    def states(self):
        return [(x.ses, x.state) for x in self.p.state.tasks[1].thread if x.kind == "ask"]

    def test_one_session_takes_back_only_its_own(self):
        self.say("ask", "A's question?", "a")
        self.say("ask", "B's question?", "b")
        self.assertTrue(self.say("withdraw", "Not needed", "b").startswith("ok"))
        self.assertEqual(self.states(), [("a", "open"), ("b", "withdrawn")])
        self.assertEqual(rules.waiting(self.p.state.tasks[1]).ses, "a")

    def test_nothing_of_its_own_to_take_back_is_refused(self):
        self.say("ask", "A's question?", "a")
        line = self.say("withdraw", "Never mind", "b")
        self.assertTrue(line.startswith("err") and "no open question of yours" in line, line)
        self.assertEqual(self.states(), [("a", "open")])

    def test_another_sessions_ask_does_not_displace_one(self):
        self.say("ask", "A's question?", "a")
        self.say("progress", "B worked on it", "b")
        self.say("ask", "B's question?", "b")
        self.assertEqual(self.states(), [("a", "open"), ("b", "open")])

    def test_a_deleted_answer_opens_the_question_again(self):
        self.say("ask", "A's question?", "a")
        lines, _ = self.p.run([(0, {"op": "input", "text": "Yes", "scope": "T1"})], "you")
        rid = lines[0].split()[1]
        self.assertEqual(self.states(), [("a", "answered")])
        self.p.run([(0, {"op": "delete", "id": rid})], "you")
        self.assertEqual(self.states(), [("a", "open")])
        self.p.run([(0, {"op": "restore", "id": rid})], "you")
        self.assertEqual(self.states(), [("a", "answered")])


if __name__ == "__main__":
    unittest.main()
