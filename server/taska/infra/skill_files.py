"""The files Taska writes for the coding agents on this machine (python3 -m taska install-skill), and keeping them up
with Taska (T926)."""

from __future__ import annotations

import os
from typing import Dict, List, NamedTuple

SKILL_DIRS = {"Claude Code": "~/.claude/skills", "Codex": "~/.codex/skills", "Antigravity": "~/.gemini/config/skills"}
ANTIGRAVITY = "~/.gemini/config"  # T755: the subagents Antigravity's main session starts for Taska tasks


class AgentFile(NamedTuple):
    what: str  # e.g. "the Taska skill for Codex"
    home: str  # the agent's own folder: Taska writes only for an agent whose folder is there
    path: str
    text: str


def agent_files(skill: str, antigravity_agents: Dict[str, str]) -> List[AgentFile]:
    """Every file Taska writes for an agent: one list for installing them and for keeping them up with Taska, so a
    file added for an agent can never be installed and then left as it was (T926 r1546: the Antigravity subagents
    kept the words of the day they were installed)."""
    out = [AgentFile(f"the Taska skill for {agent}", os.path.dirname(os.path.expanduser(d)),
                     os.path.join(os.path.expanduser(d), "taska", "SKILL.md"), skill) for agent, d in SKILL_DIRS.items()]
    root = os.path.expanduser(ANTIGRAVITY)
    out += [AgentFile(f"the Antigravity subagent {name}", root, os.path.join(root, "agents", f"{name}.md"), text)
            for name, text in antigravity_agents.items()]
    return out


def _write(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def install(files: List[AgentFile]) -> None:
    """Write every file for each agent found on this machine (user level, all projects)."""
    for f in files:
        if not os.path.isdir(f.home):
            print(f"  skip {f.what}: {f.home} not found")
            continue
        _write(f.path, f.text)
        print(f"  {f.what}: {f.path}")


def refresh(files: List[AgentFile]) -> List[str]:
    """T926: each file already installed, made today's when it differs (install-skill writes them once, and they were
    never updated with Taska, so agents kept asking in a way Taska had dropped). Writes only where one is installed;
    gives what it did."""
    out: List[str] = []
    for f in files:
        try:
            with open(f.path, encoding="utf-8") as fh:
                if fh.read() == f.text:
                    continue
            _write(f.path, f.text)
        except FileNotFoundError:
            continue
        except OSError as ex:
            out.append(f"cannot update {f.what}: {f.path}: {ex}")
            continue
        out.append(f"updated {f.what}: {f.path}")
    return out
