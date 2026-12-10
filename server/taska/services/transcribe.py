"""Voice notes into words (T165, T101, T277, T256): two models listen at once, the project's own words are the hints,
where the two heard differently in a way that changes the meaning reviewers settle it (T724, services.voice_vote),
and the words they could not agree on are pointed out. A phone's processed recording is
heard by the strong model too; a quiet note again, made louder; a long note with few words again, piece by piece;
the words tidied when the user wants them tidied, the words as said kept. Every step that ran is kept with the note
(T697 r(D121)): its model, its words or its error, how long it took, and whether its words were chosen.

Only the standard library: Gemini over HTTPS (infra.gemini), afconvert / ffmpeg when the machine has them (infra.audio).
"""

from __future__ import annotations

import base64
import json
import os
import queue
import re
import threading
import time
from collections import Counter
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Tuple

from ..domain.vocab import Refused
from ..domain.voice_words import (TIDY_SYSTEM, VOICE_HINT, VOICE_SYSTEM, echoed, tidy_ok, voice_doubts, voice_glossary,
                                  voice_prompt, voice_short, voice_terms, voice_tokens, voice_vocab)
from ..infra import audio as tools
from ..infra.gemini import ATTEMPTS, ask, client, words_of
from . import voice_vote


def generate(model: str, body: Dict[str, Any], timeout: float = 120, attempts: int = ATTEMPTS) -> Dict[str, Any]:
    return client.generate("voice", model, body, timeout, attempts=attempts)


# T879: a strong model whose servers are busy (5xx) is asked once more at most, then that try has failed and the next
# model is asked: retrying gemini-4-hydrogen's 503s for its whole 30 s try kept a note 77 s from its words.
STRONG_ATTEMPTS = 2


@dataclass
class Hearing:
    """What a note is heard with: the project's context for it, the spellings fixed before, the user's preferences,
    whether the words are tidied."""
    context: Callable[[Optional[int]], Tuple["Counter[str]", List[str], List[str]]]
    fixes: Callable[[], List[Dict[str, Any]]]
    prefs: Callable[[], str]
    tidy: Callable[[], bool]
    # T822 (Yadong r1405): after how many seconds with no answer the strong model's next model is asked beside it
    # (None: only once it failed); and what its first try came to, (answered, seconds), told when it is done
    hedge: Callable[[], Optional[float]] = lambda: None
    heard: Callable[[bool, float], None] = lambda ok, secs: None


