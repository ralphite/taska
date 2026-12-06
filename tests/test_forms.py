"""Forms (T910, Yadong r1528 r1535, D166): one reader of the ```form block, used when text is written; a wrong form is
refused whole with what is wrong and where, and what is kept is the structure, answered with a value per question."""

import json
import unittest

from support import ProjectCase
from taska.domain.forms import FormBlock, Question, answer_lines, check_values, read_forms
from taska.domain.vocab import Refused
from taska.agent_text import render
from taska.page_api import views


def block(*questions, lang="form", extra=None):
    return f"```{lang}\n" + json.dumps({"form": list(questions), **(extra or {})}) + "\n```"


ONE = {"id": "scope", "type": "one", "ask": "Redo it?", "options": ["Yes", "No"]}
MANY = {"id": "tests", "type": "many", "ask": "Which tests?", "options": ["Unit", "Browser"]}
TEXT = {"id": "note", "type": "text", "ask": "Anything else?"}

# text -> the questions read (ids, per block, with the block's place among the fences) or the exact refusal
TABLE = [
    ("words, then a form, then words", "Two things:\n\n" + block(ONE, MANY, TEXT) + "\n\nThanks.",
     [(0, ["scope", "tests", "note"])]),
    ("json with form is a form", block(ONE, lang="json"), [(0, ["scope"])]),
    ("json of another kind is code", '```json\n{"a": 1}\n```', []),
    ("broken json of another kind is code", '```json\n{"a": \n```', []),
    ("other code before counts as a fence", "```sh\nls\n```\n" + block(ONE), [(1, ["scope"])]),
    ("two blocks", block(ONE) + "\n\nand\n\n" + block(MANY), [(0, ["scope"]), (1, ["tests"])]),
    ("indented under a list item", "- first\n  " + block(ONE).replace("\n", "\n  "), [(0, ["scope"])]),
    ("same option words in two questions", block(ONE, dict(ONE, id="again")), [(0, ["scope", "again"])]),
    ("an option with an arrow", block(dict(ONE, options=["A → B", "B → A"])), [(0, ["scope"])]),
    ("not json", "```form\n{form: []}\n```",
     "form 1: not valid JSON (line 1, column 2: Expecting property name enclosed in double quotes)"),
    ("broken json meant as a form", '```json\n{"form": [}\n```',
     "form 1: not valid JSON (line 1, column 11: Expecting value)"),
    ("no form key", '```form\n[{"id": "a"}]\n```', 'form 1: expected {"form": [questions]}'),
    ("another top key", block(ONE, extra={"title": "x"}),
     "form 1: unknown key 'title' (a form block is {\"form\": [questions]})"),
    ("no questions", block(), 'form 1: no questions ("form" is a list of questions)'),
    ("not an object", '```form\n{"form": ["a"]}\n```',
     'form 1 question 1: expected an object {"id", "type", "ask", "options"}'),
    ("unknown key", block(dict(ONE, opts=[])), "form 1 question 1: unknown key 'opts' (keys: id, type, ask, options)"),
    ("no id", block({k: v for k, v in ONE.items() if k != "id"}),
     'form 1 question 1: id must be letters, digits, - or _ (up to 40), like "scope"'),
    ("id repeats across blocks", block(ONE) + "\n" + block(dict(MANY, id="scope")),
     "form 2 question 1: id 'scope' repeats form 1 question 1 (ids are unique in a message or document)"),
    ("bad type", block(dict(ONE, type="single")), 'form 1 question 1: type must be one, many or text, not "single"'),
    ("empty ask", block(ONE, dict(MANY, ask=" ")), "form 1 question 2: ask is empty"),
    ("one option", block(dict(ONE, options=["Yes"])), "form 1 question 1: a one question needs at least 2 options"),
    ("no options", block({k: v for k, v in MANY.items() if k != "options"}),
     "form 1 question 1: a many question needs options: a list of at least 2"),
    ("empty option", block(dict(ONE, options=["Yes", " "])), "form 1 question 1: option 2 is empty"),
    ("options repeat", block(TEXT, dict(ONE, options=["Yes", "Yes"])), "form 1 question 2: options repeat 'Yes'"),
    ("text with options", block(dict(TEXT, options=["a", "b"])), "form 1 question 1: a text question has no options"),
]


