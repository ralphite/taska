"""The one-off rewrite to format 5 (T910, D166): old choices become forms, old ticked replies structured answers, and
what the talk's order closed stays closed; what cannot be read stays as written and is listed."""

import unittest

import support  # noqa: F401  (the server on the path)
from taska.domain import form_migration
from taska.domain.forms import read_forms
from taska.domain.projection import replay

T = "2026-11-01T09:00:00-08:00"


def say(n, kind, text, by="claude-code", **more):
    return {"k": "say", "n": n, "by": by, "kind": kind, "text": text, "src": None, "t": T, **more}


def reply(rid, n, text, **more):
    return {"k": "in", "id": rid, "by": "you", "text": text, "scope": n, "files": [], "t": T, **more}


ADD = {"k": "add", "n": 1, "by": "you", "title": "Export", "src": None, "tags": [], "pri": "P1", "when": "now",
       "status": "open", "body": "", "next": "", "parent": None, "t": T}


class Convert(unittest.TestCase):
    def test_runs_of_choices_become_one_form_each_with_the_line_above_as_their_question(self):
        c = form_migration.convert("Context.\n\nWhich format?\n- ( ) CSV\n- ( ) Excel\n\nAnd which columns?\n- [ ] Date\n- [x] Total")
        self.assertEqual(c.text.split("\n")[:2], ["Context.", ""])
        [a, b] = read_forms(c.text)
        self.assertEqual([(q.id, q.type, q.ask, q.options) for q in a.questions + b.questions],
                         [("q1", "one", "Which format?", ("CSV", "Excel")), ("q2", "many", "And which columns?", ("Date", "Total"))])
        self.assertEqual(c.groups[1].ticked, [1])

    def test_a_run_that_is_not_a_form_stays_words_with_its_ticks(self):
        c = form_migration.convert("Fix it?\n- [x] Yes")
        self.assertEqual(c.text, "Fix it?\n- ☑ Yes")
        self.assertEqual(c.left, ["one option only: Yes"])


class Rewrite(unittest.TestCase):
    def test_answers_and_closings(self):
        rows = [ADD,
                say(1, "ask", "Which format?\n- ( ) CSV\n- ( ) CSV → Excel"),  # 2
                reply("r1", 1, "✓ CSV → Excel\n\nThanks"),  # 3
                say(1, "ask", "Old question?\n- ( ) Yes\n- ( ) No"),  # 4
                say(1, "progress", "Moved on."),  # 5: closed #4 then
                say(1, "ask", "A?"), say(1, "ask", "B?\n- ( ) Yes\n- ( ) No"),  # 6, 7
                reply("r2", 1, "- B? → ✓ No", of=[7]),  # 8: only #7
                ]
        new, rep = form_migration.rewrite(rows)
        st = replay(new, lambda seq, why: self.fail(why))
        th = {x.id: x for x in st.tasks[1].thread}
        self.assertEqual((th[2].state, th[2].answer.values), ("answered", {"q1": 1}))
        self.assertEqual(th[3].text, "Which format? → CSV → Excel\n\nThanks")
        self.assertEqual(th[3].note, "Thanks")
        self.assertEqual(th[4].state, "withdrawn")
        self.assertEqual(th[5].withdraws, [4])
        self.assertEqual([(i, th[i].state) for i in (6, 7)], [(6, "open"), (7, "answered")])
        self.assertEqual(th[7].answer.values, {"q1": 1})
        self.assertEqual(rep.open_asks, [6])
        self.assertEqual((rep.asks, rep.answers, rep.closed), (3, 2, 1))


    def test_the_questions_open_after_are_those_open_before(self):
        # an agent's word after an ask leaves it open (it is still the latest row); a newer ask after that word starts
        # a row of its own, and the older one was no longer open: the word between closes it
        rows = [ADD, say(1, "ask", "Which?\n- ( ) A\n- ( ) B"), say(1, "progress", "Still on it.")]
        new, rep = form_migration.rewrite(rows)
        self.assertEqual([x.id for x in replay(new, lambda s, w: None).tasks[1].thread if x.state == "open"], [2])
        new, rep = form_migration.rewrite(rows + [say(1, "ask", "And?")])
        st = replay(new, lambda s, w: None)
        self.assertEqual([x.id for x in st.tasks[1].thread if x.state == "open"], [4])
        self.assertEqual(st.tasks[1].thread[1].withdraws, [2])
        self.assertEqual(form_migration.old_open(rows + [say(1, "ask", "And?")]), {4})


if __name__ == "__main__":
    unittest.main()
