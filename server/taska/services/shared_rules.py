"""Shared rules (T779, D134): documents kept once for the whole Taska, each with a name, that a project's rules put in
by a line `{{name}}`. Each is kept as a small project of its own that only holds its rules document, so it has
versions, comments, History and the editor as a project's rules have, and the page opens it as it opens the Rules
tab. They are not projects: no list, count, search, agent or organizer sees them. An agent proposes a change to one
in its project; approved there, it is written here as that agent's (T896: `now`, `take`).

    <root>/.shared-rules/<id>/taska.db     one shared rule; its address is ~<id> (never a project's)
    <root>/.shared-rules/seeded.json       the skills Taska came with that were added here (`seed`)
"""

from __future__ import annotations

import hashlib
import importlib.resources
import json
import os
import secrets
import threading
from typing import Any, Dict, List, Mapping, Optional, Tuple

from ..commands.base import Taken
from ..commands.rules import STALE
from ..domain import includes, skills, versions
from ..domain.model import SectionEdit
from ..domain.vocab import SLUG_CHARS, TASKA, Refused
from ..infra.project_db import ProjectDb
from .project import Project, Shared

FOLDER = ".shared-rules"
SEEDED = "seeded.json"
DEFAULTS = "default_skills"  # in the package: <name>.md, the skill /<name> Taska comes with (r1450)
SHIPPED = "shipped.json"  # beside them: for each, the fingerprint of every text Taska has shipped for it (r1548)
MARK = "~"  # a shared rule's address starts with it; a project's never does


def is_shared_slug(slug: str) -> bool:
    return slug.startswith(MARK)