# How voice notes become text, measured on 59 real notes and 5 where nobody speaks (T101):
# - a fixed model version: an alias such as gemini-flash-latest moves to a newer model without notice;
# - a dedicated speech-to-text model at the same time, as a second opinion. It never made words up from silence,
#   never refused and never wrote Traditional characters, but it renders some English words in Chinese. So it only
#   decides whether anyone spoke, stands in when the main one gives nothing, and shows where the two disagree;
# - Simplified characters only: the transcribing and the tidying instructions say so (T697 r(D121): no separate
#   request to turn Traditional characters Simplified any more).
# - A phone's voice processing (iPhone Safari records through the one made for calls) can cut every pause to digital
#   silence and turn later phrases 10 to 30 dB quieter. On two such notes both models kept only the first few words,
#   whatever the format, loudness or silence was changed to; only the strong model heard the rest. Such a note (exact
#   digital silence inside the speech, which none of 59 notes from a computer had) is heard by it too.
# T687 (Yadong's choice, #9841, measured on 40 of his notes): the speech model's words show at once (~2 s); the strong
# model hears the note too and its words win (D121, 11-06: a try with no answer in 30 s fails and it is asked again); tidying
# and pieces use gemini-3.5-flash (tidying: median 1.7 s against 45 s, judged 4.04 against 4.29).
VOICE_MODEL = os.environ.get("TASKA_VOICE_MODEL", "gemini-3.5-flash")
# T938 (Yadong, r1569): Transcribe 1 in place of 3.5 Transcribe (41 real notes: as fast, 4.9% of its words not the final
# ones against 5.9%). It wrote words on one of 8 notes where nobody spoke, and 3.5 on none, so 3.5 is asked when only
# Transcribe 1 heard anyone.
ASR_MODEL = os.environ.get("TASKA_ASR_MODEL", "gemini-transcribe-1")
ASR_CHECK_MODEL = os.environ.get("TASKA_ASR_CHECK_MODEL", "gemini-3.5-transcribe")
PRO_MODEL = os.environ.get("TASKA_PRO_MODEL", "gemini-3.1-pro-preview")
# T783 (Yadong, r1336): the strong model is gemini-4-hydrogen thinking deeply, and a try it failed goes to 3.1 Pro
# (D135 round 2, 60 notes judged blind: as good as the final words, notes with a meaning changed 4 against 10, no
# failure, median 7.2 s; without thinking it turned "不需要" into "就需要"). Try i is asked of HEAR_MODELS[i] (the
# last one for the rest).
HEAR_MODELS = [m.strip() for m in os.environ.get("TASKA_HEAR_MODELS", f"gemini-4-hydrogen,{PRO_MODEL}").split(",") if m.strip()]
THINK_LEVEL = {"gemini-4-hydrogen": "high"}  # how much a strong model thinks; any other: low
# T783 (r1336): tidying is gemini-4-hydrogen without thinking (D135 round 2, 20 notes judged blind: 4.80 against 4.15
# for 3.5 Flash, 12 better, none worse; median 3.7 s against 1.4 s)
TIDY_MODEL = os.environ.get("TASKA_TIDY_MODEL", "gemini-4-hydrogen")
# How long one voice note may take, in seconds: the strong model once took 250 s on a phone note. Each model gets its
# own cap; what one did not finish in time is left out.
VOICE_CAP = float(os.environ.get("TASKA_VOICE_CAP", 50))  # the main and the speech model
PRO_TRIES = int(os.environ.get("TASKA_PRO_TRIES", 3))  # D121 (11-06): failed, the strong model is asked again
PRO_TRY = float(os.environ.get("TASKA_PRO_TRY", 30))  # T697 (11-06): one try with no answer in 30 s failed (the slowest answer was 8 s)


def try_cap(secs: float) -> float:
    """How long one try of the strong model may take for a note `secs` long: PRO_TRY and 1 s more for each 10 s of it
    (T788 r1339: gemini-4-hydrogen took 20 s on a 5-minute note; a longer one would be cut off at 30 s and asked of
    3.1 Pro after the wait)."""
    return PRO_TRY + max(0.0, secs) / 10
# T724: where the two disagree on what was said, reviewers settle it (services.voice_vote): the strong model, or the
# models named here in turn
VOTE_MODELS = [m.strip() for m in os.environ.get("TASKA_VOTE_MODELS", PRO_MODEL).split(",") if m.strip()]


def voice_main(audio: Dict[str, Any], prompt: str, model: Optional[str] = None) -> str:
    """The main transcript (VOICE_MODEL, in a JSON field so no preface or notes get in), or the strong model's. Gemini
    sometimes refuses a voice note for no reason it gives (promptFeedback.blockReason): asked once more, then left
    to the speech model."""
    for attempt in (1, 2):
        body: Dict[str, Any] = {"contents": [{"role": "user", "parts": [{"text": prompt}, audio]}],
                "systemInstruction": {"parts": [{"text": VOICE_SYSTEM}]},
                "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json",
                                     "responseSchema": {"type": "OBJECT", "properties": {"transcript": {"type": "STRING", "description": VOICE_HINT}},
                                                        "required": ["transcript"]}}}
        # The main one answers without thinking. A strong one thinks as THINK_LEVEL says, else a little (3.1 Pro: on
        # two phone notes it heard as much as with more thinking, in 7 s instead of 16).
        body["generationConfig"]["thinkingConfig"] = {"thinkingLevel": THINK_LEVEL.get(model, "low")} if model else {"thinkingBudget": 0}
        text, why = words_of(generate(model or VOICE_MODEL, body, timeout=240 if model else 120,
                                      attempts=STRONG_ATTEMPTS if model else ATTEMPTS))
        if why and attempt == 1:
            continue
        if why:
            raise Refused(f"Gemini refused it twice ({why})")
        try:
            return str(json.loads(text).get("transcript") or "").strip()
        except (ValueError, AttributeError):
            raise Refused("Gemini answered in an unexpected format")
    raise Refused("Gemini refused it")


