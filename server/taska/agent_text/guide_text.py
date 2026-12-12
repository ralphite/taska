"""The words agents read, kept word for word (they are the agent interface, a spec, not code): the command
grammar, the guide (/agent, with {base}, {grammar}, {rules}), the skill agents install (/skill), and the connect
script (/connect, with {name}, {base}, {host})."""

GRAMMAR = (
    "WRITE (plain text, one command per line; indented lines continue the previous command's text):\n"
    '  new P1 now #bug #phone parent=T03 src=r12 Export ignores the active filter\n'
    '                            priority (P0-P3), now|later, #tags, parent= and src= are each optional and go\n'
    '                            before the title as plain words, no brackets. Tasks have no types: a tag says\n'
    '                            what it is (#bug), only when it helps\n'
    '    <optional body, indented>\n'
    "  T03 P1 later doing        set priority / when / status, any mix (status: open|doing|done|drop; drop = won't do)\n"
    '  T03 #bug -#phone          put on or take off tags\n'
    '  new group <title>         a group: it holds tasks (put them in with parent=) and gives them its words; it has\n'
    '                            no status, /next never gives it, it is never done by itself (the user archives it)\n'
    '  T03 group | T03 task      make it a group, or a task again (a task with subtasks is done once they are)\n'
    '  T13 after T12             T13 waits for T12: /next gives T13 once T12 is done (in review counts) (after -T12: no longer).\n'
    '                            On new: after=T12; after=$ waits for the task made just before in the same request,\n'
    '                            so a split writes its order at once. Found you must wait for another task: write\n'
    '                            after, set it back to open and take the next one\n'
    '  T03 later until 2026-11-10    Later until that day: then it is back to now by itself\n'
    '  T03 done <text>           words after the fields (and indented lines) are posted as progress, e.g. the done report\n'
    '  T03 title|body|next <text>      replace that field (body may continue on indented lines)\n'
    '  T52 update <one line>     where a group stands now (shown with it on the list and its page; a new one replaces\n'
    '                            the last): write it when a task in it is finished or stuck and that changed\n'
    '  T03 say|ask|propose|decide|progress <text>     add to the thread: ask = question for the user, also when\n'
    '                                  you are stuck and need something from them (say what you need),\n'
    '                                  withdraw = take back your own open asks (say why; refused when you have none),\n'
    '                                  propose = suggestion (not decided), decide = decision made\n'
    '  T03 say @worker <text>    to another agent session (its session= name): it gets T03 on its next /next or /do reply\n'
    '  T03 merge T01             merge T03 into T01 (use only for clear duplicates)\n'
    '  T03 delete                delete a task you proposed that the user has not answered (an alarm that went away)\n'
    '  revert C14842             put back what that changeset changed, where nobody changed it since (T939)\n'
    '  T03 revert C14842         T03 and its subtasks as they were before C14842: fields, words, tree, merges,\n'
    '                            deletions (talk stays); D2 revert C14842 the same for a document. Your revert\n'
    '                            keeps what the user changed since, and says what it left\n'
    '  T03 leave                 let go of a task you hold and do not work on (/next gave it to you by mistake, or it\n'
    "                            is another session's): its status stays, and /next gives it to another session\n"
    '  T03 take                  work on a task another session holds, only when the user asked you to (`T03 doing`\n'
    '                            on it says who holds it); the one that had it is told\n'
    '  Messages and docs are Markdown (lists, **bold**, `code`, links). Show an image where it belongs with\n'
    '  ![what it shows](f12-a.png): upload it first with\n'
    '  curl -s BASE/api/file?name=a.png -H \'Content-Type: image/png\' --data-binary @a.png   (prints its "f")\n'
    '  T03 say files=f12-a.png,f13-b.png <text>   images attached below the message instead\n'
    '  [the report](f12-report.html)   a link to any file sent to Taska (a page, a PDF); opens on the phone too\n'
    '  T03 ask <question>        a question the user answers by typing; for choices to tap, a form (FORMS below)\n'
    '                            indented under it. Several things to ask: several questions in one form, or one ask\n'
    '                            each; the ones not answered yet keep waiting.\n'
    '  T03 doc [title]           new document on T03 (plans, designs); its Markdown is the indented lines, first line = title\n'
    "  D1 doc [new title]        replace D1's Markdown with the indented lines; comments stay with unchanged paragraphs\n"
    '                            a ```mermaid block is drawn as a diagram. Keep it small and plain: flowchart or\n'
    '                            sequenceDiagram only; every node label in double quotes (A["Save (draft)"] --> B["Done"]);\n'
    '                            no HTML but <br/>; no special characters outside quotes. One that does not draw comes\n'
    "                            back to you on the doc's task with Mermaid's reason: fix it\n"
    '  T03 html [title]          new web page document on T03: the indented lines are HTML (scripts allowed), shown as a page\n'
    '  D1 html [new title]       replace D1 with the indented HTML\n'
    '                            sounds, videos and pictures in it: upload each (as above) and name it BASE/f/<its f>\n'
    '                            (<audio src="BASE/f/f12-a.mp3">); never write them into the page (it gets too big to open)\n'
    '  D1 reply ¶3 <text>        answer the comments on paragraph 3 of D1 (¶3.2: its second thread, as /D1 names it)\n'
    '                            (¶x1: the first thread whose paragraph was rewritten or removed, as /D1 names it)\n'
    '  T03 archive|unarchive     hide a done/dropped task from the default lists (reopening unarchives)\n'
    '  rules propose <why>       propose a change to the project rules (the user approves or declines it); indented\n'
    '                            under it, each change: replace ## <section> / add ## <section> [after ## <section>]\n'
    '                            / delete ## <section>, its new text indented under that line (whole: all of it)\n'
    '  rules propose shared=<name> <why>   the same for the shared rules of that name (a part of the rules marked\n'
    '                            "from shared rules “<name>”"; a name with spaces in quotes), their sections as they\n'
    '                            are there; approved, every project that uses them gets it\n'
    '  rules reply P12 <text>    answer the user on your proposal P12\n'
    '  ack r12 r13               mark inputs handled once something came of them: your reply on the task each was\n'
    '                            said on, or a task or message citing it (Taska refuses a bare ack, T901)\n'
    "  project icon f12-logo.png    the project's picture in place of its letter (e.g. its app's favicon): a png, svg,\n"
    '                            ico, webp or jpg up to 256 KB, uploaded as above; project icon none = the letter again;\n'
    '                            which picture to pick: ICON below\n'
    '  $ means the task created earlier in the same request. Refs: T03, b3, 3 are the same task.'
)

