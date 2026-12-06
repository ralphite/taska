"""Installing the Taska skill for every coding agent found on this machine (python3 -m taska install-skill)."""

from __future__ import annotations

import os
from typing import List

SKILL_DIRS = {"Claude Code": "~/.claude/skills", "Codex": "~/.codex/skills", "Antigravity": "~/.gemini/config/skills"}


def install_skill(text: str) -> None:
    """Write SKILL.md for every coding agent found on this machine (user level, all projects)."""
    for agent, d in SKILL_DIRS.items():
        root = os.path.expanduser(d)
        if not os.path.isdir(os.path.dirname(root)):
            print(f"  skip {agent}: {os.path.dirname(root)} not found")
            continue
        os.makedirs(os.path.join(root, "taska"), exist_ok=True)
        path = os.path.join(root, "taska", "SKILL.md")
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"  {agent}: {path}")


def refresh_skill(text: str) -> List[str]:
    """T926: the Taska skill already installed for an agent, made today's when it differs (it is written once by
    install-skill and was never updated with Taska, so agents kept asking in a way Taska had dropped). Writes only
    where a skill is installed; gives what it wrote."""
    out: List[str] = []
    for agent, d in SKILL_DIRS.items():
        path = os.path.join(os.path.expanduser(d), "taska", "SKILL.md")
        try:
            with open(path, encoding="utf-8") as f:
                if f.read() == text:
                    continue
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
        except FileNotFoundError:
            continue
        except OSError as ex:
            out.append(f"{agent}: cannot update {path}: {ex}")
            continue
        out.append(f"updated the Taska skill for {agent}: {path}")
    return out


def install_antigravity_agents(agents: dict) -> None:
    """T755: the subagents Antigravity's main session starts for Taska tasks (~/.gemini/config/agents)."""
    root = os.path.expanduser("~/.gemini/config")
    if not os.path.isdir(root):
        return
    os.makedirs(os.path.join(root, "agents"), exist_ok=True)
    for name, text in agents.items():
        path = os.path.join(root, "agents", f"{name}.md")
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"  Antigravity subagent: {path}")
