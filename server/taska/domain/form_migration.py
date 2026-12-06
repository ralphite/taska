"""Once (format 5, T910, Yadong r1528 r1535, D166): what was asked and answered as text becomes forms and answers.

Before, an agent's choices were lines of an ask or a document ("- ( ) option": pick one, "- [ ] option": pick any),
read again by every reader; an answer was text ("✓ option", "- <question> → ✓ option"), a document's ticks were
written into it, and which questions were still open was worked out from the order of the talk. Now (domain.forms,
domain.asks) a form is a ```form block read once when it is written, an answer names what it answers with a value per
question, and an ask is a record. This rewrites each change of the log in its place:

- an ask's runs of choices become form blocks (the line just above a run, a paragraph's, is its question), with
  the form read from them; a run that is not a form (one option, the same option twice) stays as a plain list;
- a document's the same (a run left as words keeps its ticks as ☑ and ☐); the user's ticks in it (a write that only ticked) are folded, and the values they gave go
  to the reply that said "Answered in D<n>:"; comments on a paragraph that changed follow it to its new words;
- your replies name what they answer, with the values their ticks gave (an answer to questions in a row, `of`, too),
  and say it in today's words: "<question> → <option>" a line each, then your own words;
- an ask the old rule no longer had open (`old_open`: a newer row of asks, a withdraw, a comment of yours) is closed
  by the first word after it that is neither yours nor an ask (`of`), so the questions open after are those open
  before; one with no such word after it (a comment of yours closed it) stays open, and is listed.

Whatever cannot be read as a form or an answer stays as it was written and is listed in the report. Pure."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Set, Tuple

from .asks import user_word
from .forms import Question, answer_lines, questions, read_forms, rows as form_rows
from .markdown import blocks as md_blocks
from .projection import replay
from .vocab import PEOPLE, USER_KINDS, Refused

Row = Dict[str, Any]

# the old choice line and the old key of a paragraph (a tick counted as no tick), read here only
_CHOICE = re.compile(r"^(\s*)[-*+]\s+(\(|\[)([ xX]?)(\)|\])\s+(.*)$")
_LIST = re.compile(r"^\s*([-*+]|\d+[.)])\s")
_FENCE = re.compile(r"^\s*```")
_TICKED = re.compile(r"^(\s*[-*+]\s+)(\[[xX]\]|\([xX]\))", re.M)
_TICK_LINE = re.compile(r"^\s*✓\s*(.+)$")
_NAMED_LINE = re.compile(r"^\s*- (.*) → (.*)$")
_ANSWERED_IN = re.compile(r"^Answered in D(\d+):")
MAX_ASK = 500


def old_key(text: str) -> str:
    """A paragraph's key as it was: a tick counted as none (T393)."""
    return new_key(_TICKED.sub(lambda m: m.group(1) + ("[ ]" if m.group(2)[0] == "[" else "( )"), text))


def new_key(text: str) -> str:
    """domain.markdown.block_key."""
    return hashlib.sha1(" ".join(text.split()).encode("utf-8")).hexdigest()[:10]


@dataclass
class Group:
    """A run of choices read from the old text: its question's words, one or many, its options and which were ticked."""

    ask: str
    many: bool
    options: List[str]
    ticked: List[int]


@dataclass
class Converted:
    text: str
    groups: List[Group] = field(default_factory=list)  # those made forms, in order (their ids q1, q2, ...)
    left: List[str] = field(default_factory=list)  # why a run stayed text


def _plain(line: str) -> str:
    s = re.sub(r"^\s*(#{1,6}\s+|>\s?)", "", line)
    return " ".join(re.sub(r"\*\*|__|`|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)", "", s).split())


