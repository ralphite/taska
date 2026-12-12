"""The command language agents write to /do: one command per line; indented lines continue the command above, and so
do a message's lines that begin no command (T918).

    new P1 now #bug parent=T03 src=r12 Export ignores the active filter
    T03 doing
    T03 ask Keep the old export?
      ```form
      {"form": [{"id": "keep", "type": "one", "ask": "Keep it?", "options": ["Yes", "No"]}]}
      ```

`parse` turns the text into commands (the same mappings the page sends), or into the reason a line can't be read.
"""

from __future__ import annotations

import re
import textwrap
from typing import Any, Dict, List, Tuple, Union

from ..domain.forms import read_forms
from ..domain.vocab import TEXT_VERBS, Refused

Command = Dict[str, Any]
Parsed = List[Tuple[int, Union[Command, Refused]]]

_OPTION = re.compile(
    r"(?i)(?P<open>\[)?(?:(?P<kv>(?:src|parent|after|pri|when|status|type|files)=[^\s\]]+)|(?P<pri>P[0-3])|(?P<when>now|later)"
    r"|(?P<st>open|doing|review|done|drop|dropped)|(?P<type>feature|bug|idea|task|rule)|(?P<arch>archive|unarchive)"
    r"|(?P<tag>-?#[\w-]{1,30}))"
    r"(?(open)\])(?=\s|$)")  # [P1] reads as P1
_END_OPTION = re.compile(r"(?i)\s+\[?(src|parent)=([^\s\]]+)\]?\s*$")  # an option at the end of a title
_SHARED = re.compile(r'(?i)\s*shared=(?:"(?P<q>[^"\n]*)"|(?P<w>\S+))(?=\s|$)')  # shared=编程, shared="a name"
_TASK_WORD = re.compile(r"\$|[A-Za-z]?\d+")
_DOC_WORD = re.compile(r"[Dd]\d+")


_GIVEN = re.compile(r"(?i)(src|files)=(\S+)(?:\s+|$)")
_REPORT = ("done", "review", "drop", "dropped")


def _given(s: str) -> Tuple[Dict[str, Any], str]:
    """A message's src= and files= at its start -> (them, its words): only those, so "say src=r12 now it works"
    keeps "now it works" (T916)."""
    out: Dict[str, Any] = {}
    pos = 0
    while True:
        m = _GIVEN.match(s, pos)
        if not m:
            return out, s[pos:]
        out[m[1].lower()] = m[2]
        pos = m.end()


def options(s: str, before_title: bool = False, report: bool = False) -> Tuple[Dict[str, Any], str]:
    """The option words at the start of `s` -> (options, the rest). Before a title, a lone status word, a
    capitalized word or a second word of a kind already given starts the title: "new P1 now Review the pages"
    is titled "Review the pages" (status= still counts). `report`: after done, review or drop come the words of the
    report (src= and the like still count), so "T03 done later I will add tests" is done, saying "later I will add
    tests" (T916)."""
    out: Dict[str, Any] = {}
    pos = 0
    while True:
        m = _OPTION.match(s, pos)
        if not m or (report and out.get("status") in _REPORT and not m["kv"]):  # after done: src= still counts
            break
        if before_title and not m["kv"] and not m["pri"] and not m["tag"]:
            word = m.group(0).strip("[]")
            kind = "status" if m["st"] else "when" if m["when"] else "archived" if m["arch"] else "type"
            if m["st"] or word != word.lower() or kind in out:
                break
        if m["tag"]:
            t = m["tag"]
            out.setdefault("del" if t.startswith("-") else "tags", []).append(t.lstrip("-#").lower())
        elif m["kv"]:
            k, v = m["kv"].split("=", 1)
            out[k.lower()] = v
            if k.lower() == "type":
                out["_type"] = (m.start(), m.end(), v.lower())
        elif m["pri"]:
            out["pri"] = m["pri"]
        elif m["when"]:
            out["when"] = m["when"].lower()
        elif m["st"]:
            out["status"] = m["st"].lower()
        elif m["arch"]:
            out["archived"] = m["arch"].lower() == "archive"
        else:
            out["type"] = m["type"].lower()
            out["_type"] = (m.start(), m.end(), out["type"])
        pos = m.end()
        while pos < len(s) and s[pos].isspace():
            pos += 1
    return out, s[pos:]


