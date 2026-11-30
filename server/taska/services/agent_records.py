"""An agent of a project as saved in its `kv` (services.agents): its calls, sessions and their ids."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Optional


@dataclass
class AgentRecord:
    t: float = 0.0  # its last call
    waiting: int = 0  # how many /next?wait calls it holds now
    session: str = ""  # what it said about itself last (its session's name, the machine, the folder)
    sessions: Dict[str, float] = field(default_factory=dict)  # each session's last call (the latest 5)
    next_at: Optional[float] = None  # when it last read /next
    sids: Dict[str, str] = field(default_factory=dict)  # per session name: the id its app gave it (sid=, the latest 5)
    parents: Dict[str, str] = field(default_factory=dict)  # per session name: the session that started it (parent=, T768)


def _record(v: object) -> AgentRecord:
    """A saved agent: its sessions too since T784 (before, its last call alone, a number)."""
    if not isinstance(v, dict):
        return AgentRecord(t=float(v))  # type: ignore[arg-type]
    text = lambda d: {str(k): str(x) for k, x in d.items()} if isinstance(d, dict) else {}
    ses = v.get("sessions")
    return AgentRecord(t=float(v.get("t") or 0), session=str(v.get("session") or ""),
                       sessions={str(k): float(x) for k, x in ses.items()} if isinstance(ses, dict) else {},
                       sids=text(v.get("sids")), parents=text(v.get("parents")))