def convert(text: str) -> Converted:
    """Old choices in a text -> the text with form blocks in their places."""
    lines = text.replace("\r\n", "\n").split("\n")
    out: List[str] = []
    made: List[Group] = []
    left: List[str] = []
    i = 0
    while i < len(lines):
        if _FENCE.match(lines[i]):
            j = i + 1
            while j < len(lines) and not _FENCE.match(lines[j]):
                j += 1
            early = _early_form(lines[i], lines[i + 1:j])
            if early:  # a form block of the first shape, {"question", "options", "multi"}: today's, in its place
                made.append(early)
                out += _block(lines[i][:len(lines[i]) - len(lines[i].lstrip())], len(made), early)
            else:
                out.extend(lines[i:j + 1])
            i = j + 1
            continue
        m = _CHOICE.match(lines[i])
        if not m:
            out.append(lines[i])
            i += 1
            continue
        indent, kind = m.group(1), m.group(2)
        opts: List[Tuple[str, bool]] = []
        while i < len(lines):
            m = _CHOICE.match(lines[i])
            if not m or m.group(2) != kind:
                break
            words, on = m.group(5).strip(), m.group(3) in ("x", "X")
            i += 1
            while i < len(lines) and lines[i].strip() and lines[i][:1] in (" ", "\t") and not _LIST.match(lines[i]) \
                    and not _FENCE.match(lines[i]) and not _CHOICE.match(lines[i]):
                words += " " + lines[i].strip()
                i += 1
            opts.append((words, on))
        words = [w for w, _ in opts]
        why = ("one option only" if len(words) < 2 else "an empty option" if any(not w for w in words)
               else f"options repeat '{next(w for w in words if words.count(w) > 1)}'" if len(set(words)) < len(words)
               else "an option longer than 500 characters" if any(len(w) > MAX_ASK for w in words) else "")
        if why:  # stays as words: a plain list
            left.append(f"{why}: {' | '.join(words)[:120]}")
            out.extend(f"{indent}- {'☑' if on else '☐'} {w}" for w, on in opts)  # ticked or not, as words
            continue
        at = next((j for j in range(len(out) - 1, -1, -1) if out[j].strip()), None)
        ask = ""
        if at is not None and not _LIST.match(out[at]) and not _FENCE.match(out[at]) and out[at].lstrip()[:1] != "|":
            ask = _plain(out[at])
            if ask and len(ask) <= MAX_ASK and (at == 0 or not out[at - 1].strip() or at == len(out) - 1):
                del out[at]
            else:
                ask = ""
        many = kind == "["
        made.append(Group(ask=ask or ("Pick any" if many else "Pick one"), many=many, options=words,
                          ticked=[k for k, (_, on) in enumerate(opts) if on]))
        while out and not out[-1].strip():
            out.pop()
        if out:
            out.append("")
        out += _block(indent, len(made), made[-1])
        if i < len(lines) and lines[i].strip():
            out.append("")
    return Converted(text="\n".join(out), groups=made, left=left)


def old_choices(text: str) -> "str | None":
    """T926: a text being written with choices the old way -> the same text with them as forms, None when it has
    none. They are refused when written (an agent with an old guide kept writing them, and they showed as plain
    lines): the writer is given this to send again."""
    c = convert(text)
    return c.text if c.groups else None


def _block(indent: str, no: int, g: Group) -> List[str]:
    row = {"id": f"q{no}", "type": "many" if g.many else "one", "ask": g.ask, "options": g.options}
    return [f"{indent}```form", f"{indent}{{\"form\": [", f"{indent}  {json.dumps(row, ensure_ascii=False)}",
            f"{indent}]}}", f"{indent}```"]


def _early_form(fence: str, body: List[str]) -> "Group | None":
    """A ```form block of the first shape ({"question": ..., "options": [...], "multi": bool}) as a run of choices."""
    if not re.match(r"^\s*```[ \t]*form\s*$", fence):
        return None
    try:
        data = json.loads("\n".join(body))
    except ValueError:
        return None
    if not isinstance(data, dict) or "question" not in data or not isinstance(data.get("options"), list):
        return None
    opts = [str(o).strip() for o in data["options"]]
    if len(opts) < 2 or len(set(opts)) < len(opts) or not all(opts):
        return None
    return Group(ask=str(data["question"]).strip() or "Pick one", many=bool(data.get("multi")), options=opts, ticked=[])