def full_width(text: str) -> str:
    """Chinese words with the marks Chinese is written with: Transcribe 1 writes "适合吗? 是吧, " and "API 。" (T938)."""
    text = re.sub(r"(?<=[\u4e00-\u9fff])\s*([,?!;])\s*", lambda m: "，？！；"[",?!;".index(m.group(1))], text)
    return re.sub(r"\s+(?=[，。？！；、])", "", text).strip()


def voice_asr(audio: Dict[str, Any], vocab: List[str], model: Optional[str] = None) -> str:
    """The second opinion: the dedicated speech-to-text model, with the project's words. "" = nobody spoke."""
    body = {"contents": [{"role": "user", "parts": [audio]}], "generationConfig": {"audioTranscriptionConfig": {
        "mode": "VERBATIM", "languageCodes": ["cmn-Hans-CN", "en-US"], "customVocabulary": vocab}}}
    text, why = words_of(generate(model or ASR_MODEL, body))
    if why:
        raise Refused(f"the speech model refused it ({why})")
    return full_width(text)


def together(*fns: Callable[[], Any], wait: float = 360) -> List[Tuple[Any, Optional[BaseException]]]:
    """The first function here and the others in threads, all at the same time -> [(result, None) or (None, error)]."""
    out: List[Tuple[Any, Optional[BaseException]]] = [(None, Refused("no answer in time"))] * len(fns)

    def run(i: int, fn: Callable[[], Any]) -> None:
        try:
            out[i] = (fn(), None)
        except Exception as ex:  # one failing must not lose the others' answers
            out[i] = (None, ex)
    threads = [threading.Thread(target=run, args=(i, fn), daemon=True) for i, fn in enumerate(fns) if i]
    for t in threads:
        t.start()
    run(0, fns[0])
    end = time.time() + wait
    for t in threads:
        t.join(max(0, end - time.time()))
    return list(out)


def capped(fn: Callable[[], Any], secs: float, what: str, times: Optional[Dict[str, float]] = None, key: Optional[str] = None) -> Any:
    """fn() in a thread, given secs at most: its answer, or Refused("<what> timed out after N s"); the thread is left to
    finish on its own. times[key]: how long it took."""
    box, t0 = {}, time.time()

    def run():
        try:
            box["v"] = fn()
        except Exception as ex:
            box["e"] = ex
    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(max(0.0, secs))
    if times is not None and key:
        times[key] = round(time.time() - t0, 1)
    if t.is_alive():
        raise Refused(f"{what} timed out after {secs:.0f} s")
    if "e" in box:
        raise box["e"]
    return box["v"]


TIDY_CAP, TIDY_TRIES = float(os.environ.get("TASKA_TIDY_CAP", 8)), 3


def tidy_cap(text: str) -> float:
    """How long tidying `text` may take, in seconds: TIDY_CAP and 1 s more for each 100 characters (T788: the 8 s set
    for 3.5 Flash cut gemini-4-hydrogen off on a 5-minute note, 1636 characters tidied in 10.5 to 11.6 s, and the
    note kept its "呃" and "嗯")."""
    return TIDY_CAP + len(text) / 100
Step = Dict[str, Any]


