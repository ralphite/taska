// What the server sends: a project's view (GET /p/<project>/api/view) and the workspace's answers. The shapes are
// the server's page_api/views.py.

import type { MESSAGE_KINDS, PRIORITIES, STATUSES, WHENS } from './vocab.gen'
import type { RecordState } from './voiceStates'

// the server's words (domain/vocab.py, by model/vocab.gen.ts)
export type Status = (typeof STATUSES)[number]
export type Pri = (typeof PRIORITIES)[number]
export type When = (typeof WHENS)[number]
export type Kind = (typeof MESSAGE_KINDS)[number]

export interface FileRef {
  f: string
  name: string
  mime?: string
  size?: number
  /** a voice note's words: its one record (T682), put here by the page's model from the project's voices (never
   * sent or kept with the file) */
  voice?: Voice
}

/** A file of an input (T838): a voice note's place in the words typed (its words show there); none: after them. */
export interface PlacedFile extends FileRef {
  at?: number
}

/** A voice note's words (T682): the one record every place that shows the note reads. `said`: word for word;
 * `tidied`: what everyone reads (yours once you changed them: `fixed`, when); `early`: the first words while it is
 * worked out (state wait); none: nobody was heard; failed: `err` says why. */
export interface Voice {
  f: string
  state: RecordState
  said: string
  tidied: string
  early?: string
  err?: string
  fixed?: string
}

export interface Message {
  id: number
  by: string
  kind: Kind
  /** what was said: the words typed, then the words of the voice notes of the input it is (the page's model) */
  text: string
  /** the words typed alone, as Taska keeps them */
  typed?: string
  t: string
  src: string | null
  files: FileRef[]
  ses?: string
  to?: string[]
  edited?: string
  change?: boolean
  hidden?: boolean
  /** an ask's forms, as Taska read them when it was written (T910: the page never reads them from the words) */
  form?: FormBlock[]
  /** an ask is a record: open until you answer it or the session that asked takes it back */
  state?: AskState
  /** an ask answered: what you answered */
  answer?: AskAnswer
  /** a reply of yours: the asks and documents' forms it answers */
  answers?: Answered[]
  /** a reply of yours that answers: your own words with it (its words say what it answers, then these) */
  note?: string
}

/** T910 (D166): one question of a form: pick one, pick any, or words. */
export interface Question {
  id: string
  type: 'one' | 'many' | 'text'
  ask: string
  options?: string[]
}

/** A form block of a text: which of its ``` blocks it is (from 0, counting every one), and its questions. */
export interface FormBlock {
  at: number
  questions: Question[]
}

/** An answer to one question: one option's number, the options' numbers, or the words written. */
export type AnswerValue = number | number[] | string
export type Values = Record<string, AnswerValue>

export type AskState = 'open' | 'answered' | 'withdrawn'

/** What you answered to a document's forms, or to an ask: a value per question. */
export interface AnswerRecord {
  values: Values
  /** the reply that brought it */
  reply?: number
  t: string
}

/** What you answered to an ask: its values, or your words to an ask with no form. */
export interface AskAnswer extends AnswerRecord {
  words?: string
}

/** What a reply answers: an ask (msg) or a document's forms (d). */
export interface Answered {
  msg?: number
  d?: number
  values?: Values
  words?: string
}

export interface Wait {
  id: number
  kind: 'ask'
  text: string
  by: string
  ses?: string | null
  files: FileRef[]
  form?: FormBlock[]
}

export interface Task {
  n: number
  code: string
  /** what it is (#bug, #手机): tags in place of the old types (T855), without the #, in lower case */
  tags: string[]
  /** a group (T856): it holds tasks and gives them its words; no status of its own, never done by itself */
  group?: boolean
  /** the tasks it waits for (T857): agents are given it once they are finished */
  after?: number[]
  title: string
  body: string
  pri: Pri
  when: When
  status: Status
  parent: number | null
  next: string
  srcs: string[]
  mergedInto: number | null
  archived: boolean
  t0: string
  t1: string
  by: string | null
  thread: Message[]
  wait: Wait | null
  /** the user spoke last on it (a comment on one of its documents counts) */
  talked: boolean
  /** the page's own (T901): what you sent on it is on its way and answers its open questions; it needs nothing from
   * you while it goes (model/project `sentPatches`) */
  going?: boolean
  /** the page's own (T914): a session working on it has waited on you a minute or longer (workspace.py needs_in):
   * on your list with what needs you (model/needStates `onYourList`) */
  waitedOn?: boolean
  agent?: { by: string; t: string; ses?: string | null }
  /** in progress, and no agent session is on it (T898): shown Stuck */
  stuck?: boolean
  rank?: number | null
  /** Later until this day (YYYY-MM-DD, local): then back to Now by itself (D115 #21) */
  later_until?: string | null
  decided?: { from: string; to: string; msg: number | null; t: string } | null
  readBy?: Record<string, number>
}