def qs_of(c: Converted) -> List[Question]:
    return [Question(id=f"q{k}", type="many" if g.many else "one", ask=g.ask, options=tuple(g.options))
            for k, g in enumerate(c.groups, 1)]


def picks(qs: List[Question], answer: str) -> Tuple[Dict[str, Any], List[str]]:
    """The values an old answer's ticks give (as the page read them back: named lines by their question's words, else
    their turn; plain ✓ lines each to the first question that has that option and room), and its other lines."""
    picked: Dict[str, List[int]] = {}
    rest: List[str] = []

    def put(q: Question, word: str) -> bool:
        if word not in q.options:
            return False
        k = q.options.index(word)
        have = picked.setdefault(q.id, [])
        if q.type == "one":
            have[:] = [k]
        elif k not in have:
            have.append(k)
        return True

    turn = 0
    bad = False
    for line in answer.split("\n"):
        named = _NAMED_LINE.match(line)
        tick = _TICK_LINE.match(line)
        if named and "✓" in named.group(2):
            q = next((x for x in qs if x.ask == _plain(named.group(1))), qs[turn] if turn < len(qs) else None)
            turn += 1
            for w in [w.strip() for w in named.group(2).split("✓") if w.strip()]:
                bad |= not (q and put(q, w))
        elif tick:
            w = tick.group(1).strip()
            q = next((x for x in qs if w in x.options and (x.type == "many" or not picked.get(x.id))), None)
            bad |= not (q and put(q, w))
        else:
            rest.append(line)
    values = {q.id: (sorted(picked[q.id]) if q.type == "many" else picked[q.id][0]) for q in qs if picked.get(q.id)}
    return (values if not bad else {}), rest


@dataclass
class Report:
    asks: int = 0  # asks whose choices became forms
    docs: int = 0  # document writes whose choices became forms
    answers: int = 0  # replies that now name what they answer with values
    folded: int = 0  # the user's ticks in documents, folded into their replies
    keys: int = 0  # comments that followed their paragraph to its new words
    closed: int = 0  # asks the talk's order had closed, now closed by the message that did
    lines: List[str] = field(default_factory=list)  # what stayed as it was written, and why
    open_asks: List[int] = field(default_factory=list)  # the asks open at the end: those open before, and `reopened`
    reopened: List[int] = field(default_factory=list)  # closed before only by a comment of yours: open now

    def summary(self) -> str:
        return (f"{self.asks} asks and {self.docs} document writes made forms, {self.answers} replies made answers, "
                f"{self.folded} document ticks folded into replies, {self.keys} comments moved with their paragraph, "
                f"{self.closed} asks closed by the message that closed them; {len(self.lines)} things left as written")


def _user_word(r: Row) -> bool:
    if r.get("k") == "in":
        return r.get("scope") is not None and r.get("kind") != "cancelled"
    return r.get("k") == "say" and r.get("by") == "org" and r.get("kind") in USER_KINDS and bool(r.get("src"))


