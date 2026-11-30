// A task's talk, read for the page: its latest message, its asks in a row and what you answered them (their records,
// T910), the versions of something you edited, who read your words, its documents' comments in time (what its card holds
// and where: model/needStates). Pure: from the task (and an answer still on its way, when there is one).

import { taskaNote, userWord } from './tasks'
import { plainQuote } from './markdown'
import type { AskAnswer, Comment, Doc, Task, Message, Values } from './types'

/** The task's latest message from anyone but the organizer: what you came to read, shown whole. */
export const latestMessage = (it: Task): number | null => it.thread.filter((x) => x.by !== 'org').at(-1)?.id ?? null

/** A reply of yours that names asks it answers (T910); words that name none answer every open ask. */
const namesAsks = (x: Message) => userWord(x) && !!x.answers?.some((a) => a.msg != null)

/** T749 (D132): an agent's asks in a row: two or more asks one after another, with only your replies that answer
 * some of them between. They are answered in one card, a question a page. Each row, in the talk's order. */
export function askRows(thread: readonly Message[]): Message[][] {
  const out: Message[][] = []
  let row: Message[] = []
  const end = () => {
    if (row.length > 1) out.push(row)
    row = []
  }
  for (const x of thread) {
    if (x.kind === 'ask' && x.state !== 'withdrawn') row.push(x)
    else if (!(row.length && namesAsks(x))) end()
  }
  end()
  return out
}

/** The row of asks `id` is in, if it is in one. */
export const askRowOf = (thread: readonly Message[], id: number | undefined) => (id == null ? null : (askRows(thread).find((r) => r.some((x) => x.id === id)) ?? null))

/** What you answered to an ask (T910: its record): an answer on its way first (`going`, by "m<id>"), else what Taska
 * has; null while it is not answered. */
export function answerOf(x: Message, going?: ReadonlyMap<string, Values> | null): AskAnswer | null {
  const on = going?.get(`m${x.id}`)
  if (on) return { values: on, t: '' }
  return x.state === 'answered' && x.answer ? x.answer : null
}

/** A reply of yours whose words are only what it answers (no words of yours, no files): its asks' cards show it. */
export const onlyAnswers = (x: Message) => userWord(x) && !!x.answers?.length && !x.note?.trim() && !x.files.length

export interface Version {
  /** an edit came after it: it shows quieter, as an earlier version */
  old: boolean
  text: string
  label: string
}

/** An input you edited or added details to: each of its messages as the version it is. */
export function versions(thread: readonly Message[]): Map<number, Version> {
  const by = new Map<string, Message[]>()
  const out = new Map<number, Version>()
  const plain = (t: string) => t.replace(/^r\d+ updated:\n/, '')
  for (const x of thread)
    if (x.by === 'you' && x.src && !x.change) {
      const list = by.get(x.src) || []
      list.push(x)
      by.set(x.src, list)
    }
  for (const list of by.values())
    if (list.length > 1) {
      const info = list.map((x, i) => {
        const text = plain(x.text)
        const prev = i ? plain(list[i - 1].text) : null
        const added = prev !== null && text.startsWith(prev) && text.length > prev.length ? text.slice(prev.length).trim() : null
        return { x, text: added ?? text, label: !i ? '' : added !== null ? 'added details' : 'edited', edit: !!i && added === null }
      })
      info.forEach((v, i) => out.set(v.x.id, { old: info.slice(i + 1).some((w) => w.edit), text: v.text, label: v.label }))
    }
  return out
}

/** Your latest words, read by agents since and not answered yet: who, and the latest read (ms). */
export function readMark(it: Task): { id: number; names: string[]; t: number } | null {
  const th = it.thread
  const mine = th.findLastIndex((x) => x.by === 'you')
  const theirs = th.findLastIndex((x) => x.by !== 'you' && x.by !== 'org' && !taskaNote(x))
  if (mine < 0 || mine <= theirs || !it.readBy) return null
  const t = Date.parse(th[mine].t)
  const readers = Object.entries(it.readBy)
    .filter(([, ms]) => ms >= t)
    .sort((a, b) => b[1] - a[1])
  return readers.length ? { id: th[mine].id, names: readers.map(([n]) => n), t: readers[0][1] } : null
}

/** A comment on one of the task's documents, as the talk shows it among its messages. */
export interface DocNote {
  c: Comment
  /** the document's number */
  d: number
  /** the part it is on ('doc': the whole document) */
  key: string
  /** the words it is about were changed in the document since */
  changed: boolean
  /** what it is about: the words it quotes, else the start of its part (a table by its columns) */
  about: string
}

/** What a comment quoting no words is on: the start of its part, a table by its columns. */
function partStart(d: Doc, key: string): string {
  const b = d.blocks.find((x) => x.key === key)
  if (!b) return ''
  if (b.kind === 'table') return `Table: ${b.text.split('\n')[0].split('|').map((s) => s.trim()).filter(Boolean).join(' · ')}`
  const words = plainQuote(b.text).replace(/\s+/g, ' ').trim()
  return `“${words.length > 120 ? words.slice(0, 120) + '…' : words}”`
}

/** The comments on the task's documents, in time (one with no time yet is not shown). */
export function docNotes(docs: readonly Doc[]): DocNote[] {
  return docs
    .flatMap((d) => [
      ...d.blocks.flatMap((b) => b.comments.map((c) => ({ c, d, key: b.key, changed: false }))),
      ...(d.whole || []).map((c) => ({ c, d, key: 'doc', changed: false })),
      ...d.detached.flatMap((t) => t.comments.map((c) => ({ c, d, key: t.key, changed: true }))),
    ])
    .filter(({ c }) => c.t)
    .sort((a, b) => a.c.t.localeCompare(b.c.t))
    .map(({ c, d, key, changed }) => ({ c, d: d.d, key, changed, about: c.quote ? `“${plainQuote(c.quote)}”` : key !== 'doc' ? partStart(d, key) : '' }))
}
