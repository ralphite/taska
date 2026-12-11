"""A voice note's words as you speak (T938, Yadong r1570): the page hears the recording itself with Gemini's live
transcribing model, and the words show in the box meanwhile; after Stop the note is heard as ever (services.transcribe)
and the strong model's words replace them. Taska only opens the way: a session of the live model with the project's own
words as hints, for which the page gets a token good once and for ten minutes, never the key.

Measured on 41 real notes (D168): first words 0.8 s after the sound begins, all of them 0.4 s after Stop; it hears
nothing after about 3 min 40 s, and VERBATIM only (the SMART mode rewrites)."""

from __future__ import annotations

import os
from typing import TYPE_CHECKING, Any, Dict, List, Optional

from ..domain.vocab import Refused
from ..domain.voice_words import voice_context, voice_terms, voice_vocab
from ..infra.gemini import api_key, client

if TYPE_CHECKING:
    from .project import Project

LIVE_MODEL = os.environ.get("TASKA_LIVE_MODEL", "gemini-transcribe-live-1")  # "" turns it off
LIVE_URL = ("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService"
            ".BidiGenerateContentConstrained?access_token=")


def setup_of(vocab: List[str]) -> Dict[str, Any]:
    """The live session: words for sound, its beginning and end told by the page."""
    return {"model": f"models/{LIVE_MODEL}", "generationConfig": {"responseModalities": ["TEXT"]},
            "realtimeInputConfig": {"automaticActivityDetection": {"disabled": True}},
            "inputAudioTranscription": {"languageCodes": ["cmn-Hans-CN", "en-US"], "customVocabulary": vocab, "mode": "VERBATIM"}}


def session(p: "Project", fixes: List[Dict[str, Any]], scope: Optional[int]) -> Dict[str, Any]:
    """What a page needs to hear a recording as it is spoken -> {"url", "setup", "fixes"}: where, the session's setup,
    and the spellings to put right in its words. An empty url: not now (no key, Gemini busy): the words come after Stop."""
    out: Dict[str, Any] = {"url": "", "setup": {}, "fixes": []}
    if not LIVE_MODEL or not api_key():
        return out
    with p.lock:
        words, tasks, _ = voice_context(p.state, scope)
    setup = setup_of(voice_vocab(voice_terms(words, fixes), tasks, fixes))
    try:
        out["url"] = LIVE_URL + client.live_token("voice", setup)
    except Refused:  # the log has why
        return out
    out["setup"] = setup
    out["fixes"] = [[str(c["wrong"]), str(c["right"])] for c in fixes if c.get("wrong")]
    return out