def rewrite(rows: List[Row]) -> Tuple[List[Row], Report]:
    """The log with forms and answers in today's shape -> (its rows, the report)."""
    rep = Report()
    new = [dict(r) for r in rows]
    asks: Dict[int, Tuple[int, List[Question], str]] = {}  # an ask's id (its seq) -> its task, questions, first line
    row_open: Dict[int, List[int]] = {}  # a task -> its latest asks in a row not answered (what a reply answered, before)
    broken: Set[int] = set()  # the tasks where another word came after that row: the next ask starts another
    doc_task: Dict[int, int] = {}
    doc_qs: Dict[int, List[Question]] = {}
    doc_keys: Dict[int, Dict[str, str]] = {}
    doc_text: Dict[int, str] = {}  # a document's words as converted, last
    doc_left: Dict[int, Tuple[int, List[str]]] = {}  # a document's runs left as words, as last written
    ticks: List[Tuple[int, int, Dict[str, Any]]] = []  # (seq, d, values) of the user's ticks in a document
    answered_in: List[int] = []  # the replies that said "Answered in D<n>:" (their places in `new`)
    for seq, r in enumerate(new, 1):
        k = r.get("k")
        if k == "say":
            n = int(r.get("n") or 0)
            if r.get("kind") == "ask" and r.get("by") not in PEOPLE:
                c = convert(str(r.get("text") or ""))
                try:
                    form = read_forms(c.text)
                except Refused as ex:
                    rep.lines.append(f"T{n} #{seq}: left as written: {ex}")
                    form, c = [], Converted(text=str(r.get("text") or ""))
                if c.groups:
                    r["text"] = c.text
                    rep.asks += 1
                if form:
                    r["form"] = form_rows(form)
                rep.lines += [f"T{n} #{seq}: a run of choices left as words: {why}" for why in c.left]
                if any(g.ticked for g in c.groups):
                    rep.lines.append(f"T{n} #{seq}: the agent's own ticks in its ask were dropped")
                first = " ".join(str(r.get("text") or "").split("\n", 1)[0].split())[:120]
                asks[seq] = (n, questions(form), first)
                if n in broken:  # an ask after another word starts a row of its own
                    row_open[n] = []
                    broken.discard(n)
                row_open.setdefault(n, []).append(seq)
            elif r.get("kind") == "withdraw" or _user_word(r):
                row_open.pop(n, None)  # taken back, or the organizer filed the user's words: the row is done
                broken.discard(n)
            else:
                c = convert(str(r.get("text") or ""))
                if c.groups or c.left:  # choices outside an ask: a plain list now (only an ask has a form)
                    r["text"] = _as_list(str(r.get("text") or ""))
                    rep.lines.append(f"T{n} #{seq}: choices in a {r.get('kind')} message left as a plain list")
                if row_open.get(n):
                    broken.add(n)
        elif k == "in" and r.get("scope") is not None and r.get("kind") != "cancelled":
            n = int(r["scope"])
            text = str(r.get("text") or "")
            if _ANSWERED_IN.match(text) and r.get("kind") == "answer":
                answered_in.append(seq - 1)
            of = [int(x) for x in r.pop("of", None) or []]
            open_now = row_open.get(n, [])
            out: List[Dict[str, Any]] = []
            said: List[str] = []
            rest: List[str] = text.split("\n")
            if of:  # an answer to some of the questions in a row: a "- " line each, in turn
                named = [ln for ln in rest if ln.startswith("- ")]
                rest = [ln for ln in rest if not ln.startswith("- ")]
                for x, line in zip(of, named + [""] * len(of)):
                    if x not in asks:
                        continue
                    _, qs, first = asks[x]
                    got = line[line.rfind(" → ") + 3:].strip() if " → " in line else ""
                    if qs and got.startswith("✓"):
                        values, _ = picks(qs, "\n".join("✓ " + w.strip() for w in got.split("✓") if w.strip()))
                        out.append({"msg": x, **({"values": values} if values else {})})
                        said += answer_lines(qs, values) if values else [line[2:]]
                        if not values:
                            rep.lines.append(f"T{n} {r.get('id')}: its answer to #{x} is not one of its options: kept as words")
                    else:
                        out.append({"msg": x, **({"words": got} if got and not qs else {})})
                        said.append(f"{first} → {got}" if len(of) > 1 else got)
                row_open[n] = [x for x in open_now if x not in of]
                if not row_open[n]:
                    broken.discard(n)
            elif open_now:
                latest = open_now[-1]
                _, qs, _ = asks[latest]
                values, others = picks(qs, text) if qs else ({}, rest)
                if values:
                    out = [{"msg": x, **({"values": values} if x == latest else {})} for x in open_now]
                    said, rest = answer_lines(qs, values), others
                elif qs and any(_TICK_LINE.match(ln) or "→ ✓" in ln for ln in rest):
                    rep.lines.append(f"T{n} {r.get('id')}: its ticks are not options of #{latest}: kept as words")
                row_open.pop(n, None)
            if out:
                note = "\n".join(rest).strip()
                note = re.sub(r"^Changed my answers?(?: \(it was: .*\))?$", "", note, flags=re.M).strip() or note
                r["answers"] = out
                rep.answers += 1
                if not r.get("files") or not any(isinstance(f, dict) and f.get("at") is not None for f in r["files"]):
                    r["text"] = "\n\n".join(x for x in ("\n".join(said), note) if x)
                if note:
                    r["note"] = note
        elif k == "amend" and r.get("src"):
            pass  # an edit of what you said answers what it answered before: nothing changes here
        elif k == "doc" and r.get("kind") != "rules" and r.get("fmt") != "html":
            d = int(r["d"])
            doc_task[d] = int(r.get("n") or doc_task.get(d, 0))
            old_md = str(r.get("md") or "")
            c = convert(old_md)
            try:
                form = read_forms(c.text)
            except Refused as ex:
                rep.lines.append(f"D{d} write #{seq}: left as written: {ex}")
                continue
            qs = questions(form)
            values = {q.id: (g.ticked if g.many else g.ticked[0]) for q, g in zip(qs_of(c), c.groups) if g.ticked}
            only_ticks = r.get("by") in PEOPLE and bool(c.groups) and c.text == doc_text.get(d)
            doc_text[d] = c.text
            if c.groups or c.left:
                keys = doc_keys.setdefault(d, {})
                for a, b in _moved(old_md, c.text):
                    keys[a] = b
            if only_ticks:
                ticks.append((seq, d, values))
                new[seq - 1] = {"k": "folded", "was": "doc", "by": r.get("by"), "t": r.get("t"),
                                **({"ses": r["ses"]} if r.get("ses") else {})}
                rep.folded += 1
                continue
            if c.groups:
                r["md"] = c.text
                rep.docs += 1
                if values and r.get("by") not in PEOPLE:
                    rep.lines.append(f"D{d} write #{seq}: the agent's own ticks were dropped")
                elif values:
                    rep.lines.append(f"D{d} write #{seq}: your ticks in a write that also changed words were dropped")
            if form:
                r["form"] = form_rows(form)
            doc_left[d] = (seq, c.left)
            doc_qs[d] = qs
        elif k == "dmove":
            doc_task[int(r["d"])] = int(r["to"])
    for d, (seq, why) in sorted(doc_left.items()):
        for w in dict.fromkeys(why):
            rep.lines.append(f"D{d} as last written (#{seq}): {why.count(w)} run{'s' if why.count(w) > 1 else ''} of "
                             f"choices left as words: {w}")
    _fold_ticks(new, ticks, answered_in, doc_qs, rep)
    _move_comments(new, doc_keys, rep)
    _close_as_before(rows, new, rep)
    return new, rep