def _no_type(head: str, words: str, opts: Dict[str, Any]) -> None:
    """Tasks have no types (T855): a type word is refused with the same command written with a tag instead."""
    start, end, kind = opts["_type"]
    tag = "#bug " if kind == "bug" else ""
    rewritten = " ".join((head + " " + words[:start] + tag + words[end:].lstrip()).split())
    raise Refused(f"there are no types any more: write a tag instead: {rewritten}")


def _starts_command(line: str) -> bool:
    """Whether a line begins a command: ack, new, rules, project, a task's code or a document's."""
    word = line.strip().split(" ", 1)[0]
    return word.lower() in ("ack", "new", "rules", "project", "revert") or bool(_TASK_WORD.fullmatch(word) or _DOC_WORD.fullmatch(word))


def _fence_open(lines: List[str]) -> bool:
    """Whether a command's lines so far leave a ``` block open."""
    return sum(1 for x in lines if x.lstrip().startswith("```")) % 2 == 1


def _takes_text(head: str) -> bool:
    """Whether a command's lines below it are its words: a message or a title/body (`T03 ask ...`), a document
    (`T03 doc`, `D12 doc`), a comment's reply (`D12 reply`), a report (`T03 done ...`), a new task's body, a change
    to the rules."""
    word, _, rest = head.partition(" ")
    verb = rest.strip().split(" ", 1)[0].lower()
    if word.lower() in ("new", "rules"):
        return True
    if _DOC_WORD.fullmatch(word):
        return verb in ("doc", "html", "reply")
    return bool(_TASK_WORD.fullmatch(word)) and (verb in TEXT_VERBS or verb in ("doc", "html") or verb in _REPORT)


def parse(text: str) -> Parsed:
    """-> [(line number, command or why not)]. Forgiving: Markdown fences around the commands and # comments go."""
    heads: List[Tuple[int, str, List[str]]] = []
    for no, raw in enumerate(text.replace("\r\n", "\n").split("\n"), 1):
        if raw[:1] in (" ", "\t"):  # indented: text of the command above, fences included
            if heads:
                heads[-1][2].append(raw)
            continue
        if raw.startswith("```"):
            # a fence around the commands goes; one in a message's lines is its own (T910: a ```form block written
            # without an indent), as is the fence that closes it
            if heads and _takes_text(heads[-1][1]) and (raw.strip() != "```" or _fence_open(heads[-1][2])):
                heads[-1][2].append(raw)
            continue
        if not raw.strip():
            if heads and heads[-1][2]:
                heads[-1][2].append("")
            continue
        if raw.startswith("#"):
            continue
        if heads and _takes_text(heads[-1][1]) and not _starts_command(raw):
            # T918: a message's lines not indented ("- a point", "Which next?") are its lines, not commands: the ask
            # went up with its first line alone and its question and choices were refused one by one
            heads[-1][2].append(raw)
            continue
        heads.append((no, raw.strip(), []))
    out: Parsed = []
    for no, head, more in heads:
        cont = textwrap.dedent("\n".join(more)).strip("\n")
        try:
            got = command(head, cont)
            if isinstance(got, list):
                out.extend((no, c) for c in got)
            else:
                out.append((no, got))
        except Refused as ex:
            out.append((no, ex))
    return out


