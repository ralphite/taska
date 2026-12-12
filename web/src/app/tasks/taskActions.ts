// One-tap changes to a task (a row's pill or quick action, a swipe, a key, the task's buttons): they show at once
// and are saved behind you, a toast says what happened and offers Undo (which puts the old value back; Z does the
// same), and the row you acted on holds still so the next row never slides under a second click. All go through
// quickChange (T917): nothing to change, nothing said; Taska says no, the toast's Undo and the held row are taken back.

import { field, type Command } from '../../model/commands'
import { closed } from '../../model/tasks'
import { beside, first } from '../../model/order'
import { decision } from '../../model/optimistic'
import { codeOf, type ProjectModel } from '../../model/project'
import { decidedWord } from '../../model/needStates'
import { laterDay } from '../../model/time'
import type { Task, Status } from '../../model/types'
import { DID, STATUS_WORD, plural } from '../../model/words'
import type { UiStore } from '../../stores/ui'
import type { ChangeRunner } from '../changeRunner'
import type { Toasts } from '../page/toasts'
import { quickChange } from '../quickChange'

export interface TaskActionsDeps {
  slug(): string
  model(): ProjectModel | null
  runner: ChangeRunner
  toasts: Toasts
  ui: UiStore
  /** a row began holding still */
  held(): void
  /** where the list is now (its settings and open task): held rows are for one list */
  listKey(): string
  openTask(): number | null
  desk(): boolean
  /** the server's record of your change, to put back (the change log knows it was undone) */
  undoSeq(n: number, field: string): number | null
  /** words written in the box for this task go with the decision; true when they did */
  noteWith(n: number): boolean
}

/** What a change did, in words, after the task's code. */
export function saidOf(m: ProjectModel, f: string, v: unknown, before: unknown): string {
  if (f === 'archived') return v ? 'archived' : 'unarchived'
  if (f === 'status' && v === 'done' && before === 'review') return 'accepted'
  if (f === 'status' && v === 'open' && before === 'proposed') return 'approved'
  if (f === 'pri') return `is now ${String(v)}`
  if (f === 'group') return v ? 'is now a group' : 'is a task again'
  if (f === 'tags') return Array.isArray(v) && v.length ? `is now ${v.map((t) => '#' + String(t)).join(' ')}` : 'has no tags'
  if (f === 'parent') return v ? `is now under ${codeOf(m, v as number)}` : 'stands on its own'
  if (f === 'rank') return v == null ? 'is back in order' : 'goes next in its priority'
  return DID[String(v)] ?? `${f} changed`
}

/** What a row you just changed says where it stays a moment: a few words, done (Approved, Won't do, Moved to Later),
 * not the toast's sentence. */
export function heldWord(f: string, v: unknown, said: string): string {
  const w = f === 'status' && /^is /.test(said) && STATUS_WORD[v as Status] ? STATUS_WORD[v as Status] : said.replace(/^is (now )?/, '')
  return w.replace(/^./, (c) => c.toUpperCase())
}

export class TaskActions {
  private readonly d: TaskActionsDeps
  constructor(deps: TaskActionsDeps) {
    this.d = deps
  }

  change(n: number, f: string, v: unknown, opts: { said?: string } = {}): Promise<boolean> {
    const m = this.d.model()
    const it = m?.byN.get(n) as (Task & Record<string, unknown>) | undefined
    if (!m || !it || same(it[f], v)) return Promise.resolve(!!it)
    const before = it[f]
    const ref = codeOf(m, n)
    // deciding on a proposal or finished work keeps what you chose on the task
    const dec = f === 'status' ? decision(it, String(v)) : null
    const words = opts.said || saidOf(m, f, v, before)
    // a decision is said as on its card: Approved, Accepted, Declined, Sent back (D115 #8)
    const drop = this.hold(n, { said: dec?.decided ? decidedWord(dec.decided) : heldWord(f, v, words), f, v })
    const left = f === 'status' && v === 'done' ? (m.kids.get(n) || []).filter((k) => !closed(k.status)).length : 0
    const noted = f === 'status' && this.d.noteWith(n)
    return quickChange(this.d, {
      slug: this.d.slug(),
      commands: [{ op: 'set', ref, f: field(f, v) }],
      sending: `${ref} ${words}`,
      said: `${ref} ${words}${noted ? ', with your note' : ''}${left ? ` · ${plural(left, 'subtask')} still open` : ''}`,
      label: `${ref} ${words}`,
      drop,
      back: {
        // changed again since it was saved: what is there now is not put back
        can: (saved) => {
          const now = this.d.model()?.byN.get(n) as (Task & Record<string, unknown>) | undefined
          if (!saved || !now || same(now[f], v)) return true
          // T939: approving an agent's held change applies it and makes the task done at once: Undo takes it all back
          if (f === 'status' && v === 'open' && before === 'proposed' && now[f] === 'done' && this.d.undoSeq(n, f)) return true
          this.d.toasts.show(`${ref} changed since: nothing put back`)
          return false
        },
        commands: () => {
          const seq = this.d.undoSeq(n, f)
          return [seq ? { op: 'revert', seq } : { op: 'set', ref, f: field(f, before) }]
        },
        said: `${ref} put back`,
        sending: `putting ${ref} back`,
      },
    })
  }

