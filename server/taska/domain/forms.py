"""Forms (T910, Yadong r1528 r1535, D166): what an agent asks the user to pick or fill in, written anywhere in Markdown
(an ask, a document) as a fenced block of JSON:

    ```form
    {"form": [
      {"id": "scope", "type": "one", "ask": "Redo it as D163 says?", "options": ["Redo", "Leave it"]},
      {"id": "tests", "type": "many", "ask": "Which tests?", "options": ["Unit", "Browser"]},
      {"id": "note", "type": "text", "ask": "Anything else?"}
    ]}
    ```

(```json with the same object is a form too). This module is the one reader of them: it is used when text is written,
and refuses a form that is not right with what is wrong and where, so the writer writes it again; what is stored is
what it read (`FormBlock`), and every reader after that reads the structure, never the text. An answer is structured
the same way, a value per question: one -> the option's number, many -> the options' numbers, text -> the words.
Pure."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Sequence, Tuple

from .vocab import MAX_TEXT, Refused

TYPES = ("one", "many", "text")
KEYS = ("id", "type", "ask", "options")
MAX_QUESTIONS = 40
MAX_OPTIONS = 60
MAX_WORDS = 500  # an ask or an option

_FENCE = re.compile(r"^\s*```")
_LANG = re.compile(r"^\s*```[ \t]*([^\s`]*)")
_JSON_FORM = re.compile(r'^\s*\{\s*"form"\s*:')
_ID = re.compile(r"[A-Za-z0-9_-]{1,40}")

Value = Any  # int (one), List[int] (many), str (text)
Values = Dict[str, Value]


@dataclass(frozen=True)
class Question:
    id: str
    type: str  # one of TYPES
    ask: str
    options: Tuple[str, ...] = ()

    def to_row(self) -> Dict[str, Any]:
        row: Dict[str, Any] = {"id": self.id, "type": self.type, "ask": self.ask}
        if self.options:
            row["options"] = list(self.options)
        return row

    @classmethod
    def from_row(cls, r: Mapping[str, Any]) -> "Question":
        return cls(id=str(r["id"]), type=str(r["type"]), ask=str(r["ask"]), options=tuple(str(o) for o in r.get("options") or ()))


@dataclass(frozen=True)
class FormBlock:
    """One form block of a text: which of its fenced blocks it is (from 0, counting every ``` block, as the page
    counts them to draw it in its place), and its questions."""

    at: int
    questions: Tuple[Question, ...]

    def to_row(self) -> Dict[str, Any]:
        return {"at": self.at, "questions": [q.to_row() for q in self.questions]}

    @classmethod
    def from_row(cls, r: Mapping[str, Any]) -> "FormBlock":
        return cls(at=int(r["at"]), questions=tuple(Question.from_row(q) for q in r["questions"]))


def rows(forms: Sequence[FormBlock]) -> List[Dict[str, Any]]:
    return [f.to_row() for f in forms]


def from_rows(raw: Any) -> List[FormBlock]:
    return [FormBlock.from_row(r) for r in raw or []]


def questions(forms: Sequence[FormBlock]) -> List[Question]:
    """Every question of a text's forms, in order."""
    return [q for f in forms for q in f.questions]


def fences(text: str) -> List[Tuple[str, str]]:
    """Every fenced block of a text, in order: the word after its opening fence (lower case), and its lines between
    the fences. A fence is a line starting (after spaces) with ```; one left open runs to the end (web/src/model/
    markdown.ts reads them the same way)."""
    out: List[Tuple[str, str]] = []
    lines = text.replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        if _FENCE.match(lines[i]):
            m = _LANG.match(lines[i])
            j = i + 1
            while j < len(lines) and not _FENCE.match(lines[j]):
                j += 1
            out.append(((m.group(1) if m else "").lower(), "\n".join(lines[i + 1:j])))
            i = j + 1
        else:
            i += 1
    return out


def read_forms(text: str) -> List[FormBlock]:
    """The forms of a text, checked; Refused, saying which form and question is wrong and how, when one is not right.
    A ```form block is always a form; a ```json block is one when it is an object with "form"."""
    out: List[FormBlock] = []
    seen: Dict[str, str] = {}  # id -> where it was first
    for at, (lang, body) in enumerate(fences(text)):
        if lang not in ("form", "json"):
            continue
        no = len(out) + 1
        try:
            data = json.loads(body)
        except ValueError as ex:
            if lang == "json" and not _JSON_FORM.match(body):
                continue  # JSON of another kind, shown as code
            where = f" (line {ex.lineno}, column {ex.colno}: {ex.msg})" if isinstance(ex, json.JSONDecodeError) else ""
            raise Refused(f"form {no}: not valid JSON{where}")
        if lang == "json" and not (isinstance(data, dict) and "form" in data):
            continue
        out.append(FormBlock(at=at, questions=_form(data, no, seen)))
    return out


def _form(data: Any, no: int, seen: Dict[str, str]) -> Tuple[Question, ...]:
    if not isinstance(data, dict) or "form" not in data:
        raise Refused(f'form {no}: expected {{"form": [questions]}}')
    extra = [k for k in data if k != "form"]
    if extra:
        raise Refused(f"form {no}: unknown key '{extra[0]}' (a form block is {{\"form\": [questions]}})")
    qs = data["form"]
    if not isinstance(qs, list) or not qs:
        raise Refused(f"form {no}: no questions (\"form\" is a list of questions)")
    if len(qs) > MAX_QUESTIONS:
        raise Refused(f"form {no}: at most {MAX_QUESTIONS} questions")
    return tuple(_question(q, f"form {no} question {k}", seen) for k, q in enumerate(qs, 1))


def _question(q: Any, where: str, seen: Dict[str, str]) -> Question:
    if not isinstance(q, dict):
        raise Refused(f'{where}: expected an object {{"id", "type", "ask", "options"}}')
    extra = [k for k in q if k not in KEYS]
    if extra:
        raise Refused(f"{where}: unknown key '{extra[0]}' (keys: {', '.join(KEYS)})")
    qid = q.get("id")
    if not isinstance(qid, str) or not _ID.fullmatch(qid):
        raise Refused(f'{where}: id must be letters, digits, - or _ (up to 40), like "scope"')
    if qid in seen:
        raise Refused(f"{where}: id '{qid}' repeats {seen[qid]} (ids are unique in a message or document)")
    seen[qid] = where
    kind = q.get("type")
    if kind not in TYPES:
        raise Refused(f"{where}: type must be one, many or text, not {json.dumps(kind, ensure_ascii=False)}")
    ask = q.get("ask")
    if not isinstance(ask, str) or not ask.strip():
        raise Refused(f"{where}: ask is empty")
    if len(ask) > MAX_WORDS:
        raise Refused(f"{where}: ask is longer than {MAX_WORDS} characters")
    if kind == "text":
        if "options" in q:
            raise Refused(f"{where}: a text question has no options")
        return Question(id=qid, type=kind, ask=ask.strip())
    opts = q.get("options")
    if not isinstance(opts, list):
        raise Refused(f"{where}: a {kind} question needs options: a list of at least 2")
    if len(opts) < 2:
        raise Refused(f"{where}: a {kind} question needs at least 2 options")
    if len(opts) > MAX_OPTIONS:
        raise Refused(f"{where}: at most {MAX_OPTIONS} options")
    words: List[str] = []
    for k, o in enumerate(opts, 1):
        if not isinstance(o, str) or not o.strip():
            raise Refused(f"{where}: option {k} is empty")
        if len(o) > MAX_WORDS:
            raise Refused(f"{where}: option {k} is longer than {MAX_WORDS} characters")
        if o.strip() in words:
            raise Refused(f"{where}: options repeat '{o.strip()}'")
        words.append(o.strip())
    return Question(id=qid, type=kind, ask=ask.strip(), options=tuple(words))


def no_forms(text: str, where: str) -> None:
    """Refused when the text has a form (checked first, so a wrong one says what is wrong): forms go in an ask or a
    document, where they are answered."""
    if read_forms(text):
        raise Refused(f"a form cannot go in {where}: post it with `ask`, or put it in a document")


# ----------------------------------------------------------------------------- answers


def check_values(qs: Sequence[Question], values: Any, where: str = "answer") -> Values:
    """An answer as sent ({question id: value}), checked against its questions -> the values in their questions'
    order; a many question with nothing picked and a text left empty are left out (not answered)."""
    if not isinstance(values, dict):
        raise Refused(f"{where}: expected {{question id: value}}")
    by = {q.id: q for q in qs}
    for qid in values:
        if qid not in by:
            raise Refused(f"{where}: no question '{qid}'")
    out: Values = {}
    for q in qs:
        if q.id not in values:
            continue
        v = values[q.id]
        if q.type == "one":
            if not _index(v, q):
                raise Refused(f"{where} to '{q.id}': one option by its number, 0 to {len(q.options) - 1}")
            out[q.id] = v
        elif q.type == "many":
            if not isinstance(v, list) or not all(_index(x, q) for x in v) or len(set(v)) != len(v):
                raise Refused(f"{where} to '{q.id}': the options' numbers, each once, 0 to {len(q.options) - 1}")
            if v:
                out[q.id] = sorted(v)
        else:
            if not isinstance(v, str):
                raise Refused(f"{where} to '{q.id}': words")
            words = v.strip()[:MAX_TEXT]
            if words:
                out[q.id] = words
    return out


def _index(v: Any, q: Question) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v < len(q.options)


def value_words(q: Question, v: Value) -> str:
    """What a value says, in words: the option, the options, the words written."""
    if q.type == "one":
        return q.options[v]
    if q.type == "many":
        return " · ".join(q.options[k] for k in v)
    return str(v)


def answer_lines(qs: Sequence[Question], values: Mapping[str, Value]) -> List[str]:
    """An answer as people read it (what the reply says; agents read it too): a line each question answered,
    "<ask> → <what was picked or written>"."""
    return [f"{q.ask} → {value_words(q, values[q.id])}" for q in qs if q.id in values]


def kept_values(qs: Sequence[Question], was: Sequence[Question], values: Mapping[str, Value]) -> Values:
    """Values given to `was` that still answer `qs` (a document written again): those of the questions kept as they
    were (the same id, type and options)."""
    same = {q.id for q in qs if q in set(was)}
    return {k: v for k, v in values.items() if k in same}