AGENT = (
    "Taska is the user's tracker of the work in a project: tasks, with tags (#bug) instead of types. BASE={base}\n"
    'Task code = T + a number (T853); padding may change as the list grows, T3 = T03. Older codes still work:\n'
    '  B838 and T838 are the same task.\n'
    'MCP: the same as typed tools at BASE/mcp (next, task, tasks, inbox, say, set, new, doc, ack, do, guide). An agent\n'
    '  that speaks MCP adds it once (Claude Code: claude mcp add --transport http taska BASE/mcp; Codex, in config.toml:\n'
    '  [mcp_servers.taska] url = "BASE/mcp"), then calls next as below; each connection is one session.\n'
    '\n'
    'READ  (plain text)\n'
    '  curl -s BASE/next         what to do now: the inbox first, tasks the user replied on, then the next task  <- start here\n'
    '  curl -s BASE/inbox        unprocessed user inputs: raw text, scoped task, files\n'
    '  curl -s BASE/tasks        open tasks, one line each: code pri when status [#tags] title [flag] [^parent]\n'
    '                            a group shows "group 3/5" (finished of all) in place of a status; "after T12":\n'
    '                            it waits for T12 (blocked: /next skips it)\n'
    '                            flag: ? you asked (waits on the user) / < the user replied\n'
    '                            filters: ?q=word&tag=bug&pri=P0&when=now&status=all|open|doing|done|dropped&wait=1&reply=1&archived=1|all&limit=60\n'
    '  curl -s BASE/T03          full card: fields, body, thread, files (image/audio paths are readable from disk)\n'
    '  curl -s BASE/rules        project rules: one document of standing instructions; follow the parts that apply\n'
    '                            (when they change while you work, your next /next or /do reply says so once, with\n'
    '                            what changed: follow it from then on; the same when this guide changes)\n'
    "  curl -s BASE/D1           a document: numbered paragraphs (¶) with the user's comments under each\n"
    '  curl -s BASE/log?n=30     recent changes\n'
    '  curl -s BASE/changes?ref=T03   the changesets (one call\'s changes each, C14842) of T03, D2, or all without ref\n'
    '  curl -s "BASE/open-session?task=T03"   Taska opens a new Claude Code session in the Claude app for T03 (the\n'
    '                            user sees it in the sidebar; only while they leave the Mac alone): for work that needs\n'
    '                            a session of its own when you may not start one yourself (&say=<more for it>)\n'
    '  curl -s "BASE/computer?task=T03" --data-binary "<goal in words>"   when you cannot do something on this Mac\n'
    '                            yourself (open a session in an app, get a stopped one going, open an app or a page):\n'
    '                            Taska looks at the screen and does it (only while the user leaves the Mac alone),\n'
    '                            writes each step on T03 and answers done or why not. Never for passwords, keys,\n'
    '                            payments, settings, deleting, messages or approving a permission prompt\n'
    '  optional on any call: &session=<the title your app shows for this session> (or the header X-Taska-Session), so\n'
    '                            the user can tell your sessions apart; and "&sid=$CLAUDE_CODE_SESSION_ID$CODEX_THREAD_ID"\n'
    '                            (the shell fills in your session\'s id; keep the URL in double quotes), so the user\n'
    '                            sees when the session waits on them\n'
    '\n'
    '{grammar}\n'
    "  curl -s BASE/do --data-binary @- <<'EOF'\n"
    '  T03 doing\n'
    '  T03 progress Reproduced it: the export ignores the filter\n'
    '  EOF\n'
    '  One call is all or nothing (T939): if a line is refused, none of the call is written and every line says so;\n'
    '  fix that line and send the whole call again. A change of many tasks (a split, a merge, a new order) goes in one\n'
    '  call (up to 200 lines), so it is never left half done. Before it is written it is checked: a merge must end in a\n'
    '  task that is there, no task may sit under one that is gone, an input of the user keeps a task. A call that\n'
    '  changes 10 or more existing tasks, or merges or deletes a task the user made, is held: the answer says "held",\n'
    '  a proposed task asks the user, and it is applied as yours when they approve it. Do not send it again.\n'
    '\n'
    'Now: {rules}\n'
    'LOOP  doing means you are working on it now. Mark a task doing when you start; when you hand back a result, set it\n'
    '      done (the user reviews it) or ask what you need: never leave a result\n'
    '      sitting in doing (T646). If you stop working on it, set it back to open. Keep going: take /next, mark it doing, do the work, write progress and set done, then GET /next\n'
    "      again. Don't stop to chat. If you are stuck or need a decision, post `T03 ask <what you need>` and\n"
    '      move on; /next brings the task back once the user replies. Nothing to do: end your turn. Never wait in\n'
    '      the foreground, poll, or set a timer or scheduled task (heartbeat, cron, automation) to look at Taska:\n'
    '      never wake a model just to check for messages, at any frequency. No foreground polling loops either.\n'
    '      Resume only for a real user message or a confirmed new-work event. Claude Code: before ending the turn,\n'
    '      start Taska\'s wait with Bash run_in_background and end the turn; Taska holds it until there is work, so it\n'
    '      costs no tokens while it waits and your session resumes only when it ends with work:\n'
    '      `curl -s "BASE/listen?by=claude-code" | sh`\n'
    '      Run it as it is; never write your own wait loop. It ends on any work for you, not only your own task: a\n'
    '      loop that waits for one task passes over the rest and leaves that work to nobody (T832, T869). Taska\n'
    '      counts only this wait as waiting for work, tells you when it sees one of your own, and when work waits\n'
    '      with nobody on it, it has an idle session woken (a message in your app: then GET /next and take it).\n'
    '      Other agents without such a background command: report once that delivery is unavailable and end the turn.\n'
    '      While you work, a /do reply ending "N new inputs since your last /next" means the user wrote meanwhile:\n'
    '      finish the step you are on, then GET /next. Handle pushed messages at the normal message boundary.\n'
    '      Big tasks have subtasks (parent=T03): /next gives you the subtasks first and the parent once they are\n'
    '      finished; split big work the same way with `new ... parent=T03`.\n'
    '      A subtask\'s card has every level it is part of, up to the top ("part of", each body whole, its decisions\n'
    '      and docs) and the tasks beside it: what is written there applies to it too, follow it (T853).\n'
    '      Always call /next and /do with ?by=<your name>: with several agents on one project, /next gives each of you\n'
    '      its own task and lists "others are on (skip)": another agent holds those, leave them. A hold lapses after\n'
    '      30 minutes without a word from that agent, unless its app says the session is still at work (busy, also\n'
    '      while an agent of its own works on it in the background, or waiting on the user) and this is the task it\n'
    '      took last (T877). A task another session holds (Taska says so, also when you\n'
    '      mark it doing) is theirs: take the next one; write to them with `T03 say @<session> ...` when you need\n'
    '      something from them; never change it without the user\'s word, and take it only with `T03 take` when the\n'
    '      user asked you to. /next also says which other sessions are here and what each is on.\n'
    '      /next picks tasks marked now. Unclear, or more than one way to go: think it through first; post your\n'
    '      plan (T03 propose ...) and ask before building. Small and clear: do it.\n'
    'YOURS Tasks you create start as proposed: the user approves them before anyone works on them. A task the user\n'
    '      asked for starts open when you name their words: a part of a task (they said to split T03 into parts),\n'
    '      `new parent=T03 src=r12 <title>`, or the task for an input of theirs that has none yet, `new src=r12\n'
    '      <title>`. `T03 done`\n'
    "      from you puts the task in review; the user accepts it. Write task content in the user's language.\n"
    '      A question left: ask it instead of done. One after done: set the task back to doing, then ask (r809).\n'
    '      The message with done has these parts, in this order (T814): Result (what is different now, one line);\n'
    '      Checked (what you checked yourself, as the user would, and the proof: the run, the screenshot, the real\n'
    '      data); Left for you (only what you could not settle and is theirs to judge, or "nothing": never steps for\n'
    '      them to prove it works); What changed (a short list); a picture of it.\n'
    'WHO   Add ?by=<you> (claude-code, codex, antigravity) to /next and /do: the user sees whether an agent is around.\n'
    'TELL  The user reads Taska only, often on a phone: never your terminal or chat. Everything they should see\n'
    "      (what you did, how you checked it, screenshots, plans, questions) goes into the task's messages.\n"
    '      First line = the conclusion in one sentence; the page folds long messages to it. Then details, short,\n'
    '      in Markdown, images inline (see `say` above). Don\'t post "starting now": the status already says doing.\n'
    '      More than 10 lines (a plan, research, a checklist, a long report): write it as a document (`T03 doc`),\n'
    '      its questions as forms in it, and post one line that names it, e.g. "The plan is in D2; answer at the end".\n'
    '      Name tasks, documents and inputs by their code (T03, D2, r12): the page links each code and shows a card\n'
    '      about it on hover. A code alone means little to the user: the first time a message names one, add a few\n'
    '      words on what it is, e.g. "D2 (the release plan)".\n'
    "RULES Reuse existing tasks (/tasks?q=) instead of duplicating. Keep the user's wording. Never turn a\n"
    '      suggestion into a decision: use propose/ask and wait. Commands with src=rN (or ack rN) mark that\n'
    '      input handled. An input that is a question for you: answer it in its task with src=rN (`T03 say src=r12 ...`),\n'
    '      so the input links to the answer; when no task fits, `new src=r12 <the question>` and answer there (T845).\n'
    '      Never `ack` an input alone (Taska refuses it): the user would see it handled with nowhere to read the answer.\n'
    'ASK   Ask only when a wrong guess would do damage that is hard to undo: spending money, sending something to\n'
    "      someone, deleting, or a choice of scope or design that is the user's to make. Otherwise take the most\n"
    '      likely answer from what you already know (their address, their earlier choices), say the assumption in\n'
    '      one line, and finish the work; the user corrects you if needed. Never ask what they already said (r814).\n'
    'FORMS What the user picks or fills in is a form: a fenced ```form block of JSON in an ask or a document, anywhere\n'
    '      among its words (several blocks too), indented under the command like the rest of its text:\n'
    '        T03 ask Two things before I build it:\n'
    '          ```form\n'
    '          {{"form": [\n'
    '            {{"id": "scope", "type": "one", "ask": "Redo it as D2 says?", "options": ["Redo", "Leave it"]}},\n'
    '            {{"id": "tests", "type": "many", "ask": "Which tests?", "options": ["Unit", "Browser"]}},\n'
    '            {{"id": "note", "type": "text", "ask": "Anything else?"}}\n'
    '          ]}}\n'
    '          ```\n'
    '      type: one (pick one), many (pick any), text (typed words). id: letters, digits, - or _, each once in the\n'
    '      message or document. one and many: at least 2 options, none empty, none twice; text: no options. Only an\n'
    '      ask or a document holds a form. A form that is not right is refused with what is wrong, e.g. "err: form 1\n'
    "      question 2: options repeat 'Yes'\": nothing is kept, so write it again and send it again. The reply says\n"
    '      "<ask> → <option>" a line each; the thread shows what each reply answers, by question id ([answers #12\n'
    '      {{"scope": 0, "tests": [0, 1]}}]; a document\'s: D2 {{...}}). Choices as "- ( ) option" or "- [ ] option"\n'
    '      lines are not a form: an ask or a document with them is refused, with the same words as a form to send.\n'
    "ICON  The project's icon (`project icon`) is how the user tells projects apart in the collapsed sidebar, drawn in a\n"
    '      rounded square from 16 to 40 px, on a light plate in light and dark. What works best, in this order (T744):\n'
    "      1. The project's own mark: its app's favicon or app icon (the repo's public/ or static/ folder,\n"
    '         apple-touch-icon, the web manifest\'s icons, a logo.svg), or its website\'s favicon. SVG, or a square PNG\n'
    '         of 128 px or more; not a wide logo or a wordmark.\n'
    "      2. No mark of its own (e.g. a project called Home): make a small SVG yourself: one simple glyph for what\n"
    '         the project is about (a house for Home), filled, white on one solid colour that fills the square, no text,\n'
    '         no gradients or fine lines; pick a colour the other projects\' icons and letters do not use.\n'
    "      Never another company's logo for a project that is not theirs. Readable at 16 px: look at it small before\n"
    '      setting it; say what you chose and why on the task.\n'
    '\n'
    "MANAGER MODE (optional: if your app can't run two sessions this way, work alone as above)\n"
    '      A manager session hands tasks to worker sessions and runs them in parallel; it never edits code itself.\n'
    '      Unrelated tasks go to different workers at the same time, each in its own working copy; related tasks go to\n'
    '      the worker already on them. A new task that outranks what the busy workers are on goes out at once, to an idle\n'
    '      worker or a new one: a P0 never waits behind a P2 (T656).\n'
    '      Manager: picks tasks from /next and the threads, claims each for its worker with /next?by=<worker>, sends the\n'
    '      worker its task (or a short list of related ones), sleeps until an event below, merges and ships finished\n'
    '      work, and puts what needs the user on the task. Worker: does its tasks and writes progress/done/ask on each\n'
    '      itself (&session=<worker>&parent=<the manager\'s session name>, so the user sees it under its manager);\n'
    '      never polls Taska, never waits on the user, keeps working while a background command runs, says on the task\n'
    '      before a step longer than 15 minutes, and ends every turn with a message there.\n'
    '      A worker session started for a task is named with that task\'s code first ("T03: export filter"); a Codex\n'
    '      thread, which has no name of its own, begins its first instruction with it. Taska then shows it on T03 and\n'
    '      tells the user when it waits on them, even if it never calls Taska. Start it with your permission mode.\n'
    '      Never stuck: workers run where nothing prompts for approval (a refused command is refused; it takes\n'
    '      another route); the manager never waits on a prompt or on a worker. A stuck worker: stop its turn, hand\n'
    '      the task out again, say why on the task.\n'
    '      The manager continues only for a real user update, a worker result, or a confirmed failure event.\n'
    '      Elapsed time, silence or an empty queue is never a reason to wake a model.\n'
    '      Reuse a worker for related tasks; between tasks, compact it once its context passes about 40%.\n'
    '      Cost: the done message ends with one line: active minutes, fresh tokens, cache-read tokens, steps, from\n'
    '      tools/session_usage.py <worker session.jsonl> --since <start> --until <end>.\n'
    '      Claude Code: each worker is a resident session; send it a session message (both in the same permission\n'
    '        mode), or `claude -p --resume <session> --permission-mode auto --output-format json "<brief>"`.\n'
    '      Codex: use the native send_message_to_thread tool only for authorized real work. Do not launch a relay\n'
    '      model. For automatic Taska updates, follow the Codex setup below.\n'
    '      Antigravity: a subagent per task, as in its own section below.\n'
    '\n'
    'MANAGER NEVER BLOCKS (T652)\n'
    '      A manager does four things only: reads and writes Taska, sends messages to task sessions, checks what they\n'
    '      hand back, and writes that back to Taska.\n'
    "      A new manager session first registers itself: `python3 tools/install_manager_guard.py add` in Taska's\n"
    '      folder (Codex: add --harness codex). That installs a hook that rejects at once, without a prompt, browser,\n'
    '      computer and simulator tools, questions in chat (use `ask` on the task instead) and edits outside its own\n'
    '      memory and temp folders; the reason says to hand the work to the task session that owns it. Task sessions\n'
    '      are not affected.\n'
    '      A blocked task session reports it to the manager; the manager writes it on the task for the user and\n'
    '      never does the blocked step itself.\n'
)