def command(head: str, cont: str) -> Union[Command, List[Command]]:
    word, _, rest = head.partition(" ")
    rest = rest.strip()
    low = word.lower()
    if low == "ack":
        ids = [x.lower() for x in re.findall(r"[rR]\d+", rest)]
        if not ids:
            raise Refused("ack needs input ids like r12")
        return {"op": "ack", "ids": ids}
    if low == "new":
        return _new(rest, cont)
    if low == "rules":
        return _rules(rest, cont)
    if low == "project":
        return _project(rest)
    if low == "revert":  # revert C14842: what that changeset changed goes back (T939)
        return {"op": "cs-revert", "cs": _changeset_word(rest, "revert C14842")}
    if _DOC_WORD.fullmatch(word):
        return _doc_command(word, rest, cont)
    if not _TASK_WORD.fullmatch(word):
        raise Refused(f"unknown command '{word}' (start with new, ack, rules, project or a task code like T03)")
    verb, _, rest2 = rest.partition(" ")
    verb_l = verb.lower()
    if verb_l == "doc":
        return {"op": "doc", "ref": word, "title": rest2.strip(), "md": cont}
    if verb_l == "html":
        return {"op": "doc", "ref": word, "title": rest2.strip(), "md": cont, "fmt": "html"}
    if verb_l in TEXT_VERBS:
        opts, words = _given(rest2.strip())
        words = (words + ("\n" + cont if cont else "")).strip()
        if verb_l in ("title", "body", "next", "update"):  # update: where a group stands, kept as its next (T867)
            return {"op": "set", "ref": word, "f": {"next" if verb_l == "update" else verb_l: words}, "src": opts.get("src")}
        return {"op": "say", "ref": word, "kind": verb_l, "text": words, "src": opts.get("src"),
                "files": [f for f in (opts.get("files") or "").split(",") if f]}
    if verb_l == "merge":
        return {"op": "merge", "ref": word, "into": rest2.strip().split()[0] if rest2.strip() else ""}
    if verb_l == "delete" and not rest2.strip():
        return {"op": "idel", "ref": word}
    if verb_l == "after":  # T13 after T12: waits for it (T857); after -T12: no longer
        words = rest2.replace(",", " ").split()
        if not words:
            raise Refused(f"after needs a task: {word} after T12")
        return {"op": "after", "ref": word, "add": [w for w in words if not w.startswith("-")],
                "del": [w[1:] for w in words if w.startswith("-")]}
    if verb_l in ("group", "task") and not rest2.strip():  # T797 group: holds tasks, no work of its own (T856)
        return {"op": "set", "ref": word, "f": {"group": verb_l == "group"}, "src": None}
    if verb_l == "take" and not rest2.strip():  # doing, taken from the session that holds it, as the user asked (T772)
        return {"op": "set", "ref": word, "f": {"status": "doing"}, "src": None, "take": True}
    if verb_l == "revert":  # T12 revert C14842: T12 and its subtasks as they were before it (T939)
        return {"op": "back-to", "ref": word, "cs": _changeset_word(rest2, f"{word} revert C14842")}
    if verb_l == "leave" and not rest2.strip():  # T919: let go of a task it holds, its status as it is
        return {"op": "leave", "ref": word}
    until = re.fullmatch(r"(?i)later\s+until\s+(\S+)(?:\s+(.*))?", rest, re.S)
    if until:  # T03 later until 2026-11-10: Later, and back to Now on that day by itself (D115 #21)
        change: Command = {"op": "set", "ref": word, "f": {"when": "later", "later_until": until[1]}}
        words = ((until[2] or "") + ("\n" + cont if cont else "")).strip()
        _no_form(word, words)
        return [change, {"op": "say", "ref": word, "kind": "progress", "text": words}] if words else change
    opts, left = options(rest, report=True)
    if not opts:
        raise Refused(f"cannot read '{rest or '(nothing)'}' after {word}")
    if "_type" in opts:
        _no_type(word, rest, opts)
    src = opts.pop("src", None)
    add, off = opts.pop("tags", []), opts.pop("del", [])
    out: List[Command] = []
    if opts:
        out.append({"op": "set", "ref": word, "f": opts, "src": src})
    if add or off:  # T03 #bug -#手机
        out.append({"op": "tag", "ref": word, "add": add, "del": off, "src": src})
    words = (left + ("\n" + cont if cont else "")).strip()
    if words:  # "T03 done <what changed>" says it too
        _no_form(word, words)
        out.append({"op": "say", "ref": word, "kind": "progress", "text": words})
    return out[0] if len(out) == 1 else out


def _no_form(word: str, words: str) -> None:
    """A line that changes a task and says something with it is refused whole when its words hold a form (T910): a
    form asks the user (`ask`), and nothing of the line is kept."""
    if read_forms(words):
        raise Refused(f"a form asks the user: post it with `{word} ask`")


