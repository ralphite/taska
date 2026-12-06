"""T910/T926: the Demos' data and recordings ask with forms. Choices written as lines ("- ( ) option") are refused by
the server and not drawn as choices by the page, so a Demo whose demo data (web/.storybook/demo-data) or recorded
answers (web/src/stories/demo/recordings) still had them would show plain lines where the page shows a form."""

from __future__ import annotations

import glob
import json
import os
import sqlite3
import sys
import unittest
from typing import Any, Iterator, Tuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

from taska.domain.form_migration import old_choices  # noqa: E402

DATA = os.path.join(ROOT, "web", ".storybook", "demo-data")
RECORDINGS = os.path.join(ROOT, "web", "src", "stories", "demo", "recordings")


def db_asks(path: str) -> Iterator[Tuple[str, str]]:
    """A demo project's log -> (where, text) for each ask in it, and each document's words."""
    con = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)  # immutable: no -wal or -shm beside it
    try:
        for seq, data in con.execute("SELECT seq, data FROM events"):
            row = json.loads(data)
            if row.get("kind") == "ask":
                yield f"event {seq}", row.get("text") or ""
            if row.get("k") == "doc":
                yield f"document event {seq}", row.get("md") or ""
    finally:
        con.close()


def recorded_asks(node: Any, at: str = "") -> Iterator[Tuple[str, str]]:
    """A recording -> (where, text) for each ask in the answers it holds."""
    if isinstance(node, dict):
        if node.get("kind") == "ask" and isinstance(node.get("text"), str):
            yield at, node["text"]
        for k, v in node.items():
            yield from recorded_asks(v, f"{at}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from recorded_asks(v, f"{at}[{i}]")


class DemoChoices(unittest.TestCase):
    def test_demo_data_asks_with_forms(self) -> None:
        dbs = sorted(os.path.join(d, "taska.db") for d, _, names in os.walk(DATA) if "taska.db" in names)
        self.assertTrue(dbs, "no demo data found")
        found = sorted({f"{os.path.relpath(path, ROOT)} {where}" for path in dbs for where, text in db_asks(path)
                        if old_choices(text) is not None})
        self.assertEqual(found, [], "choices written as lines, not a form (migrate the demo data: format 5)")

    def test_recordings_ask_with_forms(self) -> None:
        files = sorted(glob.glob(os.path.join(RECORDINGS, "*.json")))
        self.assertTrue(files, "no recordings found")
        found = set()
        for path in files:
            with open(path, encoding="utf-8") as fh:
                rec = json.load(fh)
            found |= {os.path.basename(path) for _, text in recorded_asks(rec) if old_choices(text) is not None}
        self.assertEqual(sorted(found), [], "recorded with choices written as lines, not a form (record it again:"
                         " docs/development.md, A Demo)")


if __name__ == "__main__":
    unittest.main()