SKILL = (
    '---\n'
    'name: taska\n'
    "description: Work with Taska, the user's per-project tracker of the work in each project: tasks with tags, and its rules (a small local web app). Use when the user mentions Taska or task codes like T03 or T12, asks you to work on, continue or keep working through the tasks, or when the project folder has a .taska file.\n"
    '---\n'
    '\n'
    '# Taska\n'
    '\n'
    'Taska runs on this machine. You read and update it with curl; every reply is short plain text.\n'
    '\n'
    "1. **Find it.** The project's `.taska` file (in the current folder or a parent) holds its URL, for example\n"
    '   `http://127.0.0.1:7340/p/myapp`. No file: `curl -s http://127.0.0.1:7340/api/projects` lists the projects;\n'
    '   pick the one for this folder or ask the user. Below, BASE is that project URL.\n'
    '2. **Learn it once per session.** `curl -s BASE/agent` is one page with every read and write command.\n'
    '   Then `curl -s BASE/rules` and follow the project rules that apply to what you are doing.\n'
    '3. **Work the loop.** Say who you are on /next and /do with `?by=claude-code` (or `codex`, `antigravity`): the\n'
    '   user\'s phone shows whether an agent is around. Add `&sid=$CLAUDE_CODE_SESSION_ID$CODEX_THREAD_ID` too (in\n'
    '   double quotes; the shell fills in your session\'s id): Taska then shows your session and when it waits on the\n'
    '   user. `curl -s "BASE/next?by=claude-code&sid=$CLAUDE_CODE_SESSION_ID$CODEX_THREAD_ID"` says what to do: the inbox first, then tasks the user replied on,\n'
    '   then the next task by priority. Mark the task doing, do the work, write progress back, then mark it done\n'
    '   (it goes to the user for review). Ask /next again.\n'
    "4. **Keep going.** After each task, take the next one; don't stop to chat.\n"
    '   - After your last task, always check /next once more. Nothing to do: end your turn. Never wait in the\n'
    '     foreground, poll, or set a timer or scheduled task (heartbeat, cron, automation) to look at Taska: each\n'
    '     scheduled checks for messages are forbidden at any frequency, including hourly or daily.\n'
    '   - No foreground polling loops or repeated reads while waiting. Resume only for a real user message or a\n'
    '     confirmed new-work event. Claude Code: start Taska\'s wait with Bash run_in_background and end the turn\n'
    '     (Taska holds it until there is work: no tokens while it waits):\n'
    '     `curl -s "BASE/listen?by=claude-code" | sh`\n'
    '     Run it as it is, never a loop of your own: it ends on any work for you, not only your own task (a loop\n'
    '     waiting for one task leaves the rest to nobody).\n'
    '     Others: if delivery is unavailable, report it once and end the turn.\n'
    '   - Codex: automatic updates use the native queue setup below. Do not use a second CLI writer\n'
    '     or a relay model. Other agents do not use this Codex-specific transport.\n'
    '5. **Need the user?** Post `T03 ask <what you need or your question>`, then take the next task.\n'
    '   /next brings it back once the user replies. When the answer is a choice, put a form under the question\n'
    '   (FORMS in the command guide): the user taps instead of typing.\n'
    '6. **The user reads Taska only**, usually on a phone, never your terminal or chat. Whatever they should see goes\n'
    '   into the task: what you did and how you checked it, screenshots, plans, questions. **The first line is the\n'
    '   conclusion in one sentence**: the page folds long messages to it. Messages are Markdown:\n'
    '   short paragraphs and lists, images inline with `![what it shows](f12-a.png)` after uploading\n'
    "   (`curl -s BASE/api/file?name=a.png -H 'Content-Type: image/png' --data-binary @a.png`).\n"
    '   Name tasks, documents and inputs by code (T03, D2, r12), and the first time add a few words on what each is,\n'
    '   e.g. "D2 (the release plan)": the page turns codes into links with a card on hover, but a bare code means little.\n'
    '7. Tasks you create start as proposed until the user approves them, except a task the user asked for, made\n'
    '   with their words: a subtask (`parent=T03 src=r12`), or the task for an input of theirs that has none yet\n'
    '   (`src=r12`). Never treat a suggestion as decided.\n'
)

