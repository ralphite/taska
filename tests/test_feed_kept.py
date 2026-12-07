"""T899 (Yadong r1553): opening a project after a Taska update downloaded all of it again over the tunnel (2.2 MB for
Taska), because a restart forgot what each page was last sent. What was served is kept on disk; the next run sends a
page whose copy is from before only what changed since."""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from taska.page_api.sync import Cursor, Feed


def ents(**tasks: str):
    return {"tasks": [{"n": int(n[1:]), "title": t} for n, t in tasks.items()], "inputs": [], "docs": [], "voices": []}


class FeedKept(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, ".page-feeds", "demo.json")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_a_copy_from_before_a_restart_gets_only_what_changed(self) -> None:
        a = Feed(self.path)
        first = a.view((1, 0), "boot1", lambda: ents(T1="one", T2="two", T3="three"), None)
        self.assertTrue(first["full"])
        a.save()

        b = Feed(self.path)  # the next run: new code may draw a task differently, and T2 went
        out = b.view((1, 0), "boot2", lambda: ents(T1="one", T3="THREE", T4="four"), Cursor.parse(first["cursor"]))
        self.assertFalse(out["full"])
        self.assertEqual([t["n"] for t in out["tasks"]], [3, 4])
        self.assertEqual(out["removed"]["tasks"], [2])

        # its cursor goes on in the run after, as does the one from two runs before
        b.save()
        c = Feed(self.path)
        same = c.view((1, 0), "boot3", lambda: ents(T1="one", T3="THREE", T4="four"), Cursor.parse(out["cursor"]))
        self.assertEqual((same["full"], same["tasks"]), (False, []))
        old = c.view((1, 0), "boot3", lambda: ents(T1="one", T3="THREE", T4="four"), Cursor.parse(first["cursor"]))
        self.assertEqual([t["n"] for t in old["tasks"]], [3, 4])

    def test_a_cursor_past_what_was_kept_gets_everything(self) -> None:
        a = Feed(self.path)
        a.view((1, 0), "boot1", lambda: ents(T1="one"), None)
        a.save()
        later = a.view((2, 0), "boot1", lambda: ents(T1="ONE"), None)  # served after the last save: a crash loses it
        b = Feed(self.path)
        out = b.view((1, 0), "boot2", lambda: ents(T1="one", T2="two"), Cursor.parse(later["cursor"]))
        self.assertTrue(out["full"])

    def test_nothing_kept_or_unreadable_gets_everything(self) -> None:
        os.makedirs(os.path.dirname(self.path))
        with open(self.path, "w") as f:
            f.write("{not json")
        out = Feed(self.path).view((1, 0), "b", lambda: ents(T1="one"), Cursor("b0", 1, 1, 0, "gone"))
        self.assertTrue(out["full"])
        self.assertTrue(Feed(None).view((1, 0), "b", lambda: ents(T1="one"), Cursor.parse("b0.1.1.0"))["full"])


if __name__ == "__main__":
    unittest.main()
