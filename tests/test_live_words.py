"""T938 (Yadong r1570): a voice note's words as you speak. The page hears the recording itself with Gemini's live model,
with a token Taska makes for it (never the key, never written to the log); the words it heard become the note's first
words, and when no model can hear the note after all, they are its words. No model is called: Gemini here is a fake."""

import os
import sys
import threading
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from support import ProjectCase
from taska.infra.gemini import Gemini  # noqa: E402
from taska.services import live_words  # noqa: E402
from taska.services.voice_jobs import answer  # noqa: E402

FID = "f1-voice_0-08.webm"
LIVE = "导出的时候要保留我选的筛选。"
FINAL = "导出时要保留我选的筛选。"


class Token(unittest.TestCase):
    def test_a_page_gets_a_token_for_one_session_and_the_log_never_has_it(self):
        sent = []

        def post(url, data, headers, timeout):
            sent.append((url, data))
            return {"name": "auth_tokens/SECRET"}

        g = Gemini(key=lambda: "k", post=post)
        with self.assertLogs("taska", "INFO") as logged:
            self.assertEqual(g.live_token("voice", live_words.setup_of(["Taska"])), "auth_tokens/SECRET")
        self.assertTrue(sent[0][0].endswith("/auth_tokens"))
        self.assertIn(b'"uses": 1', sent[0][1])
        self.assertNotIn("SECRET", repr([r.__dict__.get("f") for r in logged.records]))

    def test_no_key_no_way_in(self):
        with mock.patch.object(live_words, "api_key", lambda: None):
            self.assertEqual(live_words.session(None, [], None)["url"], "")  # type: ignore[arg-type]


class LiveWords(ProjectCase):
    def setUp(self):
        super().setUp()
        self.go = threading.Event()
        self.first = threading.Event()
        self.broken = False

        def transcriber(data, mime, scope, path, first):
            first("导出时保留筛选")
            self.first.set()
            self.go.wait(10)
            if self.broken:
                raise RuntimeError("Gemini HTTP 400: bad audio")
            return {"tr": FINAL, "tr_by": "pro", "steps": [{"step": "pro", "model": "m", "text": FINAL}]}

        self.p.voice.set_transcriber(transcriber)
        self.assertEqual(self.p.files.save("voice 0-08.webm", "audio/webm", b"audio").f, FID)

    def tearDown(self):
        self.go.set()
        job = self.p.voice.jobs.get(FID)
        if job:
            with self.p.lock:
                self.p.news.wait_for(lambda: job.done, timeout=5)
        super().tearDown()

    def heard_live(self):
        self.p.voice.start(FID, b"audio", "audio/webm", None)
        self.p.voice.said_live(FID, LIVE)
        self.assertTrue(self.first.wait(5))

    def finish(self):
        job = self.p.voice.jobs[FID]
        self.go.set()
        with self.p.lock:
            self.p.news.wait_for(lambda: job.done, timeout=5)
        return job

    def test_they_are_its_first_words_until_the_strong_models_come(self):
        self.heard_live()
        with self.p.lock:
            got = answer(FID, self.p.voice.jobs[FID])
        self.assertEqual((got["tr"], got["more"]), (LIVE, True))  # the speech model's first words do not replace them
        self.assertEqual(self.p.state.voices[FID].words, LIVE)
        job = self.finish()
        self.assertEqual(self.p.state.voices[FID].words, FINAL)
        self.assertEqual([s["step"] for s in job.res["steps"]], ["live", "pro"])

    def test_no_model_could_hear_it_after_all_they_are_its_words(self):
        self.broken = True
        self.heard_live()
        with mock.patch("taska.services.voice_jobs.RETRY_PAUSES", ()):
            job = self.finish()
        self.assertEqual((job.err, job.tr, job.res["tr_by"]), ("", LIVE, "live"))
        self.assertEqual((self.p.state.voices[FID].state, self.p.state.voices[FID].words), ("done", LIVE))


if __name__ == "__main__":
    unittest.main()
