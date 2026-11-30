"""T916 (D165): the words of a message or a report stay words. `say src=r12 now it works` kept only "it works" (now
was read as an option), and `done later I will add tests` put the task in Later."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import support  # noqa: E402,F401  (the server on the path)
from taska.agent_text.language import parse  # noqa: E402


def one(text: str) -> list:
    return [c for _, c in parse(text)]


class Words(unittest.TestCase):
    def test_after_src_and_files_come_the_words(self) -> None:
        self.assertEqual(one("T3 say src=r12 now it works"),
                         [{"op": "say", "ref": "T3", "kind": "say", "text": "now it works", "src": "r12", "files": []}])
        self.assertEqual(one("T3 progress files=f1-a.png src=r3 later today")[0]["text"], "later today")

    def test_after_done_come_the_words_of_the_report(self) -> None:
        self.assertEqual(one("T3 done later I will add tests"),
                         [{"op": "set", "ref": "T3", "f": {"status": "done"}, "src": None},
                          {"op": "say", "ref": "T3", "kind": "progress", "text": "later I will add tests"}])
        self.assertEqual(one("T3 done src=r5 now it keeps the sort")[0]["src"], "r5")

    def test_options_before_the_status_still_count(self) -> None:
        self.assertEqual(one("T3 P1 later"), [{"op": "set", "ref": "T3", "f": {"pri": "P1", "when": "later"}, "src": None}])
        self.assertEqual(one("T3 doing P1"), [{"op": "set", "ref": "T3", "f": {"status": "doing", "pri": "P1"}, "src": None}])


if __name__ == "__main__":
    unittest.main()