  /** Later until a day, or Later with no day (`day` null) (D115 #21): one change, held and told as the others; Undo
   * puts back both when it was and its day. The server sends the subtasks Later with it. */
  later(n: number, day: string | null): Promise<boolean> {
    const m = this.d.model()
    const it = m?.byN.get(n)
    if (!m || !it) return Promise.resolve(false)
    if (it.when === 'later' && (it.later_until ?? null) === day) return Promise.resolve(true)
    const ref = codeOf(m, n)
    const was = { when: it.when, later_until: it.later_until ?? null }
    const words = day ? `moved to Later until ${laterDay(day, m.at)}` : 'moved to Later'
    const drop = this.hold(n, { said: day ? `Later · ${laterDay(day, m.at)}` : 'Moved to Later', f: 'when', v: 'later' })
    return quickChange(this.d, {
      slug: this.d.slug(),
      commands: [{ op: 'set', ref, f: { when: 'later', later_until: day } }],
      sending: `${ref} ${words}`,
      said: `${ref} ${words}`,
      drop,
      back: { commands: () => [{ op: 'set', ref, f: was }], said: `${ref} put back`, sending: `putting ${ref} back` },
    })
  }

  /** With its subtasks, to Deleted; Undo (or Restore in Deleted) brings them back. Gone at once. */
  remove(n: number): Promise<boolean> {
    const m = this.d.model()
    if (!m || !m.byN.has(n)) return Promise.resolve(false)
    const ref = codeOf(m, n)
    return quickChange(this.d, {
      slug: this.d.slug(),
      commands: [{ op: 'idel', ref }],
      sending: `deleting ${ref}`,
      said: `Deleted ${ref}`,
      label: `${ref} deleted`,
      back: { commands: () => [{ op: 'iundel', ref }], said: `${ref} is back`, sending: `restoring ${ref}` },
    })
  }

  /** The row you acted on holds still while it is said (not the open task on the phone) -> what lets it go. */
  private hold(n: number, how: { said: string; f: string; v: unknown }): () => void {
    if (n === this.d.openTask() && !this.d.desk()) return () => {}
    this.d.ui.getState().hold(n, how, this.d.listKey())
    this.d.held()
    return () => this.d.ui.getState().dropHeld(n)
  }

  /** A message of its talk folds to one line. */
  hideMessage(n: number, id: number): Promise<boolean> {
    const m = this.d.model()
    if (!m || !m.byN.has(n)) return Promise.resolve(false)
    const ref = codeOf(m, n)
    return this.d.runner.change(this.d.slug(), { op: 'hide', ref, id, on: true }, `hiding a message on ${ref}`)
  }

  /** Every finished task the list shows, to Archive at once; Undo for 10 seconds (then Z). */
  archiveAll(ns: number[]): void {
    const m = this.d.model()
    if (!m) return
    const refs = ns.filter((n) => m.byN.has(n) && !m.byN.get(n)?.archived).map((n) => codeOf(m, n))
    const many = plural(refs.length, 'task')
    void quickChange(this.d, {
      slug: this.d.slug(),
      commands: refs.length ? [{ op: 'archive', refs, on: true }] : [],
      sending: `archiving ${many}`,
      said: `Archived ${many}`,
      ms: 10000,
      back: { commands: () => [{ op: 'archive', refs, on: false }], said: `Put back ${many}`, sending: `unarchiving ${many}` },
    })
  }

  /** Dragged before or after another: your order comes first, the priority stays; it goes under `under`, the parent the
   * list drew that row under (none: on its own). The server works out the place and saves it all at once (T913); Undo
   * puts back both its place and its parent. Nothing to change: nothing is sent or said. */
  reorder(n: number, t: number, after: boolean, under: number | null): Promise<boolean> {
    const m = this.d.model()
    const it = m?.byN.get(n)
    const to = m?.byN.get(t)
    if (!m || !it || !to) return Promise.resolve(false)
    const ranks = beside(m.tasks, it, to, after)
    const up = (it.parent ?? null) !== under ? under : undefined
    if (!ranks.size && up === undefined) return Promise.resolve(true)
    const cmd: Command = { op: 'move', ref: codeOf(m, n), to: codeOf(m, t), after, parent: under == null ? null : codeOf(m, under) }
    return this.moved(m, n, cmd, ranks, up !== undefined, `${after ? 'after' : 'before'} ${codeOf(m, t)}`)
  }

  /** A move sent, and a toast whose Undo puts back the ranks it changed (and the parent, `parented`). */
  private moved(m: ProjectModel, n: number, cmd: Command, ranks: ReadonlyMap<number, number>, parented: boolean, said: string): Promise<boolean> {
    const ref = codeOf(m, n)
    const it = m.byN.get(n)
    const back: Command = {
      op: 'move',
      ref,
      back: Object.fromEntries([...ranks.keys()].map((k) => [codeOf(m, k), m.byN.get(k)?.rank ?? null])),
      ...(parented ? { parent: it?.parent == null ? null : codeOf(m, it.parent) } : {}),
    }
    return quickChange(this.d, {
      slug: this.d.slug(),
      commands: [cmd],
      sending: `moving ${ref}`,
      said: `${ref} ${said}`,
      back: { commands: () => [back], said: `${ref} put back`, sending: `putting ${ref} back` },
    })
  }

  /** First of its priority in the agents' queue (and so in the list, T913), or back where it was. */
  doNext(n: number): Promise<boolean> {
    const m = this.d.model()
    const it = m?.byN.get(n)
    if (!m || !it) return Promise.resolve(false)
    if (it.rank != null) return this.change(n, 'rank', null)
    const ranks = first(m.tasks, m.byN, it)
    if (!ranks.size) return Promise.resolve(true)
    return this.moved(m, n, { op: 'move', ref: codeOf(m, n), first: true }, ranks, false, `first ${it.pri} in queue`)
  }
}

/** The same value (a task's tags are a new list each time it is read). */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
