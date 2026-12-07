"""Taska: one task list for you and your coding agents.

    python3 -m taska                         http://127.0.0.1:7340, data in ~/.taska (one folder per project)
    python3 -m taska --port 7351 --root ~/taska-data
    python3 -m taska install-skill           teach Claude Code, Codex and Antigravity how to use Taska
    curl -s localhost:7340/p/<project>/agent     what a coding agent reads first

Standard library only. With GEMINI_API_KEY set, the organizer turns what you say into task changes and voice notes
are transcribed; without it, the inbox waits for a coding agent.
"""

from __future__ import annotations

import argparse
import os
import signal
import socket
import sys
import threading
import time
from typing import List, Optional


MODEL = os.environ.get("TASKA_MODEL", "gemini-flash-latest")


def main(argv: Optional[List[str]] = None) -> None:
    ap = argparse.ArgumentParser(prog="taska", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", nargs="?", default="serve", choices=("serve", "install-skill"),
                    help="install-skill: teach Claude Code, Codex and Antigravity how to use Taska")
    ap.add_argument("--port", type=int, default=7340)
    ap.add_argument("--host", default="0.0.0.0", help="0.0.0.0 (default): this machine and the local network reach it (private addresses come in without the key, anywhere else needs it); 127.0.0.1: this machine only")
    ap.add_argument("--root", default="~/.taska", help="data folder, one subfolder per project (default ~/.taska)")
    ap.add_argument("--organizer", choices=("auto", "off"), default="auto", help="auto = use Gemini when a key is set")
    ap.add_argument("--public", default="", help="the public address behind a proxy, e.g. https://<machine>.<tailnet>.ts.net:7340")
    ap.add_argument("--log-db", default=None, help="the log also goes into this SQLite file (default: logs.db in the data folder; '' for none)")
    ap.add_argument("--skills", choices=("on", "off"), default="on", help="on = add the skills Taska comes with that the data never had (off: the checks' empty data)")
    ap.add_argument("--log-level", default="INFO", help="what the terminal shows (DEBUG shows every request)")
    args = ap.parse_args(argv)
    if args.command == "install-skill":
        from .agent_text.guide_text import ANTIGRAVITY_AGENTS, SKILL
        from .infra.skill_files import agent_files, install
        print("Installed the Taska skill:")
        install(agent_files(SKILL, ANTIGRAVITY_AGENTS))
        return
    from .infra import gemini
    gemini.use_key_file(os.path.join(os.path.expanduser(args.root), "gemini-key"))  # T765: the key set in Settings
    serve(args.root, args.host, args.port, args.organizer == "auto" and bool(gemini.api_key()), args.public,
          os.path.join(os.path.expanduser(args.root), "logs.db") if args.log_db is None else args.log_db, args.log_level,
          args.skills == "on")


