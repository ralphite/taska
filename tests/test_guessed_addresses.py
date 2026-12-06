"""T924 (Yadong approved 12-05): agent sessions kept asking for addresses Taska did not have (/guide, /help,
/task/T913, /inputs/r220, /docs/D157/comments) and had to find their way after a 404; those give what they name, and
another address an agent guesses tells it where the addresses are."""

import urllib.error
import urllib.request

from support import ServerCase


class GuessedAddresses(ServerCase):
    def read(self, path: str) -> "tuple[int, str]":
        try:
            r = urllib.request.urlopen(self.p + path, timeout=10)
            return r.status, r.read().decode()
        except urllib.error.HTTPError as ex:
            return ex.code, ex.read().decode()

    def test_the_guessed_addresses_give_what_they_name(self) -> None:
        self.page({"op": "new", "pri": "P1", "when": "now", "title": "Export loses the filter"})
        self.page({"op": "input", "text": "Also the PDF", "q": "g1", "scope": "T1"})
        self.page({"op": "doc", "ref": "T1", "title": "Why the filter goes", "md": "Because."})
        guide = self.read("/agent?by=claude-code")[1]
        for path in ("/guide", "/help"):
            self.assertEqual(self.read(path + "?by=claude-code"), (200, guide))
        for path, same in (("/task/T1", "/T1"), ("/tasks/T1", "/T1"), ("/inputs/r1", "/r1"), ("/input/r1", "/r1"),
                           ("/docs/D1/comments", "/D1"), ("/doc/D1", "/D1")):
            self.assertEqual(self.read(path + "?by=claude-code"), self.read(same + "?by=claude-code"), path)
        self.assertIn("Also the PDF", self.read("/inputs/r1?by=claude-code")[1])
        self.assertIn("Why the filter goes", self.read("/docs/D1/comments?by=claude-code")[1])
        self.assertIn("Export loses the filter", self.read("/task/T1?by=claude-code")[1])

    def test_another_guess_is_told_where_the_addresses_are(self) -> None:
        code, said = self.read("/howto?by=claude-code")
        self.assertEqual(code, 404)
        self.assertIn("/agent lists the addresses agents use", said)
        self.assertEqual(self.read("/howto")[0], 404)  # not an agent: a plain not found
        self.assertNotIn("/agent", self.read("/howto")[1])