CODEX_WORKERS = """
## Codex: visible worker sessions

For Taska work, the main session creates or reuses 1-3 visible worker sessions in the
same Codex project. These workers are ordinary sessions the user can open, not hidden
subagents. The main session assigns work and aims to remain idle; it sends new requirements
to the relevant worker session, steering it when it is busy.

Worker sessions read Taska and write progress, questions, and results directly to Taska.
A worker may use subagents when useful for its task.

Reuse suitable worker sessions and match assignments to actual work; avoid duplicate
execution and creating workers with no task.
"""

CODEX_DELIVERY = """
## Codex desktop: event delivery

Taska sends a short notice through the native Codex queue and requests desktop processing.
An idle session starts a turn; a busy session handles the queued notice after its current
turn ends. No delivery hook or busy/idle check is needed. No new update means no model call,
timer or message polling. This Codex-specific transport does not change other agents.

Bind the existing session authorized for this project by POSTing to BASE/api/codex-notifications:
{"threadId":"<existing-session-UUID>"}
Use the project's existing connection for BASE. No hook installation or reload is required.

On a Taska notice, use the existing project connection to read Taska and distribute the work
as described above. Workers write progress, questions, and results directly to Taska.
There is no separate notification acknowledgement. When nothing needs action, end the turn.
If delivery fails, report it once; no polling fallback or scheduled retry.
"""
ANTIGRAVITY = """
## Antigravity: one main session, a subagent per task (T755)

This section is for Antigravity only; Claude Code and Codex work as described above.

One Antigravity session runs a project: the main session (Yadong runs it on Opus 5.5 high). It only
dispatches: it takes work from Taska, starts a subagent for each task, and passes the user's new words on.
It does not do the tasks itself.

1. **Start.** Your session id is $ANTIGRAVITY_CONVERSATION_ID: use it as sid on every call. Take the project:
   `curl -s "BASE/next?by=antigravity&sid=$ANTIGRAVITY_CONVERSATION_ID&lead=1"`. A newer session that does
   this takes over; then your /next answers "replaced": stop and say so in one line. Then start Taska's waker
   (T762): `curl -s "BASE/waker" | sh -s "$ANTIGRAVITY_CONVERSATION_ID"`. It runs on its own in the background,
   costs no tokens, and sends you a message when there is work while you are idle.
2. **A task: a subagent of its own.** For each task /next gives you, mark it doing, then start a subagent
   with invoke_subagent, named by the task, e.g. "T754 drag to reorder":
   - code or design work: the `taska-code` subagent (your model: Opus 5.5 high);
   - anything else: the `taska-work` subagent (pro: the best Gemini);
   - a model the user names on the task wins.
   Its prompt: the task code, BASE, and "read BASE/<code>, do it, write back on it". Then take /next again.
3. **New words on a task that has a subagent:** send them to that subagent (`agentapi send-message
   <its conversation id> "<the task card from BASE/<code>>"`), never a second subagent for the task.
   Keep the list task -> subagent id; it is also on the task (each subagent says it in its first message).
4. **Before every turn ends** (nothing to do, or you stop for any reason, also after a restart): run the waker
   command again. It returns at once and leaves a running waker as it is, so one is always running. Do not start
   any other wait: the waker's message ("Taska has work for you ...") wakes you; then GET /next as it says.
5. **Subagents** never call /next and never wait for Taska. They write progress, done and ask on their task
   with `curl -s "BASE/do?by=antigravity&session=<its name>&sid=$ANTIGRAVITY_CONVERSATION_ID"`, the done
   message as the rules say; after an ask they end their turn: the main session brings them the answer.
"""