export interface OrgNote {
  ok: boolean
  msg: string
  t: string
  keep: boolean
  changed: boolean
  undone: boolean
  /** where it was filed is the organizer's guess, and why (T868) */
  guess?: string
}

export interface Input {
  id: string
  t: string
  by: string
  /** what was said: the words typed with each voice note's words where it was put (the page's model puts them
   * together, T838) */
  text: string
  /** the words typed alone, as Taska keeps them */
  typed?: string
  scope: number | null
  files: PlacedFile[]
  acked: boolean
  touched: number[]
  org: OrgNote | null
  seq: number
  v: number
  /** answer: a form sent on its task; cancelled: a recording cancelled with Esc, kept, not sent (T627) */
  kind?: 'answer' | 'cancelled'
  /** the page's own id for it, as it was sent (its outbox entry's): one still on its way that Taska has shows once */
  q?: string
  history?: { text: string; t: string; mode: string }[]
  updated?: string
  moved?: { to: string; as: string }
  filing?: { can: boolean; what: string; why: string }
  deletion?: { go: number[]; keep: [number, string][] }
}

export interface Comment {
  id: number
  key: string
  th: number
  quote: string
  /** what was said: the words typed, then each voice note's words (the page's model puts them together) */
  text: string
  /** the words typed alone, as Taska keeps them */
  typed?: string
  by: string
  t: string
  files: FileRef[]
  edited?: string
  /** an agent's session, as the agent named it (T711) */
  ses?: string
}

export interface Block {
  key: string
  kind: 'heading' | 'para' | 'list' | 'quote' | 'code' | 'table' | 'html'
  text: string
  comments: Comment[]
}

export interface Doc {
  d: number
  n: number
  title: string
  md: string
  t0: string
  t1: string
  by: string
  versions: number
  fmt: 'md' | 'html'
  /** a web page too big for the project's view (T756: its sound and pictures are written into it): its length; its
   * text (md is empty) comes when it is opened (Docs.loadPage) */
  size?: number
  blocks: Block[]
  detached: { key: string; quote: string; comments: Comment[] }[]
  whole: Comment[]
  unanswered: number
  resolved: Record<string, string>
  /** the project's rules (T693): one document of the project, not of a task (n 0) */
  kind?: 'rules'
  proposals?: RuleProposal[]
  history?: RuleVersion[]
  /** its forms (T910), as Taska read them; and your answers to them, the latest per question */
  form?: FormBlock[]
  answer?: AnswerRecord
}

/** Shared rules (T779): kept once for every project, put into a project's rules by a line `{{name}}`. Its address
 * (`~<id>`) opens it as the Rules tab opens a project's rules; `parts` are the sections a line can name (`name`: the
 * heading's words before a "（…）"); `used`: each project's line that puts it in. */
export interface SharedRule {
  slug: string
  name: string
  md: string
  parts: { name: string; title: string; md: string }[]
  /** its version now, who wrote it and when (none: nothing written yet) */
  v?: number
  by?: string
  t?: string
  used: { project: string; title: string; line: string }[]
}

/** A version of the rules (T693): who, when (its first and last save), every why (newest first), the inputs it came
 * from, the text it left; a restore says which version it put back; an approved proposal, which one. */
export interface RuleVersion {
  v: number
  by: string
  t0: string
  t: string
  md: string
  whys: string[]
  srcs: string[]
  /** its last save's number in the log (Undo takes it back) */
  seq: number
  restored?: number
  p?: number
  ses?: string
}

/** An agent's proposed change to the rules: waiting (with the text it would make now), approved, declined, or sent
 * back to its agent because a section it changes changed since (note). Its talk is its thread. */