def old_open(rows: List[Row]) -> Set[int]:
    """The asks open at the end of a log of format 4, as that format's rule had them: the latest asks in a row since your
    last word or a withdraw, less those your answer named (`of`) and those older than a comment of yours on one of the
    task's documents (domain.rules.open_asks before T910)."""
    st = replay(rows, lambda seq, why: None)
    named = {seq: [int(x) for x in r.get("of") or []] for seq, r in enumerate(rows, 1) if r.get("k") == "in"}
    out: Set[int] = set()
    for it in st.tasks.values():
        said = [c.t for d in st.docs.values() if d.n == it.n and not d.deleted for c in d.comments if c.by in PEOPLE]
        answered: Set[int] = set()
        row: List[int] = []
        for x in reversed(it.thread):
            if user_word(x) and named.get(x.id):
                answered.update(named[x.id])
            elif user_word(x) or x.kind == "withdraw":
                break
            elif x.kind == "ask":
                if any(t > x.t for t in said):
                    break
                if x.id not in answered:
                    row.append(x.id)
            elif row or answered:
                break
        out.update(row)
    return out


def _close_as_before(rows: List[Row], new: List[Row], rep: Report) -> None:
    """An ask the old rule no longer had open (another word after its row, a withdraw, a comment of yours) is closed
    by the first word after it that is neither yours nor an ask (`of`, as a withdraw names what it takes back); one with
    no such word after it stays open, and is listed."""
    before = old_open(rows)
    st = replay(new, lambda seq, why: None)
    for it in st.tasks.values():
        for i, x in enumerate(it.thread):
            if x.state != "open" or x.id in before:
                continue
            by = next((y for y in it.thread[i + 1:] if not user_word(y) and y.kind != "ask"), None)
            if by is None:
                rep.lines.append(f"T{it.n} #{x.id}: closed before only by a comment of yours: open now (a comment answers nothing)")
                rep.reopened.append(x.id)
                continue
            r = new[by.id - 1]
            r["of"] = sorted(set(r.get("of") or []) | {x.id})
            rep.closed += 1
    rep.open_asks = sorted(before | set(rep.reopened))