def _new(rest: str, cont: str) -> Command:
    group = re.match(r"(?i)group\s+", rest)  # new group <title>: a group (T856)
    if group:
        rest = rest[group.end():]
    opts, title = options(rest, before_title=True)
    m = _END_OPTION.search(title)
    while m:  # "new Write the docs [src=r12]": the option at the end counts too
        opts.setdefault(m[1].lower(), m[2])
        title = title[:m.start()]
        m = _END_OPTION.search(title)
    if "_type" in opts:
        _no_type("new", rest, opts)
    if not title:
        raise Refused("new needs a title")
    out: Command = {"op": "new", "title": title, "body": cont}
    if group:
        out["group"] = True
    for k in ("tags", "pri", "when", "status", "parent", "after", "src"):
        if k in opts:
            out[k] = opts[k]
    return out


def _rules(rest: str, cont: str) -> Command:
    """The project's rules (T693): `rules propose <why>` (an agent's change; the user approves it; `rules propose
    shared=<name> <why>` changes the shared rules of that name, T896) or `rules edit <why>` (the organizer, from the
    user's words), the changes by section indented under it; `rules reply P12 <text>` on a proposal's thread."""
    verb, _, why = rest.partition(" ")
    v = verb.lower()
    if v in ("propose", "edit"):
        m = _END_OPTION.search(why)
        src = None
        if m and m[1].lower() == "src":
            src, why = m[2], why[:m.start()]
        shared = _SHARED.match(why) if v == "propose" else None  # T896: a change to shared rules, by their name
        if shared:
            why = why[shared.end():]
        out: Command = {"op": "rpropose" if v == "propose" else "redit", "why": why.strip(), "body": cont}
        if shared:
            out["shared"] = shared["q"] if shared["q"] is not None else shared["w"]
        if src:
            out["src"] = src
        return out
    if v == "reply":
        m = re.match(r"[Pp]?(\d+)\s+(.*)", why.strip(), re.S)
        if not m:
            raise Refused("use: rules reply P12 <text>")
        return {"op": "rreply", "p": m.group(1), "text": (m.group(2) + ("\n" + cont if cont else "")).strip()}
    raise Refused("use: rules propose <why> (the changes by section indented under it), or rules reply P12 <text>")


def _project(rest: str) -> Command:
    """The project's picture (T743): `project icon f12-logo.png` (an image uploaded first) or `project icon none`."""
    verb, _, f = rest.partition(" ")
    if verb.lower() != "icon" or not f.strip() or len(f.split()) > 1:
        raise Refused("use: project icon f12-logo.png (an image uploaded first with POST /api/file), or project icon none")
    return {"op": "icon", "f": f.strip()}


def _doc_command(word: str, rest: str, cont: str) -> Command:
    verb, _, rest2 = rest.partition(" ")
    v = verb.lower()
    if v == "doc":
        return {"op": "doc", "d": word[1:], "title": rest2.strip(), "md": cont}
    if v == "html":  # the document as a web page (HTML, scripts too)
        return {"op": "doc", "d": word[1:], "title": rest2.strip(), "md": cont, "fmt": "html"}
    if v == "reply":
        x = re.match(r"¶?x(\d+)\s+(.*)", rest2.strip(), re.S)
        if x:  # ¶x2: the second thread whose paragraph was rewritten or removed (T837)
            return {"op": "dc", "d": word[1:], "detached": x.group(1), "text": (x.group(2) + ("\n" + cont if cont else "")).strip()}
        m = re.match(r"¶?(\d+)(?:\.(\d+))?\s+(.*)", rest2.strip(), re.S)
        if not m:
            raise Refused(f"use: {word} reply ¶3 <text>")
        out: Command = {"op": "dc", "d": word[1:], "para": m.group(1), "text": (m.group(3) + ("\n" + cont if cont else "")).strip()}
        if m.group(2):  # ¶3.2: the second thread on paragraph 3
            out["pick"] = m.group(2)
        return out
    if v == "revert":  # D5 revert C14842: the document as it was before it (T939)
        return {"op": "back-to", "d": word[1:], "cs": _changeset_word(rest2, f"{word} revert C14842")}
    raise Refused(f"{word}: use doc, reply or revert")


def _changeset_word(rest: str, use: str) -> str:
    """A changeset named after revert: C and its number, as `curl -s BASE/changes` lists them."""
    words = rest.split()
    if len(words) != 1 or not re.fullmatch(r"[Cc]\d+", words[0]):
        raise Refused(f"use: {use} (`curl -s BASE/changes` lists the changesets)")
    return words[0][1:]
