<div align="center">

# Taska

**One task list for you and your coding agents.**

Work with your agents at the level of tasks, not chat transcripts. Say what you want, by voice, text or screenshot.
Your agents pick it up, do the work, and come back to you only when they need you. You get far more done, from your
desk or your phone.

![Python 3.9+](https://img.shields.io/badge/python-3.9%2B-blue)
![No dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)
![One file](https://img.shields.io/badge/app-one%20file-lightgrey)
![Local first](https://img.shields.io/badge/data-local%20first-orange)
![MIT license](https://img.shields.io/badge/license-MIT-green)

</div>

<p align="center">
  <a href="docs/media/taska-intro.mp4">
    <img src="docs/media/taska-intro.gif" width="800" alt="The Taska intro: say it and it becomes a task, answer an agent and accept its work, reply to an agent, approve a change to the rules, handle rows, see every agent session">
  </a>
  <br>
  <sub><a href="docs/media/taska-intro.mp4">Watch the intro (1 min 26 s)</a>: the real page on a phone and a desktop, side by side.
  On a phone? <a href="docs/media/taska-intro-phone.mp4">Watch the vertical version (1 min 11 s)</a>.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/list-dark.png">
    <img src="docs/screenshots/list.png" width="240" alt="The list: what needs you on top, with the action right on the row; then your agent's queue">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/review-dark.png">
    <img src="docs/screenshots/review.png" width="240" alt="A task the agent finished, with its report and Accept / Not yet">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/question-dark.png">
    <img src="docs/screenshots/question.png" width="240" alt="The agent asks a question; you tap an answer">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/desktop-dark.png">
    <img src="docs/screenshots/desktop.png" width="760" alt="On a desktop: projects on the left, the list in the middle, the selected task on the right">
  </picture>
</p>

## Why Taska

Coding agents work fast. Keeping up with them is the hard part:

- **Ideas get lost.** Bugs and features come to you at random, and chat history is a bad to-do list.
- **You can't tell what's happening.** Is the agent still working? Did it get stuck an hour ago?
- **Reviewing is slow.** The results are buried in long transcripts, and you're on your phone anyway.

Taska gives you and your agents one shared place for the work. You drop things in whenever they come up. Agents
read the queue over a plain-text API, work through it, and write back what they did. You see only what's
waiting on you: a question to answer, a plan to approve, finished work to accept.

### What Taska is for

Taska is a productivity tool for people who build with coding agents. It is where you and your agents talk about
the work itself: what to do, what was done, and what an agent needs from you (an answer or a decision). You
manage the work; the agents do it.

Every change to Taska is measured against one goal: **you get more done with less effort.** That means:

- **Capturing a thought takes seconds**, wherever you are, and nothing you say gets lost.
- **Agents keep working without you** and stop only for what really needs you.
- **What needs you is obvious and quick to handle**: one tap to answer, approve or accept.
- **You always know where things stand**, without reading a transcript.
- **Different agents work on one project together**, over weeks: each hears about its work, knows who else is
  here, and never does a task another one holds without knowing ([Agents working together](docs/collaboration.md)).

## How it works

```mermaid
flowchart LR
    You(["You<br/>voice · text · screenshots"]) -->|say it| Inbox[Inbox]
    Inbox -->|organizer| Tasks[Tasks<br/>features · bugs · ideas · tasks]
    Tasks -->|GET /next| Agent(["Coding agent<br/>Claude Code · Codex · any agent"])
    Agent -->|progress · questions · done| Tasks
    Tasks -->|needs you| You
```

1. **Say it.** Type, paste a screenshot or record a voice note. You don't have to pick a tag, a priority or a
   project first.
2. **It becomes tasks.** An organizer (Gemini, optional) turns what you said into tasks, with the tags you name,
   or updates the ones that already exist. Without it, your agent does the organizing.
3. **Agents do the work.** An agent asks `GET /next` for the most important task, does the work, and posts
   progress, questions and results back to that task.
4. **You stay in control.** Finished work waits for you to accept it, and tasks an agent invents wait for your
   approval. When an agent is stuck, it says exactly what it needs.

## Features

**For you**

- **Needs you, first.** The list puts what's waiting on you first. The action sits right on the row: Accept,
  Approve, Answer or Reply. The Needs you view keeps that work together.
- **Built for the phone.** Swipe right to move a task forward and left for the rest. Tap a row to open it.
  Every quick action can be undone.
- **A desk on the desktop.** On a wide screen, Taska opens in three panes: your projects, the list, and the task
  you are reading. Hover a row for its actions, and triage from the keyboard: `J`/`K` to move, `A` to accept or
  approve, `R` to reply. Press `?` for every shortcut.
- **Voice in, words out.** Voice notes are transcribed with your project's own terms, so names, paths and
  commands come out right. A second, speech-only model listens too: it catches notes where nobody spoke, steps in
  when the first one fails, and words the two hear differently are pointed out before you send. A recording stays
  in your browser until it is sent, so a restart or a lost connection never loses it. Cancel a new input's
  recording with Esc and it is kept in Inputs as cancelled, sent to no one, to listen to and send later.
- **Answers in one tap.** Agents can ask multiple-choice questions, and you answer with a tap. Several questions in
  a row are one card, a page each.
- **The whole story of a task.** Its description, subtasks, screenshots and documents, and the conversation
  with your agents: yours on the right, theirs on the left. Long reports fold to their first line.
- **Documents.** Agents write plans and designs into documents, in Markdown or as a whole web page that can go full
  screen. You comment on a paragraph, on selected text, or on an area you circle.
- **See every agent.** A pill in the header says whether an agent is working, waiting on you, or missing while work
  waits. Open it for **Agents**: every agent session in the project by its app (Claude Code, Codex, Antigravity),
  each with its state (working, idle, waiting for you, gone), the task it is on, a manager's workers under it, and
  the way back to it (Open in Claude Code, or Codex's resume command). A session blocked on you shows a bar at the
  bottom of every page.
- **Many projects.** One server holds them all, each with its own icon. A drawer switches between them and shows
  which ones need you.
- **Light and dark**, on a phone or a desktop.

**For your agents**

- **A plain-text API that saves tokens.** One line per task, short commands, no JSON to parse.
- **`/next` knows what's next.** New inputs come first, then tasks you replied on, then work in progress, then
  priority (P0 to P3), then the oldest task. Subtasks come before their parent. `?wait=540` holds the request until new
  work arrives, so an agent can wait in the background.
- **A loop that keeps going.** Agents take one task after another without stopping, and wait in the background
  when there is nothing to do.
- **Agents working together.** Several sessions of different agents can work on one project. `/next` gives each
  session its own task and holds it; a session that tries a task another one holds is told who holds it. A
  session's `/next` says who else is here and what each is on, sessions write to each other with `@session` on an
  task, and `B03 take` hands a task over at your word (the one that had it is told to stop). See
  [Agents working together](docs/collaboration.md).
- **Works with any agent.** One command installs a skill for Claude Code, Codex and Antigravity. Claude Code waits
  on `/next` in the background, Codex gets a short message from Taska for each update, and Antigravity runs a
  project from one main session that Taska's waker wakes when there is work. Any agent that can run `curl` can use
  the API.
- **Rules.** One document of standing instructions for the project, such as how to write commit messages,
  which every agent reads. Every save is a version you can compare and restore; agents propose changes and you
  approve them.

**Under the hood**

- **Python standard library only on the server.** No packages to install; storage is SQLite, which comes with
  Python. The page is built once with Node.js, and the release is one file, `taska.pyz`, that needs only Python.
- **Your history stays with your data.** Each project is one SQLite file holding an append-only log of every
  change. The full history comes with it, and every change can be traced back to what you said.
- **Local first.** Taska runs on your machine. Reach it from your phone through a proxy such as Tailscale Serve, protected by a key.

## Install on Linux

One command, as your own user (no root). It needs only Python 3.9 or later:

```sh
curl -fsSL https://github.com/ralphite/taska/releases/latest/download/install.sh | sh
```

What it does:

- checks for Python 3.9+, and tells you your distribution's install command if it is missing;
- downloads `taska.pyz` from the latest release and checks it against the release's `taska.pyz.sha256`;
- puts it in `~/.local/share/taska/`, with a launcher at `~/.local/bin/taska`;
- starts Taska on port 7340, reachable at http://127.0.0.1:7340 and from other machines on your local network
  (it prints their addresses): as the systemd user service `taska.service` where systemd runs your
  session, otherwise in the background, logging to `~/.local/share/taska/taska.log`;
- waits until Taska answers, then prints the address and the commands below.

Your data stays in `~/.taska`. Options go in front of `sh`, e.g. `... | TASKA_VERSION=v3.0.0 sh`:

| Variable | What it does |
| --- | --- |
| `TASKA_VERSION=v3.0.0` | Install that release instead of the latest |
| `TASKA_NO_START=1` | Install or update only; do not start or restart Taska |
| `TASKA_PORT=7340` | The port Taska listens on |
| `TASKA_LOCAL_ONLY=1` | Listen on this machine only (127.0.0.1): not reachable from the local network |
| `TASKA_LINGER=1` | Also run `loginctl enable-linger`, so the service runs without a login session and starts at boot |

For voice notes to be written out and what you write to be organized, Taska needs a Gemini key. The simplest way
is to paste it in **Settings › Organizer** once Taska runs: Google checks it, and Taska keeps it on the server,
readable by you only. Or run the install
command with it set, `curl -fsSL .../install.sh | GEMINI_API_KEY=... sh`, and the installer keeps it in
`~/.config/taska/env` (readable by you only), where the service reads it. A key exported in your shell alone does
not reach a service started by systemd. Other settings for the server, such as `TASKA_PUBLIC`, go in the same file,
one `NAME=value` per line.

| To | With the systemd service | Started in the background |
| --- | --- | --- |
| See it | `systemctl --user status taska`, `journalctl --user -u taska` | `~/.local/share/taska/taska.log` |
| Stop it | `systemctl --user stop taska` | `kill "$(cat ~/.local/share/taska/taska.pid)"` |
| Update it | Run the install command again | Run the install command again |
| Uninstall it | `systemctl --user disable --now taska`, then `rm -rf ~/.local/share/taska ~/.local/bin/taska ~/.config/systemd/user/taska.service` | Stop it, then `rm -rf ~/.local/share/taska ~/.local/bin/taska` |

Uninstalling leaves your data in `~/.taska`.

**From other machines.** Installed this way, Taska listens on every address of the machine. Computers on your
local network (private addresses such as 192.168.x.x or 10.x.x.x) open `http://<this machine's address>:7340` as
they are; from anywhere else Taska asks for its key (in `~/.taska/key`). To keep it on this machine only, install
with `TASKA_LOCAL_ONLY=1`. Running Taska yourself (`python3 taska.pyz`), it listens on every address too;
`--host 127.0.0.1` keeps it on this machine. From outside your
network, prefer a proxy such as Tailscale Serve (see [Use it on your phone](#use-it-on-your-phone)).

## Quick start

```sh
git clone https://github.com/ralphite/taska.git
cd taska
npm --prefix web install && npm --prefix web run build   # the page, once (needs Node.js)
PYTHONPATH=server python3 -m taska
```

Or make the one file and run it anywhere with only Python: `python3 tools/build_pyz.py`, then
`python3 dist/taska.pyz`.

Then:

1. **Open Taska.** Go to http://127.0.0.1:7340, open the `default` project, and write your first thought in the
   box at the bottom.
2. **Organize automatically (optional).** Paste a Gemini API key in **Settings › Organizer** (or set
   `GEMINI_API_KEY` before starting Taska). What you write is then organized into tasks, and voice notes are
   transcribed.
3. **Connect a coding agent.** Click the agent pill at the top right to open **Agents**, then **Connect new
   agent**: it copies what to paste to your agent, which connects its folder once and starts on the work. The
   connection itself is one command, run in your project's folder:

   ```sh
   curl -s http://127.0.0.1:7340/p/<project>/connect | sh
   ```

   It saves the project's address in `.taska` and installs the Taska skill for Claude Code, Codex and
   Antigravity. From then on, tell your agent to work on Taska and it knows what to do. Each time Taska starts on
   `~/.taska`, after an update or a local change alike, it brings the installed skill up to date.

## The agent interface

`BASE` is the project's address, e.g. `http://127.0.0.1:7340/p/my-app`. Agents add `?by=claude-code` (or `codex`,
`antigravity`) so you can see who is around.

| Request | Returns |
| --- | --- |
| `GET BASE/agent` | How to use Taska (agents read this first) |
| `GET BASE/next` | What to do now; `?wait=540` waits for new work |
| `GET BASE/rules` | The project's rules document, with its version |
| `GET BASE/inbox` | Inputs not organized yet |
| `GET BASE/tasks?q=&tag=&pri=&when=&status=` | One line per task |
| `GET BASE/B03` | One task: fields, text, conversation, sources, images |
| `GET BASE/D1` | A document with numbered paragraphs and your comments |
| `GET BASE/log?n=30` | Recent changes |
| `POST BASE/do` | Write back, one command per line |

A session with `/do` looks like this:

```sh
curl -s "BASE/do?by=claude-code" --data-binary @- <<'EOF'
B03 doing
B03 progress Found it: the export built its own query and skipped the filters.
B03 ask Keep the old export as an option?
  - ( ) Yes, behind a setting
  - ( ) No, replace it
new P1 #bug parent=T03 The PDF export has the same problem
EOF
```

What `/do` does here:
- An `ask` waits for your answer. You tap an option on your phone, and `/next` brings the task back to the agent.
- When the work is done, `B03 done` puts the task in review until you accept it.
- New tasks from an agent wait for your approval.

Codes are T and a number (T03). Tasks have no types: a tag says what one is (`#bug`, `#phone`), only when it
helps. Older codes with another letter (B838, F839) still name the same task.

## Use it on your phone

Taska is designed for the phone first. Open it in your phone's browser and add it to the Home Screen.

- **On the same network:** open your computer's address; no key is needed.
- **From anywhere:** put Taska behind a proxy that forwards to it, such as Tailscale Serve (tailnet only), and
  start it with `--public <its address>`.
  - Requests through the proxy need the key, which Taska creates in `~/.taska/key`.
  - **Use on your phone**, in Settings, gives you a link that carries the key. Open it once on the phone and the key
    is remembered.

> [!IMPORTANT]
> Taska trusts requests from this machine and your local network without a key. It recognizes forwarded requests
> by their `X-Forwarded-For` or `X-Forwarded-Host` header, and only those need the key. Use a proxy that sets one
> of these headers. Tailscale Serve does.

## Configuration

| Setting | What it does |
| --- | --- |
| `--port 7340`, `--host 127.0.0.1` | Where Taska listens |
| `--root ~/.taska` | Where projects are stored, one folder each |
| `--public <url>` | The public address behind a proxy, used for phone links and remote agents |
| `--organizer off` | Leave organizing to your agents, even with a Gemini key |
| `GEMINI_API_KEY` | Turns on the organizer and voice transcription; a key saved in Settings › Organizer is used first |
| `TASKA_ORGANIZER_MODELS` | The organizer asks these Gemini models at once and takes the first good answer (default `gemini-3.1-pro-preview,gemini-3.8-flash`) |
| `TASKA_MODEL` | The Gemini model for Taska's other requests (default `gemini-flash-latest`) |
| `TASKA_VOICE_MODEL`, `TASKA_ASR_MODEL` | The two transcription models (default `gemini-3.5-flash` and `gemini-transcribe-1`) |
| `TASKA_ASR_CHECK_MODEL` | Asked whether anyone spoke when only the speech model heard words (default `gemini-3.5-transcribe`) |
| `TASKA_PRO_MODEL` | The strong model that also hears a phone's voice-processed notes (default `gemini-3.1-pro-preview`; needs macOS `afconvert` to tell such notes) |
| `TASKA_VOTERS`, `TASKA_VOTE_WAIT`, `TASKA_VOTE_MODELS` | Where the two transcripts disagree on what was said, how many reviewers are asked (default 5; 3 after a recent rate limit; the first 3 answers count), how long they are waited for (default 25 s), and their models in turn (default the strong model) |

To keep Taska running on Linux, use the installer above; it sets up a systemd user service. From a source
checkout, start `tools/taska-service.sh` from a macOS LaunchAgent or a systemd unit (edit its Python path and data
folder to match your machine). It reads the public address from `$TASKA_PUBLIC` or
`~/.taska/public-url`.

## Your data

- **Where it lives.** Everything is on your machine, in `~/.taska/<project>/`:
  - `taska.db` is one SQLite database: every input, task, message and change in an append-only log, plus the
    current state, so other tools can read it without Taska;
  - `taska-files/` holds images, files and voice notes, each voice note with its transcript (`<file>.tr.json`).
- **What leaves your machine.** Only what you send to Gemini for organizing and transcription. That happens only
  when you give Taska a Gemini key.

## Development

- **The code.** `server/taska` is the server, organizer and agent API: a Python package, standard library
  only. `web` is the page: React, TypeScript, Vite and Tailwind. [Development](docs/development.md) lists
  the commands; [Architecture](docs/architecture.md) explains the layers and data flow.
- **Run your changes.** Start a copy on another port with its own data, never on `~/.taska`:
  `PYTHONPATH=server python3 -m taska --port 7341 --root /tmp/taska-dev`.
- **Phone testing.** `.claude/skills/taska-mobile-qa` is a checklist for testing the phone UI on a copy of your
  data.
- **Design exploration.** `tools/ui_mocks.py` asks Gemini for several phone designs of one screen and takes
  light and dark screenshots of each. `--shots-only <folder>` re-shoots designs edited by hand; add `--desktop` for
  1440x900 screenshots.

## License

[MIT](LICENSE)
