"""T741: a session waiting for work (/next?wait=N) is not woken by the task it already holds and works on, so a
background wait that only gets its own doing task back holds instead of answering at once; a plain /next still gives
that task (a session that lost its place finds it again), and anything new wakes the wait."""

import threading
import time
import unittest
import urllib.request

from support import ServerCase


class WaitOwnTask(ServerCase):
    def next(self, wait: int = 0, session: str = "main") -> "tuple[str, float]":
        url = self.p + f"/next?by=claude-code&session={session}" + (f"&wait={wait}" if wait else "")
        t0 = time.time()
        text = urllib.request.urlopen(url, timeout=wait + 10).read().decode()
        return text, time.time() - t0

    def test_a_wait_holds_over_its_own_doing_task_and_wakes_for_new_work(self) -> None:
        self.do("new P1 now Ship the export\n", session="main")
        self.page({"op": "set", "ref": "T1", "f": {"status": "open"}})
        first, _ = self.next()
        self.assertIn("next T1", first)
        self.page({"op": "set", "ref": "T1", "f": {"status": "doing"}})
        self.assertIn("next T1", self.next()[0])  # it holds its doing task

        # its own doing task again: the wait holds to its end, then says it once
        text, took = self.next(wait=2)
        self.assertGreaterEqual(took, 1.8, "the wait was woken by the task it already holds")
        self.assertIn("next T1", text)

        # a plain /next still gives the session its task at once
        text, took = self.next()
        self.assertIn("next T1", text)
        self.assertLess(took, 1.5)

        # something new wakes the wait before its end
        later = threading.Timer(1.0, lambda: self.page({"op": "input", "text": "Also the sort, please.", "q": "w1"}))
        later.start()
        text, took = self.next(wait=8)
        later.join()
        self.assertLess(took, 6, "new work did not wake the wait")
        self.assertNotIn("nothing to do now", text)

    def test_a_wait_is_not_woken_by_an_input_on_a_task_another_session_is_on(self) -> None:
        """T66: a session's /listen returned at once, again and again, with the user's words on tasks other sessions
        were working on; the wait holds for them, and the session on the task gets them."""
        self.do("new P1 now Ship the export\n", session="main")
        self.page({"op": "set", "ref": "T1", "f": {"status": "open"}})
        self.next(session="main")
        self.do("T1 doing\n", session="main")
        later = threading.Timer(0.8, lambda: self.page({"op": "input", "text": "Also the PDF", "q": "w2", "scope": 1}))
        later.start()
        text, took = self.next(wait=3, session="other")
        later.join()
        self.assertGreaterEqual(took, 2.8, "an input on another session's task woke this wait")
        self.assertIn("inputs others are on (skip):", text)
        self.assertNotIn("Also the PDF", text)
        self.assertIn("Also the PDF", self.next(session="main")[0])


class ScriptWait(ServerCase):
    """A server of its own: the tests above leave tasks and inputs behind."""

    next = WaitOwnTask.next

    def test_the_script_wait_ends_with_nothing_to_do_when_only_its_own_task_is_there(self) -> None:
        """T922: Taska's script (listen=1) woke its session every 9 minutes with the task it was working on; at its end
        it says nothing to do now, so the script waits on, and it still wakes for new work."""
        self.do("new P1 now Ship the export\n", session="main")
        self.page({"op": "set", "ref": "T1", "f": {"status": "open"}})
        self.assertIn("next T1", self.next()[0])
        self.do("T1 doing\n", session="main")
        url = self.p + "/next?by=claude-code&session=main&listen=1&wait=2"
        t0 = time.time()
        text = urllib.request.urlopen(url, timeout=12).read().decode()
        self.assertEqual(text, "nothing to do now\n")
        self.assertGreaterEqual(time.time() - t0, 1.8, "the wait was woken by the task it already holds")
        self.assertIn("next T1", self.next()[0])  # a plain /next still gives it its task
        later = threading.Timer(1.0, lambda: self.page({"op": "input", "text": "Also the sort, please.", "q": "w3"}))
        later.start()
        text = urllib.request.urlopen(self.p + "/next?by=claude-code&session=main&listen=1&wait=8", timeout=18).read().decode()
        later.join()
        self.assertNotIn("nothing to do now", text)


if __name__ == "__main__":
    unittest.main()
