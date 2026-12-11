"""Voice notes being turned into words in the background. You can send before the words are in: the message goes at
once with its recording; the words come into the note's one record (state.voices, T682) as they are worked out, and
agents and the organizer get the input then.

What transcription found (its words, what may be misheard, its times, and every step that ran with its model, its
words or error and its time: T697 r(D121)) is also kept next to the audio (<file>.tr.json), so a restart or a page
asking again does not hear it again; the record is what everyone reads.
Callers hold the project lock unless a method says otherwise.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Protocol, Tuple

from ..domain import events as ev
from ..domain.input_states import reached
from ..domain.model import FileRef, Input, Voice
from ..domain.vocab import VOICE_HOLD
from ..domain.voice_states import DONE, FAILED, NONE, STATES, WAIT, answer_state
from .live_words import LIVE_MODEL
from .news import News

Transcript = Dict[str, Any]
# T806 #2: a transcription that failed for a while (the models busy, over a rate, out of reach, too slow) is tried again
# here, after these pauses (seconds); the note waits meanwhile, and is failed only when the last try fails. A restart
# goes on with it (it still waits). One that cannot work (no key, the key refused, nothing to transcribe with) is not.
RETRY_PAUSES = (20, 60, 180)
NO_TRANSCRIBER = "voice notes are not transcribed here"
FOR_A_WHILE = re.compile(r"HTTP (429|5\d\d)|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|overloaded|timed out|unreachable",
                         re.I)


def for_a_while(err: str) -> bool:
    """Whether a transcription failed for a while only, so trying again later may work."""
    return bool(FOR_A_WHILE.search(err))
AUDIO_EXTS = (".webm", ".ogg", ".m4a", ".mp4", ".mp3", ".wav", ".aac", ".flac")


@dataclass
class Job:
    t0: float
    done: bool = False
    tr: str = ""
    err: str = ""
    res: Transcript = field(default_factory=dict)
    early: str = ""  # the speech model's words, shown while the main model still works (T687)
    live: str = ""  # the words the page heard as they were spoken (T938): its first words then


class VoiceProject(Protocol):
    """What the jobs need from their project."""

    lock: Any
    news: News
    organizing: Any  # .busy: the inputs the organizer works on now

    @property
    def state(self) -> Any: ...

    def emit(self, event: ev.Event) -> None: ...

    def file_path(self, fid: str) -> str: ...


Transcriber = Callable[[bytes, str, Optional[int], Optional[str], Callable[[str], None]], Transcript]


def _now_iso() -> str:
    from datetime import datetime
    return datetime.now().astimezone().isoformat(timespec="seconds")


class VoiceJobs:
    def __init__(self, project: VoiceProject, transcriber: Optional[Transcriber] = None):
        self._p = project
        self._transcriber = transcriber
        self.jobs: Dict[str, Job] = {}
        self.forwards: Dict[str, List[Tuple["VoiceJobs", str]]] = {}  # notes whose input moved before their words came

    def set_transcriber(self, transcriber: Transcriber) -> None:
        self._transcriber = transcriber

    # -- the words kept next to the audio ------------------------------------------

    def kept(self, fid: str) -> Optional[Transcript]:
        try:
            with open(self._p.file_path(fid) + ".tr.json", encoding="utf-8") as f:
                got = json.load(f)
                return got if isinstance(got, dict) else None
        except (OSError, ValueError):
            return None

    def keep(self, fid: str, res: Transcript) -> None:
        side = self._p.file_path(fid) + ".tr.json"
        try:
            with open(side + ".tmp", "w", encoding="utf-8") as f:
                json.dump(dict(res, t=_now_iso()), f, ensure_ascii=False)
            os.replace(side + ".tmp", side)
        except OSError:
            pass

    def saved_job(self, fid: str) -> Optional[Job]:
        """A note worked out before, as a finished job."""
        res = self.kept(fid)
        return Job(t0=time.time(), done=True, tr=str(res.get("tr", "")), res=res) if res else None

    def job(self, fid: str) -> Optional[Job]:
        return self.jobs.get(fid) or (self.saved_job(fid) if fid else None)

    def notes_of(self, inp: Input) -> List[str]:
        """The input's voice notes."""
        return [f.f for f in inp.files if os.path.splitext(f.f)[1].lower() in AUDIO_EXTS]

    def heard(self, fid: str, words: str) -> bool:
        """Whether the words were in what was heard in the note (its words, as first heard and as given)."""
        v = self._p.state.voices.get(fid)
        mine = [v.said, v.tidied, v.was or ""] if v else []
        return words in " ".join(mine + [str(x) for k, x in (self.kept(fid) or {}).items() if k in ("tr", "heard")])

    # -- what inputs see -----------------------------------------------------------------

    def held(self, inp: Input) -> bool:
        """An input whose voice note is still being worked out: it waits for its words (at most VOICE_HOLD)."""
        now = time.time()
        for f in inp.files:
            j = self.jobs.get(f.f)
            if j and not j.done and now - j.t0 < VOICE_HOLD:
                return True
        return False

    # -- working them out ----------------------------------------------------------------

    def start(self, fid: str, data: bytes, mime: str, scope: Optional[int]) -> None:
        """Start working out a note's words; words kept from before are used as they are. Call without the lock."""
        saved = self.saved_job(fid)
        with self._p.lock:
            job = saved or Job(t0=time.time())
            self.jobs[fid] = job
            if saved:
                v = self._p.state.voices.get(fid)
                if v is None or v.state == WAIT:
                    self.record_job(fid, job, late=self._late(fid))
                return
            self.record(fid, WAIT)
        hold = self.hold_timer(job)
        threading.Thread(target=self._work, args=(fid, data, mime, scope, job, hold), daemon=True).start()

    def _work(self, fid: str, data: bytes, mime: str, scope: Optional[int], job: Job, hold: threading.Timer) -> None:
        res: Transcript = {}
        err = ""
        for pause in (0,) + RETRY_PAUSES:
            if pause:
                time.sleep(pause)
            try:
                if self._transcriber is None:
                    raise RuntimeError(NO_TRANSCRIBER)
                res = self._transcriber(data, mime, scope, self._p.file_path(fid), lambda words: self._first(fid, job, words)) or {}
                err = ""
                break
            except Exception as ex:  # tried again after a pause; the last failure is said on the page; Taska goes on
                err = str(ex) or "transcription failed"
                if not for_a_while(err):
                    break
        hold.cancel()
        if job.live:  # T938: every model that heard it is kept; no other could be asked, they are the note's words
            if err:
                res, err = {"tr": job.live, "heard": job.live, "tr_by": "live", "main_error": err}, ""
            res = dict(res, steps=[{"step": "live", "model": LIVE_MODEL, "text": job.live}, *(res.get("steps") or [])])
        if not err:
            self.keep(fid, res)
        with self._p.lock:
            job.done, job.tr, job.err, job.res = True, str(res.get("tr", "")), err, res
            self.record_job(fid, job, late=self._late(fid))
            forwards = list(self.forwards.get(fid, ()))
        for jobs, other in forwards:  # its input went to another project meanwhile: the copy there gets the words
            if not err:
                jobs.keep(other, res)
            with jobs._p.lock:
                jobs.record_job(other, job, late=jobs._late(other))

    def _first(self, fid: str, job: Job, words: str) -> None:
        """The speech model's words, while the main model still works (T687): the page and the input show them at
        once; the input still waits for the final words (held), so nobody organizes or reads it twice."""
        with self._p.lock:
            if job.done or job.live:
                return
            job.early = words
            self.record(fid, WAIT, early=words)

    def said_live(self, fid: str, words: str) -> None:
        """The words the page heard as the note was spoken (T938): its first words from now on (the speech model's,
        which may have come first, are no better)."""
        with self._p.lock:
            job = self.jobs.get(fid)
            if not job or job.done or job.live or not words:
                return
            job.live = job.early = words
            self.record(fid, WAIT, early=words)

    # -- the note's one record (T682) ---------------------------------------------------

    def record(self, fid: str, state: str, said: str = "", tidied: str = "", early: str = "", err: str = "",
               late: bool = False) -> None:
        """A step of working out a note's words, into its record (one change): one of its states (voice_states)."""
        if state not in STATES:
            raise ValueError(f"no such voice state: {state}")
        inp = self._input_with(fid)
        self._p.emit(ev.VoiceHeard(f=fid, state=state, said=said, tidied=tidied, early=early, err=err[:300],
                                   late=late, src=inp.id if inp else None, by="taska"))

    def record_job(self, fid: str, job: Job, late: bool = False) -> None:
        """A finished job's words into the note's record: its words, nobody heard, or why it failed."""
        if job.err:
            self.record(fid, FAILED, err=job.err, late=late)
        elif job.tr:
            self.record(fid, DONE, said=str(job.res.get("heard") or job.tr), tidied=job.tr, late=late)
        else:
            self.record(fid, NONE, late=late)

    def hold_timer(self, job: Job) -> threading.Timer:
        """When an input's hold for its words runs out, whoever waits for work hears it."""
        def over() -> None:
            with self._p.lock:
                if not job.done:
                    self._p.news.bump()

        t = threading.Timer(max(0.0, job.t0 + VOICE_HOLD - time.time()) + 0.05, over)
        t.daemon = True
        t.start()
        return t

    def _input_with(self, fid: str) -> Optional[Input]:
        return next((i for i in self._p.state.inputs.values() if not i.moved and any(f.f == fid for f in i.files)), None)

    def _late(self, fid: str) -> bool:
        """An agent or the organizer had an input with this note before its words (input_states.reached): it gets the
        input again."""
        busy = self._p.organizing.busy
        return any(reached(i, busy) for i in self._p.state.inputs.values()
                   if not i.moved and any(f.f == fid for f in i.files))

    def to_resume(self) -> List[Tuple[str, str, Optional[int]]]:
        """Notes whose words were still being worked out when a restart cut it off."""
        st = self._p.state
        out: List[Tuple[str, str, Optional[int]]] = []
        for kind, owner, files in _files_everywhere(st):
            for f in files:
                v = st.voices.get(f.f)
                if v and v.state == WAIT and f.f not in self.jobs and all(x[0] != f.f for x in out):
                    out.append((f.f, f.mime or "", owner.scope if kind == "input" else None))
        return out

    def resume(self) -> None:
        """Work those out again (call without the lock)."""
        with self._p.lock:
            todo = self.to_resume()
        for fid, mime, scope in todo:
            data = b""
            if not self.kept(fid):
                try:
                    with open(self._p.file_path(fid), "rb") as fh:
                        data = fh.read()
                except OSError:
                    continue  # its audio is gone
            self.start(fid, data, mime, scope)

    def busy(self) -> int:
        return sum(1 for j in list(self.jobs.values()) if not j.done)