class SharedRules:
    def __init__(self, root: str, shared: Optional[Shared] = None):
        self.folder = os.path.join(root, FOLDER)
        self._shared = shared
        self._lock = threading.Lock()
        self.rules: Dict[str, Project] = {}
        self._now: Dict[str, Tuple[str, str]] = {}  # slug -> (name, text) as last changed: the skills, read lock-free
        for name in sorted(os.listdir(self.folder)) if os.path.isdir(self.folder) else []:
            if all(c in SLUG_CHARS for c in name) and ProjectDb.exists_in(os.path.join(self.folder, name)):
                self.refresh(self._open(name).slug)

    def _open(self, name: str) -> Project:
        p = Project(os.path.join(self.folder, name), MARK + name, shared=self._shared)
        p.holds_shared = True
        self.rules[p.slug] = p
        return p

    def refresh(self, slug: str) -> None:
        """One has changed (its lock held, or no one else has it yet): what skills() gives (T821)."""
        p = self.rules.get(slug)
        if p is not None:
            now = dict(self._now)
            now[slug] = (p.title, p.state.rules.md if p.state.rules else "")
            self._now = now  # replaced whole: a reader never sees it half made

    def skills(self) -> Dict[str, str]:
        """The skills (shared documents named /name), by name, as they were last changed."""
        return skills.skills_of({name: md for name, md in self._now.values()})

    def get(self, slug: str) -> Optional[Project]:
        return self.rules.get(slug)

    def names(self) -> List[str]:
        return [p.title for p in self._ordered()]

    def _ordered(self) -> List[Project]:
        return sorted(self.rules.values(), key=lambda p: includes.norm(p.title))

    def add(self, name: Any) -> Project:
        """New shared rules, empty, by a name no other has."""
        with self._lock:
            title = includes.check_name(name, self.names())
            os.makedirs(self.folder, exist_ok=True)
            while True:
                rid = "".join(secrets.choice(SLUG_CHARS) for _ in range(5))
                if not os.path.exists(os.path.join(self.folder, rid)):
                    break
            os.makedirs(os.path.join(self.folder, rid))
            p = self._open(rid)
        p.run([(0, {"op": "cfg", "name": title})], "you")
        return p

    def seed(self) -> List[str]:
        """The skills Taska comes with (Yadong r1450: a release has them): each one this data has never had is added
        once, with its text, by Taska. One here already, changed or not, stays as it is; one added before and then
        renamed or emptied does not come back. Gives the names added."""
        path = os.path.join(self.folder, SEEDED)
        try:
            with open(path, encoding="utf-8") as f:
                had = set(json.load(f))
        except (FileNotFoundError, ValueError):
            had = set()
        here = {includes.norm(n) for n in self.names()}
        added: List[str] = []
        for f in sorted(importlib.resources.files("taska").joinpath(DEFAULTS).iterdir(), key=lambda f: f.name):
            name = skills.MARK + f.name[:-3] if f.name.endswith(".md") else ""
            if not name or name in had:
                continue
            had.add(name)
            if includes.norm(name) in here:
                continue
            p = self.add(name)
            p.run([(0, {"op": "rules", "md": f.read_text(encoding="utf-8"), "why": "a skill Taska comes with"})], TASKA)
            self.refresh(p.slug)  # no one else has it yet
            added.append(name)
        os.makedirs(self.folder, exist_ok=True)
        with open(path, "w", encoding="utf-8") as out:
            json.dump(sorted(had), out, ensure_ascii=False, indent=1)
        return added

    def update_untouched(self) -> List[str]:
        """Yadong r1548 (T926): a skill Taska comes with that no one has changed follows Taska. One whose text is a text
        Taska once shipped for it (SHIPPED) and is not today's becomes today's, written by Taska; one changed by
        anyone, renamed or emptied stays as it is. Gives the names updated."""
        pkg = importlib.resources.files("taska").joinpath(DEFAULTS)
        updated: List[str] = []
        for name, prints in shipped().items():
            title = skills.MARK + name
            p = next((x for x in self.rules.values() if includes.norm(x.title) == includes.norm(title)), None)
            if p is None:
                continue
            text = pkg.joinpath(name + ".md").read_text(encoding="utf-8")
            with p.lock:
                now = p.state.rules.md if p.state.rules else ""
                if fingerprint(now) not in prints or fingerprint(now) == fingerprint(text):
                    continue
                p.run([(0, {"op": "rules", "md": text, "why": "a skill Taska comes with, as Taska has it now (r1548)"})],
                      TASKA)
                self.refresh(p.slug)
            updated.append(title)
        return updated

    def now(self) -> Dict[str, includes.SharedNow]:
        """Each as a proposal on it reads it (T896), by its address. A project's lock may be held while one of these
        is taken (a proposal decided there), never the other way round."""
        out: Dict[str, includes.SharedNow] = {}
        for p in self._ordered():
            with p.lock:
                d = p.state.rules
                vs = versions.versions(p.state, d) if d else []
                out[p.slug] = includes.SharedNow(slug=p.slug, name=p.title, md=d.md if d else "",
                                                 last=versions.last_write(p.state, d),
                                                 versions={seq: x.v for x in vs for seq in x.seqs})
        return out

    def take(self, slug: str, edits: List[SectionEdit], base: int, why: str, by: str, ses: str) -> Taken:
        """A proposal on one approved in a project (T896): its next version, `by`'s, unless a section it changes
        changed since `base` (then nothing is written, and which is said)."""
        p = self.rules.get(slug)
        if p is None:
            raise Refused("those shared rules were deleted")
        with p.lock:
            lines, _ = p.run([(0, {"op": "rshared", "edits": [e.to_row() for e in edits], "base": base, "why": why})],
                             by, session=ses)
            said = lines[0].removeprefix("err: ") if lines else "not written"
            if said.startswith(STALE):
                return Taken(p.title, versions.current(p.state, p.state.rules), said[len(STALE):].split(", "))
            if not said.startswith("ok"):
                raise Refused(said)
            return Taken(p.title, versions.current(p.state, p.state.rules), [])

    def texts(self) -> Dict[str, str]:
        """Each shared rule's text now, by its name: what a project's lines put in."""
        out: Dict[str, str] = {}
        for p in self._ordered():
            with p.lock:
                out[p.title] = p.state.rules.md if p.state.rules else ""
        return out

    def listing(self, projects: Mapping[str, Project]) -> List[Dict[str, Any]]:
        """What the page shows of each: its name and address, its text and the sections a line can name, its version
        (who, when), and which projects put it in, with the line."""
        rows: List[Tuple[Project, str, Dict[str, Any]]] = []
        for p in self._ordered():
            with p.lock:
                d = p.state.rules
                vs = versions.versions(p.state, d) if d else []
                md = d.md if d else ""
                row: Dict[str, Any] = {"slug": p.slug, "name": p.title, "md": md,
                                       "parts": [{"name": x.name, "title": x.title, "md": x.md} for x in includes.parts(md)]}
                if vs:
                    row.update(v=vs[-1].v, by=vs[-1].by, t=vs[-1].t)
                rows.append((p, p.title, row))
        texts: Dict[str, Tuple[str, str]] = {}
        for slug, q in sorted(projects.items()):
            with q.lock:
                texts[slug] = (q.title, q.state.rules.md if q.state.rules else "")
        used = includes.used_by(texts, [n for _, n, _ in rows])
        for _, n, row in rows:
            row["used"] = [{"project": s, "title": t, "line": line} for s, t, line in used[n]]
        return [row for _, _, row in rows]

    def close(self) -> None:
        for p in list(self.rules.values()):
            p.close()


def fingerprint(text: str) -> str:
    """A skill's text as SHIPPED records it: its words, without the blank lines around them."""
    return hashlib.sha256(text.strip().encode("utf-8")).hexdigest()


def shipped() -> Dict[str, List[str]]:
    """For each skill Taska comes with, the fingerprint of every text it has shipped for it, today's last (r1548)."""
    path = importlib.resources.files("taska").joinpath(DEFAULTS).joinpath(SHIPPED)
    return json.loads(path.read_text(encoding="utf-8"))