export interface RuleProposal {
  id: number
  by: string
  ses?: string
  t: string
  why: string
  state: 'wait' | 'approved' | 'declined' | 'stale'
  /** the version it was written on (one on shared rules: theirs) */
  on: number
  md?: string
  /** T896: a change to shared rules (their address, their name now), kept in the project whose agent proposed it;
   * `was` is their text now, which `md` is told against */
  shared?: { slug: string; name: string }
  was?: string
  note?: string
  decided?: string
  src?: string
  comments: Comment[]
}

/** One session of an agent (T768): its name and last call; the id its app knows it by (sid) and what the app says
 * of it now (Claude Code and Codex: busy, idle, waiting on the user, exited; since when, what it waits on, its
 * folder); whether a waker waits for work for it (Antigravity); the task it is on and since when; the session that
 * started it (a manager's worker). */
export interface AgentSession {
  name: string
  t: number
  sid?: string
  status?: 'busy' | 'idle' | 'waiting' | 'exited'
  since?: number
  cwd?: string
  waitingFor?: string
  waiting?: boolean
  on?: { n: number; since: number }
  parent?: string
}

export interface AgentSeen {
  name: string
  t: number
  waiting: boolean
  session?: string
  sessions?: AgentSession[]
  /** its sessions that wait on the user now (T711): the session's title, what it waits on, since when, the task it is on (T810) */
  blocked?: { session: string; waitingFor: string; since: number; on?: number }[]
}

/** A place where a voice note may be misheard: its words, what the other model heard there, why; the same two
 * words elsewhere (also); which side you picked. */
export interface Doubt {
  was: string
  alt: string
  why: string
  unsure?: boolean
  show?: [string, string]
  also?: { was: string; alt: string }[]
  pick?: 'was' | 'alt'
}

/** What the server says of a voice note's words. */
export interface WordsAnswer {
  f: string
  /** its record's state (model/voiceStates): the truth of where its words are; wait with `more`: its fast words */
  state: RecordState
  done: boolean
  tr: string
  tr_error: string
  /** whose words they are (pro, asr) */
  tr_by?: string
  /** how long each step took (s) */
  times?: Record<string, number>
  doubts?: Doubt[]
  more?: boolean
  heard?: string
  /** every step that worked out its words (T697) */
  steps?: VoiceStep[]
}

/** One step of working out a voice note's words (T697): which one (pro: the strong model, asr: the speech model,
 * pro_loud / asr_loud: theirs once more, louder, pieces: piece by piece, tidy), its model, its words or its error,
 * how long it took (s), and whether its words were chosen. */
export interface VoiceStep {
  step: string
  model: string
  text?: string
  error?: string
  secs?: number
  chosen?: boolean
}

/** A voice spelling: words heard wrong and the right ones, or a word to hear (no `wrong`). */
export interface Spelling {
  wrong?: string
  right: string
  t?: string
}

/** How voice notes are written down (`default`: the text Taska came with). */
export interface VoicePrefs {
  text: string
  default: boolean
  tidy?: boolean
}

/** A field a change set: what it was (when it had one) and what it became; a text on its first line. */
export interface LogField {
  field: string
  was?: string | number | boolean | null
  now: string | number | boolean | null
}

/** One change of the project's log, as the server lists it: who, when, its stored kind and what it names (tasks by
 * number, each named in `codes` by its code; inputs by id; documents by number). */
export type LogRow = {
  seq: number
  t: string
  who: string
  ses?: string
  codes?: Record<string, string>
} & (
  | { kind: 'in'; id: string; to?: number; text: string }
  | { kind: 'add'; n: number; tags?: string[]; pri: string; when: string; title: string; src?: string }
  | { kind: 'set'; n: number; set: LogField[]; undo?: number }
  | { kind: 'say'; n: number; as: string; text: string }
  | { kind: 'merge' | 'unmerge'; n: number; into: number }
  | { kind: 'due' | 'leave'; n: number }
  | { kind: 'ack'; ids: string[] }
  | { kind: 'cfg'; name: string }
  | { kind: 'icon'; f: string }
  | { kind: 'doc'; d: number; n: number; title: string }
  | { kind: 'dc' | 'dcedit'; d: number; text: string }
  | { kind: 'dcres' | 'ddel'; d: number; on: boolean }
  | { kind: 'dcdel' | 'dcundel' | 'dcmove'; d: number }
  | { kind: 'dmove'; d: number; to: number }
  | { kind: 'voice'; src?: string; state: string; text: string }
  | { kind: 'voicefix'; src?: string; text: string }
  | { kind: 'voices'; count: number }
  | { kind: 'folded'; was: string }
  | { kind: 'undo' | 'redo' | 'send'; src: string }
  | { kind: 'del'; src: string; ns: number[]; kept: [number, string][] }
  | { kind: 'undel'; src: string; ns: number[] }
  | { kind: 'arch'; on: boolean; ns: number[]; count: number }
  | { kind: 'idel' | 'iundel'; ns: number[] }
  | { kind: 'moved'; src: string; to: string; as: string }
  | { kind: 'amend'; src: string; mode: string; text: string }
  | { kind: 'unfile'; f: string; d?: number; src?: string }
  | { kind: 'hide'; n: number; on: boolean }
  | { kind: 'rescope'; src: string; to: number }
  | { kind: 'org'; src: string; retry?: boolean; ok?: boolean; msg?: string }
  | { kind: 'other'; name: string; id?: string }
)