def _files_everywhere(st: Any) -> List[Tuple[str, Any, List[FileRef]]]:
    out: List[Tuple[str, Any, List[FileRef]]] = [("input", i, i.files) for i in st.inputs.values()]
    out += [("comment", c, c.files) for d in st.docs.values() for c in d.comments + list(d.gone.values())]
    return out


def answer(fid: str, job: Optional[Job], voice: Optional[Voice] = None) -> Dict[str, Any]:
    """What a page gets for a voice note: its words once they are in, whose they are, what may be misheard, and every
    step that worked them out (T697 r(D121)), with `state`, the state of its words (voice_states: the page's truth;
    wait with `more`: its fast words, the strong model's to follow). Words you changed are the note's words (its
    record), with nothing left to check."""
    res = job.res if job else {}
    if job and not job.done and job.early:  # the first words, better ones to follow (T687)
        return {"f": fid, "state": WAIT, "done": True, "tr": job.early, "tr_error": "", "tr_by": "asr", "more": True}
    steps = {"steps": res["steps"]} if res.get("steps") else {}
    if voice and voice.fixed:
        return {"f": fid, "state": DONE, "done": True, "tr": voice.tidied, "tr_error": "", "doubts": [],
                "heard": voice.said, **steps}
    done, tr, err = not job or job.done, job.tr if job else "", (job.err if job else "no such voice note") or ""
    return {"f": fid, "state": answer_state(done, tr, err), "done": done, "tr": tr, "tr_error": err,
            **{k: res[k] for k in ("tr_by", "doubts", "gated", "main_error", "asr_error", "times", "heard", "steps")
               if k in res}}