def _as_list(text: str) -> str:
    return "\n".join(_CHOICE.sub(lambda m: f"{m.group(1)}- {'☑' if m.group(3) in ('x', 'X') else '☐'} {m.group(5)}", ln)
                     for ln in text.split("\n"))


def _moved(old_md: str, new_md: str) -> List[Tuple[str, str]]:
    """The paragraphs a conversion changed, old key -> new key, in order (the unchanged ones keep theirs)."""
    a = [t for _, t in md_blocks(old_md)]
    b = [t for _, t in md_blocks(new_md)]
    keep = set(a) & set(b)
    gone = [t for t in a if t not in keep]
    came = [t for t in b if t not in keep]
    out = [(old_key(x), new_key(y)) for x, y in zip(gone, came)]
    return out + [(old_key(x), new_key(x)) for x in a if old_key(x) != new_key(x) and x in keep]


def _fold_ticks(new: List[Row], ticks: List[Tuple[int, int, Dict[str, Any]]], answered_in: List[int],
                doc_qs: Dict[int, List[Question]], rep: Report) -> None:
    """The values of each tick write go to the reply that said so, the nearest in the log."""
    free = set(answered_in)
    for seq, d, values in ticks:
        near = sorted((i for i in free if str(new[i].get("text") or "").startswith(f"Answered in D{d}:")),
                      key=lambda i: abs(i - (seq - 1)))
        if not near or abs(near[0] - (seq - 1)) > 50:
            rep.lines.append(f"D{d} ticks #{seq}: no reply said them: the ticks were dropped")
            continue
        i = near[0]
        free.discard(i)
        r = new[i]
        qs = doc_qs.get(d, [])
        r["answers"] = list(r.get("answers") or []) + [{"d": d, **({"values": values} if values else {})}]
        note = "\n".join(ln for ln in str(r.get("text") or "").split("\n")[1:] if not _TICK_LINE.match(ln) and ln.strip())
        if not any(isinstance(f, dict) and f.get("at") is not None for f in r.get("files") or []):
            r["text"] = "\n".join([f"Answered in D{d}:"] + [f"- {x}" for x in answer_lines(qs, values)]) \
                + (f"\n\n{note}" if note else "")
        if note:
            r["note"] = note
        rep.answers += 1


def _move_comments(new: List[Row], keys: Dict[int, Dict[str, str]], rep: Report) -> None:
    for r in new:
        if r.get("k") in ("dc", "dcmove", "dcres") and isinstance(r.get("d"), int) and r.get("key") in keys.get(r["d"], {}):
            r["key"] = keys[r["d"]][r["key"]]
            rep.keys += 1