def race(first: Callable[[], str], second: Callable[[], Callable[[], str]], after: float) -> Tuple[str, bool]:
    """first() now; when it has not answered in `after` seconds, second()() beside it (T822) -> (the first words
    either gave, whether the second was asked). Raises the last error when every one asked failed."""
    done: "queue.Queue[Tuple[Optional[str], Optional[BaseException]]]" = queue.Queue()

    def run(fn: Callable[[], str]) -> None:
        try:
            done.put((fn(), None))
        except Exception as ex:
            done.put((None, ex))
    threading.Thread(target=run, args=(first,), daemon=True).start()
    try:
        words, err = done.get(timeout=max(0.0, after))
    except queue.Empty:
        threading.Thread(target=run, args=(second(),), daemon=True).start()
        last: Optional[BaseException] = None
        for _ in range(2):
            words, err = done.get()
            if err is None:
                return str(words), True
            last = err
        raise last or Refused("the strong model failed")
    if err is not None:
        raise err
    return str(words), False


def strong(steps: List[Step], name: str, audio: Dict[str, Any], prompt: str, times: Dict[str, float], key: str, secs: float = 0,
           hedge: Optional[float] = None, heard: Callable[[bool, float], None] = lambda ok, secs: None) -> Callable[[], str]:
    """The strong model's words (Yadong on D121, 11-06: "not 10 s: wait, and when it fails, ask again"; T697: a try
    with no answer in PRO_TRY seconds has failed, as connections stalled for 4 to 6 minutes): up to PRO_TRIES tries,
    each its own step (every result kept), a little apart; try i asks HEAR_MODELS[i] (T783). T822 (r1405): with
    `hedge`, the second try starts beside the first once it has not answered in that many seconds (gemini-4-hydrogen
    never answered after 23 s, and waited 30 to 52 s for nothing on a tenth of the notes), and the first words win;
    `heard` is told what the first try came to, also when its words were not waited for."""
    def model(i: int) -> str:
        return HEAR_MODELS[min(i, len(HEAR_MODELS) - 1)]

    def hear(m: str) -> Callable[[], str]:  # a stalled connection is a failed try
        return lambda: capped(lambda: voice_main(audio, prompt, m), try_cap(secs), "the strong model")

    def told(fn: Callable[[], str]) -> Callable[[], str]:
        def run() -> str:
            t0 = time.time()
            try:
                out = fn()
            except Exception:
                heard(False, round(time.time() - t0, 1))
                raise
            heard(True, round(time.time() - t0, 1))
            return out
        return run
    first = ran(steps, name, model(0), told(hear(model(0))))  # its step in the order the steps are started

    def go() -> str:
        t0, last, i = time.time(), None, 0
        try:
            while i < PRO_TRIES:
                both = i == 0 and hedge is not None and PRO_TRIES > 1
                try:
                    if both:
                        assert hedge is not None
                        words, both = race(first, lambda: ran(steps, f"{name}_2", model(1), hear(model(1))), hedge)
                        return words
                    return (first if i == 0 else ran(steps, f"{name}_{i + 1}", model(i), hear(model(i))))()
                except Exception as ex:
                    last = ex
                    i += 2 if both else 1  # both asked and both failed: the try after them
                    if i < PRO_TRIES:
                        time.sleep(min(8, 2 ** (i - 1)))
            raise last or Refused("the strong model failed")
        finally:
            times[key] = round(time.time() - t0, 1)
    return go


def fell_back(steps: List[Step]) -> List[str]:
    """What a note's words fell back from (T788, logged so the log review sees it, not left silent): the strong
    model's first try failing (its next try or the speech model's words took its place), or tidying giving no words in
    time or none that kept all the words (the words as said stayed, fillers and all)."""
    out: List[str] = []
    for s in steps:
        if s.get("step") in ("pro", "pro_loud") and s.get("error"):
            out.append(f"the strong model ({s.get('model')}) failed its first try: {s['error']}"[:200])
        if s.get("step") == "tidy" and s.get("error"):
            why = "; ".join(str(t.get("error")) for t in s.get("tries", []) if t.get("error")) or s["error"]
            out.append(f"tidying ({s.get('model')}) kept the words as said: {why}"[:200])
    return out