def lan_address(host: str, port: int) -> str:
    """This machine's address on its network, when Taska listens beyond this machine ("" when it does not): a phone
    on the same network opens it without the key."""
    if host in ("127.0.0.1", "localhost", "::1"):
        return ""
    ip = host
    if host in ("", "0.0.0.0", "::"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect(("10.255.255.255", 1))  # sends nothing: only picks the interface a packet would leave by
                ip = s.getsockname()[0]
        except OSError:
            return ""
    return f"http://{ip}:{port}"


def keep_agent_files_current(root: str) -> List[str]:
    """T926 (Yadong r1546, r1547): every start of the Taska on the live data, after a release or a local change alike,
    makes what is installed for the agents here (the skill, the Antigravity subagents) today's. Never from another
    data folder: a test's Taska runs code that may not be live yet. Gives what it updated."""
    if os.path.realpath(os.path.expanduser(root)) != os.path.realpath(os.path.expanduser("~/.taska")):
        return []
    from .agent_text.guide_text import ANTIGRAVITY_AGENTS, SKILL
    from .infra.skill_files import agent_files, refresh
    return refresh(agent_files(SKILL, ANTIGRAVITY_AGENTS))


def serve(root: str, host: str, port: int, organizer: bool, public: str, log_db: Optional[str], log_level: str,
          skills: bool = True) -> None:
    from .infra import logs
    from .services.workspace import Workspace
    from .services.organizer import Organizers
    from .services.push import Push
    from .http.app import AppContext
    from .http.server import Server
    from .http.static import PageFiles
    from .http.agent_routes import see_sessions
    from .infra.agent_sessions import running
    from .services.voice import transcriber_for
    from .services.voice_health import VoiceHealth

    logs.setup(log_db, log_level)
    from .services.migrate import migrate_all
    for line in migrate_all(os.path.abspath(os.path.expanduser(root))):  # once: every log in today's format (T863)
        print(f"taska: {line}", flush=True)
    from .infra import gemini
    gemini.use_key_file(os.path.join(os.path.expanduser(root), "gemini-key"))  # T765: the key set in Settings
    organizers = Organizers(enabled=organizer)

    health = VoiceHealth(root)  # T822: how notes are heard lately, every project's together
    made = threading.Event()  # the workspace exists: notes resumed while it opens its projects wait for it

    def workspace() -> "Workspace":
        made.wait()
        return ws

    def opened(p: "object") -> None:
        from .services.project import Project
        assert isinstance(p, Project)
        p.organizing.on = organizer
        p.voice.set_transcriber(transcriber_for(p, workspace, health))
        p.voice.resume()  # before the organizer: an input waiting for its words is held for them again
        organizers.start(p)

    ws = Workspace(root, public, on_open=opened, voice_fix=logs.voice_fix, gemini=organizer)
    made.set()
    push = Push(ws.root)
    stop = threading.Event()

    def restart() -> None:
        threading.Timer(0.3, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()

    ctx = AppContext(ws, PageFiles(), push, restart)
    try:
        srv = Server((host, port), ctx)
    except OSError as ex:
        sys.exit(f"taska: cannot listen on {host}:{port}: {ex}")
    ws.lan = lan_address(host, port)
    ws.local = f"http://127.0.0.1:{port}"  # T833: what the agents here run
    from .infra.agent_sessions import claude_desktop, lookup
    from .services.watch import Watch, run as watch_run
    live = os.path.realpath(ws.root) == os.path.realpath(os.path.expanduser("~/.taska"))
    for line in keep_agent_files_current(ws.root):
        print(f"taska: {line}", flush=True)
    if os.environ.get("TASKA_OPEN_SESSIONS", "1" if live else "0") == "1":  # T870: only the Taska on the live data
        from .services.computer import Computer
        from .services.opener import Opener
        ws.opener = Opener()
        ws.computer = Computer(shots=os.path.join(ws.root, "computer-use"))  # T928: the screens, for audit
        from .services.codex_look import CodexLook
        ws.codex_look = CodexLook(ws.computer)  # T810 r1554: computer use looks at a Codex thread that may wait
    watch_run(Watch(ws, ws.listeners, lookup, claude_desktop))  # T869: work nobody takes, handed to someone
    added = ws.shared_rules.seed() if skills else []  # r1450: the skills a release comes with, each added once
    if added:
        print("taska: added the skills it comes with: " + " ".join(added), flush=True)
    updated = ws.shared_rules.update_untouched() if skills else []  # r1548: the ones no one changed follow Taska
    if updated:
        print("taska: updated the skills it comes with that no one changed: " + " ".join(updated), flush=True)
    logs.log.info(f"started on port {port}" + (f", added skills {' '.join(added)}" if added else "")
                  + (f", updated skills {' '.join(updated)}" if updated else ""), extra={"f": {
                      "source": "server", "kind": "start", "port": port, "organizer": organizer, "skills": added,
                      "skills_updated": updated}})
    print(f"Taska  http://{host}:{port}/  started {time.strftime('%Y-%m-%d %H:%M:%S')}\n  data       {ws.root}  "
          f"({', '.join(sorted(ws.projects))})\n  organizer  "
          + (f"Gemini {MODEL}" if organizer else "off (add a Gemini API key in Settings › Organizer)")
          + "\n  key        in " + os.path.join(ws.root, "key") + "  (needed from outside this machine and its network)",
          flush=True)

    def job_failed(job: str, ex: Exception) -> None:  # T846: a job of its own that failed is in the log, not only on stderr
        print(f"taska: {job}: {ex}", file=sys.stderr)
        logs.log.error(f"{job} failed: {ex}"[:300], extra={"f": {"source": "server", "kind": "job", "job": job}})

    def pushes() -> None:  # every 15 s, what newly needs you goes to the phones that asked
        while not stop.wait(15):
            try:
                push.check(lambda: ws.needs(push=True)) if push.subs else push.forget()
            except Exception as ex:  # a push must never stop Taska
                job_failed("push", ex)

    threading.Thread(target=pushes, daemon=True).start()

    def sessions() -> None:  # every 10 s (T810): the workers found by their titles, and how every session is now
        while not stop.wait(10):
            try:
                found = running()
                ws.find_workers(found)
                if ws.codex_look is not None:
                    ws.codex_look.check(found, ws.task_of, time.time())
                for p in list(ws.projects.values()):
                    see_sessions(p)
            except Exception as ex:  # looking at sessions must never stop Taska
                job_failed("sessions", ex)

    threading.Thread(target=sessions, daemon=True).start()

    def laters() -> None:  # once a minute (and at the start): a task Later until today is back to Now (D115 #21)
        while True:
            try:
                back = ws.bring_back_laters(time.strftime("%Y-%m-%d"))
                if back:  # T846: what Taska does by itself is in the log too
                    logs.log.info(f"later: {back} back to Now", extra={"f": {"source": "server", "kind": "later", "n": back}})
            except Exception as ex:  # a Later coming back must never stop Taska
                job_failed("later", ex)
            if stop.wait(60):
                return

    threading.Thread(target=laters, daemon=True).start()
    # a restart or a deploy (SIGTERM): stop taking requests and finish the ones at work first
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=srv.shutdown, daemon=True).start())
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    stop.set()
    srv.drain()
    ctx.keep_pages()
    ws.close()