class Reading(unittest.TestCase):
    def test_the_table(self):
        for name, text, want in TABLE:
            with self.subTest(name):
                if isinstance(want, str):
                    with self.assertRaises(Refused) as got:
                        read_forms(text)
                    self.assertEqual(str(got.exception), want)
                else:
                    self.assertEqual([(f.at, [q.id for q in f.questions]) for f in read_forms(text)], want)

    def test_what_is_read_is_kept_as_written(self):
        [f] = read_forms(block(ONE, MANY, TEXT))
        self.assertEqual(f, FormBlock(at=0, questions=(Question("scope", "one", "Redo it?", ("Yes", "No")),
                                                       Question("tests", "many", "Which tests?", ("Unit", "Browser")),
                                                       Question("note", "text", "Anything else?"))))
        self.assertEqual(FormBlock.from_row(f.to_row()), f)


class Answering(unittest.TestCase):
    qs = read_forms(block(ONE, MANY, TEXT, dict(ONE, id="again", options=["A → B", "Yes"])))[0].questions

    def test_values_are_checked_against_their_questions(self):
        self.assertEqual(check_values(self.qs, {"tests": [1, 0], "scope": 1, "note": " hi "}),
                         {"scope": 1, "tests": [0, 1], "note": "hi"})
        self.assertEqual(check_values(self.qs, {"tests": [], "note": ""}), {})  # nothing picked: not answered
        for values, why in [({"scope": 2}, "answer to 'scope': one option by its number, 0 to 1"),
                            ({"scope": True}, "answer to 'scope': one option by its number, 0 to 1"),
                            ({"tests": [0, 0]}, "answer to 'tests': the options' numbers, each once, 0 to 1"),
                            ({"tests": 0}, "answer to 'tests': the options' numbers, each once, 0 to 1"),
                            ({"note": 3}, "answer to 'note': words"),
                            ({"x": 1}, "answer: no question 'x'"),
                            ([1], "answer: expected {question id: value}")]:
            with self.subTest(why):
                with self.assertRaises(Refused) as got:
                    check_values(self.qs, values)
                self.assertEqual(str(got.exception), why)

    def test_lines_say_each_answer_with_its_question(self):
        self.assertEqual(answer_lines(self.qs, {"scope": 0, "tests": [0, 1], "note": "No → yes", "again": 0}),
                         ["Redo it? → Yes", "Which tests? → Unit · Browser", "Anything else? → No → yes",
                          "Redo it? → A → B"])