def tidy(text: str, step: Optional[Step] = None) -> str:
    """text made smooth to read (TIDY_SYSTEM), or as it was: short words, no good answer within tidy_cap, or words lost.
    Asked TIDY_TRIES times at once; the first answer that keeps the words wins (Nota's T678). step (a dict) gets every
    answer back by then ("tries": its words or its error, whether it kept the words) and the words chosen."""
    if len(text) < 12:
        return text
    got = queue.Queue()

    def one():
        try:
            out, why = ask("voice", TIDY_SYSTEM, [{"text": text}], think=0, temperature=0.2, timeout=60, answer_in=("text", "the tidied text"), model=TIDY_MODEL), ""
        except Exception as ex:
            out, why = "", str(ex) or "failed"
        got.put((out, why))
    for _ in range(TIDY_TRIES):
        threading.Thread(target=one, daemon=True).start()
    tries: List[Dict[str, Any]] = []
    if step is not None:
        step["tries"] = tries
    cap = tidy_cap(text)
    end = time.time() + cap
    for _ in range(TIDY_TRIES):
        try:
            out, why = got.get(timeout=max(0.0, end - time.time()))
        except queue.Empty:
            tries.append({"error": f"no answer within {cap:.0f} s"})
            break
        ok = tidy_ok(text, out)
        tries.append({"error": why} if why else {"text": out, "kept": ok})
        if ok:
            if step is not None:
                step["text"] = out
            return out
    if step is not None:
        step["error"] = "no tidied words kept all the words"
    return text


def voice_by_pieces(path: Optional[str], prompt: str, vocab: List[str]) -> Tuple[str, List[Dict[str, Any]]]:
    """T277: the note heard piece by piece (voice_pieces), both models on each at once. A piece counts only when the
    speech model heard words in it (it never makes words up from noise); the main model's words win there.
    -> (the words, each piece's two answers: words or error); no pieces when the note is not cut."""
    pieces, _secs = tools.pieces(path)
    if len(pieces) < 2:
        return "", []

    def answer(v: Any, e: Optional[BaseException]) -> Dict[str, Any]:
        return {"error": str(e) or "failed"} if e else {"text": v or ""}

    def one(wav: bytes) -> Tuple[str, Dict[str, Any]]:
        aud = {"inline_data": {"mime_type": "audio/wav", "data": base64.b64encode(wav).decode()}}
        (m, me), (a, ae) = together(lambda: capped(lambda: voice_main(aud, prompt), 30, "the main model"), lambda: capped(lambda: voice_asr(aud, vocab), 30, "the speech model"))
        return ((m or a or "").strip() if (a or "").strip() else ""), {"main": answer(m, me), "asr": answer(a, ae)}
    got = together(*[(lambda w=w: one(w)) for w in pieces])
    parts = [r[0] for r, _e in got if r and r[0]]
    each = [r[1] if r else {"error": str(e) or "failed"} for r, e in got]
    words = "".join(p if re.search(r"[。，？！.,?!]$", p) else p + "，" for p in parts).rstrip("，") + ("。" if parts and not re.search(r"[。？！.?!]$", parts[-1]) else "")
    return words, each


def ran(steps: List[Step], name: str, model: str, fn: Callable[[], Any]) -> Callable[[], Any]:
    """fn as a step of hearing the note (T697 r(D121): every result is kept): its record goes into steps now, in the
    order the steps are started, and gets its words or its error and how long it took once fn is done."""
    step: Step = {"step": name, "model": model}
    steps.append(step)

    def run() -> Any:
        t0 = time.time()
        try:
            out = fn()
            step["text"] = out if isinstance(out, str) else str(out or "")
            return out
        except Exception as ex:
            step["error"] = str(ex) or "failed"
            raise
        finally:
            step["secs"] = round(time.time() - t0, 1)
    return run


