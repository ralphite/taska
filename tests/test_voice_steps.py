"""T697 r(D121), Yadong's decisions on how a voice note becomes words:
1. the organizer writes a task's body from the note's tidied words, complete; the word-for-word line is given to it
   only to judge whether something was misheard;
2. every step that ran is kept (its model, its words or its error, how long it took, whether its words were chosen),
   in the transcript next to the audio and in what the page gets for the note;
3. no separate step turns Traditional characters Simplified: the transcribing and tidying instructions say so.
Change only on Yadong's explicit word. No model is called: the models here are fakes."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from collections import Counter
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

from support import ProjectCase
from taska.agent_text import render  # noqa: E402
from taska.agent_text.organizer_text import INSTRUCTIONS  # noqa: E402
from taska.domain import events as ev  # noqa: E402
from taska.infra import audio  # noqa: E402
from taska.domain import voice_words  # noqa: E402
from taska.domain.vocab import Refused  # noqa: E402
from taska.services import organizer, transcribe as tr  # noqa: E402
from taska.services.project import Project  # noqa: E402
from taska.services.voice_jobs import answer  # noqa: E402

SAID = "嗯那个导出的时候呢保留我设的那个那个筛选，然后列表也要记住。"
TIDIED = "导出的时候保留我设的筛选，然后列表也要记住。"
ASR = "嗯那个导出的时候呢保留我设的那个筛选然后列表也要记住"


def hearing(tidy=True):
    return tr.Hearing(context=lambda scope: (Counter(), [], []), fixes=lambda: [], prefs=lambda: "", tidy=lambda: tidy)


class Steps(unittest.TestCase):
    def setUp(self):
        self.patches = [mock.patch.object(tr.tools, name, value) for name, value in
                        (("processed_silence", lambda path, mime: 0.0), ("duration", lambda path: 0.0),
                         ("louder", lambda data, mime: b""), ("pieces", lambda path: ([], 0.0)),
                         ("derumbled", lambda data, mime: None))]
        self.patches.append(mock.patch.object(tr, "voice_asr", lambda audio, vocab, model=None: ASR))
        self.patches.append(mock.patch.object(tr, "ask", lambda *a, **k: TIDIED))
        self.patches.append(mock.patch.object(tr.time, "sleep", lambda s: None))
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def heard(self, main, tidy=True):
        with mock.patch.object(tr, "voice_main", main):
            return tr.transcribe(hearing(tidy), b"audio", "audio/webm", None)

    def test_every_step_is_kept_with_its_model_words_time_and_which_was_chosen(self):
        out = self.heard(lambda audio, prompt, model=None: SAID)
        steps = {s["step"]: s for s in out["steps"]}
        self.assertEqual([s["step"] for s in out["steps"]], ["pro", "asr", "tidy"])
        self.assertEqual((steps["pro"]["model"], steps["pro"]["text"], steps["pro"].get("chosen")), (tr.HEAR_MODELS[0], SAID, True))
        self.assertEqual((steps["asr"]["model"], steps["asr"]["text"], steps["asr"].get("chosen")), (tr.ASR_MODEL, ASR, None))
        self.assertEqual((steps["tidy"]["model"], steps["tidy"]["text"], steps["tidy"].get("chosen")), (tr.TIDY_MODEL, TIDIED, True))
        self.assertTrue(all(isinstance(s["secs"], float) for s in out["steps"]))
        self.assertEqual((out["tr"], out["heard"], out["tr_by"]), (TIDIED, SAID, "pro"))

    def test_a_step_that_failed_keeps_its_error_and_the_other_is_chosen(self):
        def refused(audio, prompt, model=None):
            raise Refused("Gemini refused it twice (OTHER)")
        out = self.heard(refused, tidy=False)
        steps = {s["step"]: s for s in out["steps"]}
        self.assertEqual(steps["pro"]["error"], "Gemini refused it twice (OTHER)")
        self.assertNotIn("text", steps["pro"])
        self.assertTrue(steps["asr"]["chosen"])
        self.assertNotIn("tidy", steps)  # not asked: not a step
        self.assertEqual(out["tr"], ASR)

    def test_the_strong_model_has_no_time_limit_and_is_asked_again_when_it_fails(self):
        # D121 (Yadong, 11-06): "why at most 10 s? there is no limit: wait for it, and when it fails, ask again"
        self.assertFalse(hasattr(tr, "PRO_CAP"))
        tries = []

        def flaky(audio, prompt, model=None):
            tries.append(model)
            if len(tries) < 3:
                raise Refused("Gemini HTTP 503")
            return SAID
        out = self.heard(flaky)
        self.assertEqual(len(tries), 3)
        steps = [s for s in out["steps"] if s["step"].startswith("pro")]
        self.assertEqual([s["step"] for s in steps], ["pro", "pro_2", "pro_3"])
        self.assertEqual([s.get("error") for s in steps[:2]], ["Gemini HTTP 503"] * 2)
        self.assertEqual((steps[2]["text"], steps[2].get("chosen"), out["tr_by"]), (SAID, True, "pro"))

    def test_hydrogen_thinking_deeply_hears_first_and_3_1_pro_takes_a_failed_try(self):
        # T783 (Yadong, r1336): "Hydrogen 深度思考做主力，3.1 Pro 只在它失败时用"; tidying is Hydrogen too
        self.assertEqual((tr.HEAR_MODELS, tr.THINK_LEVEL["gemini-4-hydrogen"]), (["gemini-4-hydrogen", "gemini-3.1-pro-preview"], "high"))
        self.assertEqual(tr.TIDY_MODEL, "gemini-4-hydrogen")
        tries = []

        def flaky(audio, prompt, model=None):
            tries.append(model)
            if len(tries) < 3:
                raise Refused("Gemini HTTP 503")
            return SAID
        out = self.heard(flaky)
        self.assertEqual(tries, ["gemini-4-hydrogen", "gemini-3.1-pro-preview", "gemini-3.1-pro-preview"])
        self.assertEqual([s["model"] for s in out["steps"] if s["step"].startswith("pro")], tries)

    def test_a_try_with_no_answer_in_30_s_fails_and_is_asked_again(self):
        # T697 (Yadong, 11-06, "照这个改"): each try waits PRO_TRY (30 s); a stalled one is a failed try
        self.assertEqual(tr.PRO_TRY, 30)
        tries = []

        def stalls_once(audio, prompt, model=None):
            tries.append(1)
            if len(tries) == 1:
                threading.Event().wait(0.3)  # time.sleep is a no-op in these tests
            return SAID
        with mock.patch.object(tr, "PRO_TRY", 0.1):
            out = self.heard(stalls_once)
        steps = [s for s in out["steps"] if s["step"].startswith("pro")]
        self.assertEqual([s["step"] for s in steps], ["pro", "pro_2"])
        self.assertIn("timed out", steps[0]["error"])
        self.assertEqual((steps[1]["text"], out["tr_by"]), (SAID, "pro"))

    def test_the_words_set_aside_are_kept_too(self):
        out = self.heard(lambda audio, prompt, model=None: "导出")  # it stopped early: the speech model's words
        steps = {s["step"]: s for s in out["steps"]}
        self.assertEqual((steps["pro"]["text"], steps["pro"].get("chosen"), steps["asr"].get("chosen")), ("导出", None, True))

    def only_the_speech_model_hears(self, check):  # T938
        def asr(audio, vocab, model=None):
            return check() if model == tr.ASR_CHECK_MODEL else "made up"
        with mock.patch.object(tr, "voice_asr", asr):
            return self.heard(lambda audio, prompt, model=None: "", tidy=False)

    def test_words_only_the_speech_model_heard_and_the_check_did_not_are_nobody_speaking(self):
        out = self.only_the_speech_model_hears(lambda: "")
        self.assertEqual((out["tr"], [s["step"] for s in out["steps"]]), ("", ["pro", "asr", "asr_check"]))

    def test_words_the_strong_model_missed_are_kept_when_the_check_heard_them_too(self):
        out = self.only_the_speech_model_hears(lambda: "Hey.")
        self.assertEqual((out["tr"], out["tr_by"]), ("Hey.", "asr"))
        self.assertEqual([s["step"] for s in out["steps"] if s.get("chosen")], ["asr_check"])

    def test_a_check_that_fails_loses_no_words(self):
        def busy():
            raise Refused("HTTP 429")
        out = self.only_the_speech_model_hears(busy)
        self.assertEqual((out["tr"], [s["step"] for s in out["steps"] if s.get("chosen")]), ("made up", ["asr"]))

    def test_chinese_words_get_chinese_marks(self):
        self.assertEqual(tr.full_width("这个适合吗? 是吧, 用 API 。Keep it, ok?"), "这个适合吗？是吧，用 API。Keep it, ok?")

    def test_a_rumble_louder_than_the_speech_is_taken_out_of_what_the_models_hear(self):  # T883
        heard = []
        def main(audio, prompt, model=None):
            heard.append(audio["inline_data"])
            return SAID
        with mock.patch.object(tr.tools, "derumbled", lambda data, mime: b"clean"):
            out = self.heard(main)
        self.assertEqual(heard[0], {"mime_type": "audio/webm", "data": "Y2xlYW4="})
        self.assertTrue(out["derumbled"])
        self.assertNotIn("derumbled", self.heard(lambda audio, prompt, model=None: SAID))

    def test_kept_next_to_the_audio_and_given_to_the_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Project(tmp, "demo")
            try:
                f = p.files.save("voice_0-08.webm", "audio/webm", b"audio").f
                res = self.heard(lambda audio, prompt, model=None: SAID)
                p.voice.keep(f, res)
                with open(p.file_path(f) + ".tr.json", encoding="utf-8") as fh:
                    self.assertEqual(json.load(fh)["steps"], res["steps"])
                with p.lock:
                    got = answer(f, p.voice.job(f))
                self.assertEqual([s["step"] for s in got["steps"]], ["pro", "asr", "tidy"])
            finally:
                p.close()


@unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
class Rumble(unittest.TestCase):  # T883
    def note(self, af):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "n.m4a")
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", af, "-t", "2", "-c:a", "aac", out], check=True)
            with open(out, "rb") as f:
                return f.read()

    def test_a_note_with_a_rumble_louder_than_the_speech_is_cleaned(self):
        noisy = self.note("aevalsrc=0.6*sin(2*PI*20*t)+0.05*sin(2*PI*800*t)*sin(2*PI*3*t):s=48000")
        self.assertTrue(audio.derumbled(noisy, "audio/mp4"))

    def test_a_clean_note_is_left_alone(self):
        self.assertIsNone(audio.derumbled(self.note("aevalsrc=0.3*sin(2*PI*800*t)*sin(2*PI*3*t):s=48000"), "audio/mp4"))


class Simplified(unittest.TestCase):
    def test_the_instructions_say_simplified_and_no_step_converts(self):
        for text in (voice_words.VOICE_SYSTEM, voice_words.VOICE_RULES, voice_words.TIDY_SYSTEM):
            self.assertIn("简体字", text)  # Simplified characters
        for gone in ("simplified", "T2S_SYSTEM", "T2S_HINT"):
            self.assertFalse(hasattr(tr, gone) or hasattr(voice_words, gone), gone)


class OrganizerBody(ProjectCase):
    def setUp(self):
        super().setUp()
        f = self.p.files.save("voice_0-08.webm", "audio/webm", b"audio")
        self.p.emit(ev.VoiceHeard(f=f.f, state="done", tidied=TIDIED, said=SAID, by="taska"))
        lines, _ = self.p.run([(0, {"op": "input", "text": "", "files": [{"f": f.f, "name": f.name, "mime": "audio/webm"}]})], "you")
        self.assertTrue(lines[0].startswith("ok"), lines)

    def test_the_word_for_word_line_is_only_to_check_for_misheard_words(self):
        with self.p.lock:
            text = organizer.context(self.p, self.p.state.inputs["r1"])
        self.assertIn("voice 0:08: " + TIDIED, text)
        said = next(line for line in text.split("\n") if SAID in line)
        self.assertIn("only to check whether a word was misheard", said)
        self.assertIn("never copy it into a body", said)

    def test_the_body_is_the_tidied_words_complete(self):
        self.assertIn("those are its tidied words, and the body is written from them,\n  complete", INSTRUCTIONS)
        self.assertIn("Leave out only fillers", INSTRUCTIONS)
        self.assertIn("rewrite\n  them by your own understanding", INSTRUCTIONS)
        self.assertIn('use\n  it only to judge whether a word in the tidied words was misheard', INSTRUCTIONS)
        self.assertNotIn("exactly as said", INSTRUCTIONS)

    def test_agents_read_the_note_as_before(self):
        with self.p.lock:
            card = render.input_card(self.p.reading(), self.p.state.inputs["r1"])
        self.assertIn("word for word: " + SAID, card)
        self.assertNotIn("misheard", card)


class TidyTime(unittest.TestCase):
    def test_a_long_note_is_given_time_to_tidy(self):
        # T788 (r1338): a 5-minute note (1636 characters, tidied in 10.5 to 11.6 s) was cut off at 8 s and kept its fillers
        self.assertEqual(tr.tidy_cap("短" * 20), tr.TIDY_CAP + 0.2)
        self.assertGreaterEqual(tr.tidy_cap("嗯" * 1636), 20)

    def test_a_long_note_is_given_time_to_hear(self):
        # T788 (r1339 "都做"): one try of the strong model waits 30 s and 1 s more for each 10 s of the note
        self.assertEqual(tr.try_cap(0), tr.PRO_TRY)
        self.assertEqual(tr.try_cap(300), tr.PRO_TRY + 30)

    def test_what_the_words_fell_back_from_is_told(self):
        # T788 (r1339): a fall back is not left silent: the nightly checks file it
        steps = [{"step": "pro", "model": "gemini-4-hydrogen", "error": "the strong model timed out after 30 s"},
                 {"step": "pro_2", "model": "gemini-3.1-pro-preview", "text": "words"},
                 {"step": "asr", "model": "x", "text": "words"},
                 {"step": "tidy", "model": "gemini-4-hydrogen", "tries": [{"error": "no answer within 8 s"}], "error": "no tidied words kept all the words"}]
        said = tr.fell_back(steps)
        self.assertEqual(len(said), 2)
        self.assertIn("gemini-4-hydrogen", said[0])
        self.assertIn("no answer within 8 s", said[1])
        self.assertEqual(tr.fell_back([{"step": "pro", "text": "w"}, {"step": "tidy", "tries": [{"text": "w", "kept": True}], "chosen": True}]), [])


if __name__ == "__main__":
    unittest.main()