class RoundTrip(ProjectCase):
    """form -> answer -> stored -> read back -> shown, the same as picked: options with the same words in two
    questions, an option with "→", one and many mixed, several questions; and the document's forms the same way."""

    def setUp(self):
        super().setUp()
        self.do({"op": "new", "title": "Export"}, "claude")

    def do(self, cmd, by="you"):
        lines, _ = self.p.run([(0, cmd)], by)
        self.assertTrue(lines[0].startswith("ok"), lines)
        return lines[0]

    def test_an_ask_answered_question_by_question(self):
        text = "Two things:\n\n" + block(ONE, MANY, TEXT, dict(ONE, id="again", options=["A → B", "Yes"]))
        self.do({"op": "say", "ref": "T1", "kind": "ask", "text": text}, "claude")
        it = self.p.state.tasks[1]
        ask = it.thread[-1]
        self.assertEqual([q.id for q in ask.form[0].questions], ["scope", "tests", "note", "again"])
        self.assertEqual(ask.text, text)  # the words as written
        values = {"scope": 1, "tests": [0, 1], "note": "Keep → it", "again": 0}
        self.do({"op": "input", "text": "Thanks", "scope": "T1", "kind": "answer", "answers": [{"msg": ask.id, "values": values}]})
        self.assertEqual((ask.state, ask.answer.values), ("answered", values))
        reply = it.thread[-1]
        self.assertEqual(reply.text, "Redo it? → No\nWhich tests? → Unit · Browser\nAnything else? → Keep → it\n"
                                     "Redo it? → A → B\n\nThanks")
        sent = views.message_view(ask)  # as the page gets it
        self.assertEqual(sent["answer"]["values"], values)
        self.assertEqual(sent["form"][0]["questions"][3], {"id": "again", "type": "one", "ask": "Redo it?", "options": ["A → B", "Yes"]})

    def test_a_document_form_answered_and_kept_when_written_again(self):
        md = "# Plan\n\nPick:\n\n" + block(ONE, MANY)
        self.do({"op": "doc", "ref": "T1", "md": md}, "claude")
        self.do({"op": "input", "scope": "T1", "kind": "answer", "answers": [{"d": 1, "values": {"scope": 0}}]})
        self.do({"op": "input", "scope": "T1", "kind": "answer", "answers": [{"d": 1, "values": {"tests": [1]}}]})
        d = self.p.state.docs[1]
        self.assertEqual(d.answer.values, {"scope": 0, "tests": [1]})
        self.assertEqual(self.p.state.tasks[1].thread[-1].text, "Answered in D1:\n- Which tests? → Browser")
        read = render.doc_text(self.p.reading(), d)  # what an agent reads of the document: the answers too
        self.assertIn('answers to its forms: {"scope": 0, "tests": [1]}\n   Redo it? → Yes\n   Which tests? → Browser', read)
        self.do({"op": "doc", "d": "D1", "md": md.replace('"Browser"', '"E2E"')}, "claude")
        self.assertEqual(d.answer.values, {"scope": 0})  # the question changed: its answer goes, the other stays
        view = views.doc_view(d)
        self.assertEqual((view["form"][0]["at"], view["answer"]["values"]), (0, {"scope": 0}))

    def test_a_form_written_without_an_indent_is_the_asks(self):
        lines, _ = self.p.run(self.p_parse("T1 ask Pick:\n```form\n" + block(ONE)[8:-4] + "\n```\nT1 progress next"), "claude")
        self.assertTrue(all(x.startswith("ok") for x in lines), lines)
        ask = next(x for x in self.p.state.tasks[1].thread if x.kind == "ask")
        self.assertEqual([q.id for q in ask.form[0].questions], ["scope"])
        lines, _ = self.p.run(self.p_parse("```\nT1 ask Wrapped?\n```"), "claude")  # a fence around the commands goes
        self.assertEqual(self.p.state.tasks[1].thread[-1].text, "Wrapped?")

    def p_parse(self, text):
        from taska.agent_text.language import parse
        return parse(text)

    def test_a_wrong_form_keeps_nothing(self):
        before = len(self.p.state.events)
        for cmd in [{"op": "say", "ref": "T1", "kind": "ask", "text": block(dict(ONE, options=["Yes", "Yes"]))},
                    {"op": "doc", "ref": "T1", "md": "# P\n\n" + block(dict(ONE, type="pick"))},
                    {"op": "say", "ref": "T1", "kind": "progress", "text": block(ONE)},
                    {"op": "set", "ref": "T1", "f": {"body": block(ONE)}}]:
            lines, _ = self.p.run([(0, cmd)], "claude")
            self.assertTrue(lines[0].startswith("err"), lines)
        self.assertEqual(len(self.p.state.events), before)
        lines, _ = self.p.run([(0, {"op": "say", "ref": "T1", "kind": "progress", "text": block(ONE)})], "claude")
        self.assertEqual(lines[0], "err: a form asks the user: post it with `T1 ask`, not progress")

    def test_old_choice_lines_are_refused_with_the_form_to_send(self):
        """T926 (Yadong r1541): agents with an old guide kept asking with "- ( )" lines, shown as plain lines. They are
        refused, nothing kept, and the refusal holds the same ask as a form, which goes through as it is."""
        before = len(self.p.state.events)
        lines, _ = self.p.run(self.p_parse("T1 ask Compare them?\n    - ( ) Compare\n    - ( ) Leave it"), "claude")
        self.assertTrue(lines[0].startswith(("err: choices to tap", "err L1: choices to tap")), lines)
        self.assertEqual(len(self.p.state.events), before)
        again = lines[0].split("send this instead:\n", 1)[1]
        lines, _ = self.p.run(self.p_parse(again), "claude")
        self.assertTrue(lines[0].startswith("ok"), lines)
        ask = self.p.state.tasks[1].thread[-1]
        self.assertEqual(ask.form[0].questions[0], Question(id="q1", type="one", ask="Compare them?", options=("Compare", "Leave it")))
        lines, _ = self.p.run([(0, {"op": "doc", "ref": "T1", "md": "# Plan\n\nWhich?\n- [ ] A\n- [ ] B"})], "claude")
        self.assertTrue(lines[0].startswith(("err: choices to tap", "err L1: choices to tap")), lines)
        self.assertIn('"type": "many", "ask": "Which?", "options": ["A", "B"]', lines[0])
        for text in ("Done:\n- [x] tests\n- [x] ship", "One left:\n- [ ] review"):  # not an ask: a list stays a list
            self.assertTrue(self.do({"op": "say", "ref": "T1", "kind": "progress", "text": text}, "claude").startswith("ok"))
        self.do({"op": "say", "ref": "T1", "kind": "ask", "text": "Need one thing:\n- [ ] a key"}, "claude")  # one: no choice


if __name__ == "__main__":
    unittest.main()