export interface UndoEntry {
  seq: number
  n: number
  f: Record<string, unknown>
  was: Record<string, unknown>
  t: string
}

export interface DeletedInput {
  id: string
  t: string
  at: string
  text: string
  files: number
  scope: number | null
  tasks: { n: number; code: string; title: string; tags: string[] }[]
  kept: { n: number; code: string; title: string; tags: string[]; why: string }[]
}

export interface DeletedThing {
  kind: 'task' | 'doc'
  n?: number
  code?: string
  d?: number
  title: string
  at: string
  more?: number
  on?: string
}

/** Where the Gemini API key comes from (T765): set in Settings, from the environment, or none; its last 4 characters,
 * never the key */
export interface GeminiKey {
  from: 'settings' | 'env' | ''
  tail: string
}

export interface ProjectFacts {
  /** changes Taska skipped when it opened the project, unreadable or damaged (T806 #3); absent when none */
  damaged?: number
  slug: string
  title: string
  /** its picture (T743), one of its files; '' for none (a copy kept from before may not have it) */
  icon?: string
  width: number
  file: string
  /** busy: the inputs the organizer works on now (several at once) */
  organizer: { on: boolean; model: string; busy: readonly string[]; key?: GeminiKey }
  agents: AgentSeen[]
  work: boolean
  agentsVersion: number
  /** the task /next gives a session on nothing next (T915: worked out by the server, marked on the list); none: absent */
  next?: number
  undo: UndoEntry[]
  deletedInputs: DeletedInput[]
  deleted: DeletedThing[]
  base: string
  key: string
  remote: string
  /** this project on Taska's own network ("http://192.168.1.20:7340/p/x"): a phone there needs no key; '' when Taska
   * listens on this machine only */
  lan: string
  /** the pass a web page document's frame puts on this project's files it asks for (T790) */
  filesCap: string
  /** Taska was opened on a phone, or a phone gets its pushes (D115 #20) */
  phone?: boolean
}

export interface ServerFacts {
  page: string
  update: boolean
  /** Taska runs from its source (a checkout), not the released taska.pyz: the tools for making it show (T740) */
  dev: boolean
}

/** GET view / changes: all of a project (full) or what changed since the cursor. */
export interface ViewAnswer {
  cursor: string
  full: boolean
  same?: never
  tasks: Task[]
  inputs: Input[]
  docs: Doc[]
  /** every voice note's words (T682) */
  voices?: Voice[]
  removed?: { tasks: number[]; inputs: string[]; docs: number[]; voices?: string[] }
  project: ProjectFacts
  server: ServerFacts
}

/** GET changes when nothing changed while it waited. */
export interface NoNews {
  cursor: string
  same: true
  server: ServerFacts
}

/** GET /api/projects: one row per project. */
export interface ProjectRow {
  name: string
  title: string
  /** its picture (T743), one of its files ('' or none: its letter) */
  icon?: string
  open: number
  needs: number
  /** done or dropped on Tasks (T667: a list kept from before may not have these) */
  closed?: number
  inputs?: number
  docs?: number
  agents?: AgentSeen[]
  work?: boolean
  t?: number
  pos?: number
}

export interface Need {
  project: string
  ptitle: string
  n: number
  code: string
  title: string
  kind: string
  pri: Pri
  t: string
  /** a proposed change to the rules (kind rules, code Rules): its number */
  p?: number
}

/** One of your views of the task list: the filters it sets, with a name (the same in every project). */
export interface SavedView {
  name: string
  tag: string
  when: string
  status: string
  pri: string
  sort: string
}