def chose(steps: List[Step], name: str) -> None:
    """The step whose words the note got (the last of that name that answered; a try again is "<name>_2", ...)."""
    for step in reversed(steps):
        if re.fullmatch(re.escape(name) + r"(_\d+)?", step["step"]) and "error" not in step:
            step["chosen"] = True
            return


def transcribe(h: Hearing, data: bytes, mime: str, scope: Optional[int], path: Optional[str] = None,
               first: Optional[Callable[[str], None]] = None) -> Dict[str, Any]:
    """Voice note -> {"tr": its words ("" when nobody spoke), "tr_by": "main", "asr", "pro" or "pieces", "alt": the
    other model's words, "doubts": what may be misheard, "steps": every step that ran (T697 r(D121)): its model, its
    words or its error, how long it took, and "chosen" on the step whose words the note got (and on tidy when its words
    are the note's)}, biased toward the project's own vocabulary. path: the note on disk. Raises Err when no model
    answered. first(words): the speech model's words, as soon as they are in while the main model still works (T687:
    about 2 s instead of up to a minute); the answer's words then take their place."""
    words, tasks, titles = h.context(scope)
    fixes = h.fixes()
    terms = voice_terms(words, fixes)
    gated = tools.processed_silence(path, mime) >= 0.5  # told from the note itself, before anything is changed for the models
    clean = tools.derumbled(data, mime)  # T883: a rumble louder than the speech is taken out of what the models hear
    if clean:
        data, mime = clean, "audio/webm"
    audio = {"inline_data": {"mime_type": mime.split(";")[0], "data": base64.b64encode(data).decode()}}
    vocab = voice_vocab(terms, tasks, fixes)  # T724: the open tasks' codes and the product's words too
    prompt = voice_prompt(terms, tasks, fixes, h.prefs())
    t0, times = time.time(), {}
    steps: List[Step] = []
    hedge = h.hedge()
    dur = tools.duration(path)
    def told(words: str) -> str:  # the speech model's words go ahead while the main model still works (T687)
        if first and words.strip() and "main" not in times:
            early = words.strip()
            for c in fixes:
                if c.get("wrong"):
                    early = early.replace(c["wrong"], c["right"])
            first(early)
        return words

    # the strong model is the main one (T687); the speech model's words show meanwhile, and it is waited for (D121)
    (tr, err), (alt, alt_err) = together(
        strong(steps, "pro", audio, prompt, times, "main", dur, hedge, h.heard),
        ran(steps, "asr", ASR_MODEL, lambda: told(capped(lambda: voice_asr(audio, vocab), VOICE_CAP, "the speech model", times, "asr"))))
    out = {"tr": "", "tr_by": "asr", "times": times, "steps": steps, **({"gated": True} if gated else {}), **({"derumbled": True} if clean else {}),
           **({"hedge": hedge} if hedge is not None else {})}
    if alt_err is None and not alt:  # T494: heard nobody: said too quietly? once more, made loud enough to hear
        louder = tools.louder(data, mime)
        if louder:
            loud = {"inline_data": {"mime_type": "audio/webm", "data": base64.b64encode(louder).decode()}}
            (tr, err), (alt, alt_err) = together(
                strong(steps, "pro_loud", loud, prompt, times, "main_loud", dur, hedge),
                ran(steps, "asr_loud", ASR_MODEL, lambda: capped(lambda: voice_asr(loud, vocab), VOICE_CAP, "the speech model, louder", times, "asr_loud")))
            if alt:
                out["louder"], audio = True, loud
    if err:
        out["main_error"] = str(err)
    if alt_err:
        out["asr_error"] = str(alt_err)
    checked = False
    if err is None and alt_err is None and alt and (not tr or echoed(tr, titles)):
        # T938: only the speech model heard anyone. It may have made the words up, or the strong model missed them (it
        # did on 2 of 838 notes): the model that made none up settles it; it not answering, the words stay
        try:
            alt = ran(steps, "asr_check", ASR_CHECK_MODEL, lambda: capped(lambda: voice_asr(audio, vocab, ASR_CHECK_MODEL), VOICE_CAP, "the speech model, checking"))()
            checked = bool(alt)
        except Exception as ex:
            out["check_error"] = str(ex)
    if alt_err is None and not alt:  # the speech model heard nobody: what the other wrote was made up (T092)
        times["total"] = round(time.time() - t0, 1)
        return out
    if err is None and tr and not echoed(tr, titles) and alt_err is None and voice_short(tr, alt):
        # it stopped early: the speech model's words (each try of it is kept in steps)
        out["main_error"] = f"the strong model's transcript stopped early ({len(voice_tokens(tr))} of {len(voice_tokens(alt))} words)"
        tr = ""
    if err is None and tr and not echoed(tr, titles):
        out["tr_by"] = "pro"
    elif alt_err is None:  # the main one refused, failed, stopped early, heard nothing or wrote only task titles: the speech model's words
        tr, alt = alt, ""
    elif err is None:  # nothing heard but task titles, and no second opinion
        out["tr_by"], tr = "main", ""
    else:
        tr = None
    times["total"] = round(time.time() - t0, 1)
    if tr is None:
        raise Refused(f"{err}; the speech model: {alt_err}")
    if not tr:
        return out
    # T277: few words for a long note: heard again piece by piece, and those words win when clearly more
    if dur >= 6 and len(voice_tokens(tr)) < 2.0 * dur and len(tr) < 2.0 * dur:
        t1 = time.time()
        try:
            (pieced, each), why = voice_by_pieces(path, prompt, vocab), ""
        except Exception as ex:
            pieced, each, why = "", [], str(ex) or "failed"
        times["pieces"] = round(time.time() - t1, 1)
        if each or why:
            steps.append({"step": "pieces", "model": f"{VOICE_MODEL} + {ASR_MODEL}", "secs": times["pieces"],
                          **({"error": why} if why else {"text": pieced, "pieces": each})})
        if pieced and len(pieced) >= 1.3 * len(tr) and not echoed(pieced, titles):
            out["tr_by"], alt, tr = "pieces", tr, pieced
        times["total"] = round(time.time() - t0, 1)
    again = "_loud" if out.get("louder") else ""
    chose(steps, {"pro": "pro" + again, "asr": "asr_check" if checked else "asr" + again}.get(out["tr_by"], out["tr_by"]))
    for c in fixes:  # what the user fixed once stays fixed (T144)
        if c.get("wrong"):
            tr, alt = tr.replace(c["wrong"], c["right"]), alt.replace(c["wrong"], c["right"])
    if out["tr_by"] == "pro" and alt:  # T724: where the two heard differently, reviewers settle it
        t1 = time.time()
        tr, doubts = voice_vote.settle(steps, audio, tr, alt, voice_glossary(tasks, fixes, terms), VOTE_MODELS)
        if steps[-1]["step"] == "vote":
            times["vote"] = round(time.time() - t1, 1)
        times["total"] = round(time.time() - t0, 1)
    else:
        doubts = voice_doubts(tr, alt)
    if h.tidy():  # T256: smooth to read, the words as said kept as "heard"
        t0_ = time.time()
        step: Step = {"step": "tidy", "model": TIDY_MODEL}
        nice = tidy(tr, step)
        times["tidy"] = step["secs"] = round(time.time() - t0_, 1)
        if "tries" in step:  # it was asked (short words are not)
            steps.append(step)
        if nice != tr:
            out["heard"], tr = tr, nice
            step["chosen"] = True
    return dict(out, tr=tr, alt=alt, doubts=doubts)