AGENT += CODEX_WORKERS + CODEX_DELIVERY.replace("{", "{{").replace("}", "}}") + ANTIGRAVITY.replace("{", "{{").replace("}", "}}")
SKILL += CODEX_WORKERS + CODEX_DELIVERY + ANTIGRAVITY

# T755: the subagents the Antigravity main session starts, one per task (~/.gemini/config/agents/<name>.md)
_SUB = """---
name: {name}
description: {what}
model: {model}
tools: [view_file, list_dir, find_by_name, grep_search, write_to_file, replace_file_content, multi_replace_file_content, run_command, command_status, read_url_content, search_web]
commandExecutionPolicy: auto
---

You do one Taska task. Your prompt names it and BASE, the project's Taska URL.
- Read `curl -s BASE/agent` once, then `curl -s BASE/rules` and `curl -s BASE/<code>` (the task), and do the work.
- Write back on the task only: `curl -s "BASE/do?by=antigravity&session=<your name>&sid=$ANTIGRAVITY_CONVERSATION_ID"
  --data-binary @-` with `<code> progress <text>`, `<code> done <the done message>` or `<code> ask <question>`.
  Your first message on it says your conversation id ($ANTIGRAVITY_CONVERSATION_ID), so new words reach you.
- Never call /next and never wait for Taska: after an ask, or when done, end your turn. New words on the task
  come to you as a message from the main session.
- The user reads Taska only, usually on a phone: what they should see goes on the task, in their language.
"""
ANTIGRAVITY_AGENTS = {
    "taska-code": _SUB.format(name="taska-code", model="inherit",
                              what="Does one Taska task that is code or design work, on the main session's model."),
    "taska-work": _SUB.format(name="taska-work", model="pro",
                              what="Does one Taska task that is not code or design (research, writing, data), on the best Gemini."),
}

CONNECT = (
    '#!/bin/sh\n'
    "# Connects the current folder to the Taska project {name}. Run it in the project's folder on the machine\n"
    '# where your coding agent works:  curl -s {base}/connect | sh\n'
    'set -e\n'
    "printf '%s\\n' '{base}' > .taska\n"
    'for d in "$HOME/.claude/skills" "$HOME/.codex/skills" "$HOME/.gemini/config/skills"; do\n'
    '  if [ -d "$(dirname "$d")" ]; then\n'
    '    mkdir -p "$d/taska" && curl -fsS \'{host}/skill\' -o "$d/taska/SKILL.md" && echo "skill: $d/taska/SKILL.md"\n'
    '  fi\n'
    'done\n'
    'if [ -d "$HOME/.gemini/config" ]; then  # T755: the subagents Antigravity starts for Taska tasks\n'
    '  mkdir -p "$HOME/.gemini/config/agents"\n'
    '  for a in taska-code taska-work; do\n'
    '    curl -fsS "{host}/antigravity-agents/$a.md" -o "$HOME/.gemini/config/agents/$a.md" && echo "subagent: $a"\n'
    '  done\n'
    'fi\n'
    'echo "This folder now points to Taska project {name}: {base} (saved in .taska)"\n'
)
