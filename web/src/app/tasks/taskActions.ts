// One-tap changes to a task (a row's pill or quick action, a swipe, a key, the task's buttons): they show at once
// and are saved behind you, a toast says what happened and offers Undo (which puts the old value back; Z does the
// same), and the row you acted on holds still so the next row never slides under a second click.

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
    if (!m || !it || it[f] === v) return Promise.resolve(!!it)
    const slug = this.d.slug()
    const before = it[f]
    const ref = codeOf(m, n)
    const job = { saved: false, undone: false }
    // deciding on a proposal or finished work keeps what you chose on the task
    const dec = f === 'status' ? decision(it, String(v)) : null
    const words =
      opts.said ||
      saidOf(m, f, v, before)
    const undo = this.d.toasts.undoable(`${ref} ${words}`, async () => {
      const now = this.d.model()?.byN.get(n) as (Task & Record<string, unknown>) | undefined
      if (job.saved && now && JSON.stringify(now[f]) !== JSON.stringify(v)) {
        this.d.toasts.show(`${ref} changed since: nothing put back`)
        return false
      }
      job.undone = true
      this.d.ui.getState().dropHeld(n)
      this.d.toasts.show(`${ref} put back`)
      const seq = this.d.undoSeq(n, f)
      const back: Command = seq ? { op: 'revert', seq } : { op: 'set', ref, f: field(f, before) }
      // a change that never reached the server has nothing to put back there
      return this.d.runner.change(slug, back, `putting ${ref} back`, { needed: () => job.saved })
    })
    if (n !== this.d.openTask() || this.d.desk()) {
      // a decision is said as on its card: Approved, Accepted, Declined, Sent back (D115 #8)
      const said = dec?.decided ? decidedWord(dec.decided) : heldWord(f, v, words)
      this.d.ui.getState().hold(n, { said, f, v }, this.d.listKey())
      this.d.held()
    }
    const left = f === 'status' && v === 'done' ? (m.kids.get(n) || []).filter((k) => !closed(k.status)).length : 0
    const noted = f === 'status' && this.d.noteWith(n)
    this.d.toasts.show(
      `${ref} ${words}${noted ? ', with your note' : ''}${left ? ` · ${plural(left, 'subtask')} still open` : ''}`,
      undo,
    )
    const saved = this.d.runner.change(slug, { op: 'set', ref, f: field(f, v) }, `${ref} ${words}`)
    void saved.then((ok) => {
      job.saved = ok
      if (!ok) {
        this.d.toasts.forget(undo)
        this.d.ui.getState().dropHeld(n)
      }
    })
    return saved
  }

  /** Later until a day, or Later with no day (`day` null) (D115 #21): one change, held and told as the others; Undo
   * puts back both when it was and its day. The server sends the subtasks Later with it. */
  later(n: number, day: string | null): Promise<boolean> {
    const m = this.d.model()
    const it = m?.byN.get(n)
    if (!m || !it) return Promise.resolve(false)
    if (it.when === 'later' && (it.later_until ?? null) === day) return Promise.resolve(true)
    const slug = this.d.slug()
    const ref = codeOf(m, n)
    const was = { when: it.when, later_until: it.later_until ?? null }
    const f = { when: 'later' as const, later_until: day }
    const words = day ? `moved to Later until ${laterDay(day, m.at)}` : 'moved to Later'
    const job = { saved: false }
    const undo = this.d.toasts.undoable(`${ref} ${words}`, async () => {
      this.d.ui.getState().dropHeld(n)
      this.d.toasts.show(`${ref} put back`)
      return this.d.runner.change(slug, { op: 'set', ref, f: was }, `putting ${ref} back`, { needed: () => job.saved })
    })
    if (n !== this.d.openTask() || this.d.desk()) {
      this.d.ui.getState().hold(n, { said: day ? `Later · ${laterDay(day, m.at)}` : 'Moved to Later', f: 'when', v: 'later' }, this.d.listKey())
      this.d.held()
    }
    this.d.toasts.show(`${ref} ${words}`, undo)
    const saved = this.d.runner.change(slug, { op: 'set', ref, f }, `${ref} ${words}`)
    void saved.then((ok) => {
      job.saved = ok
      if (!ok) {
        this.d.toasts.forget(undo)
        this.d.ui.getState().dropHeld(n)
      }
    })
    return saved
  }

  /** With its subtasks, to Deleted; Undo (or Restore in Deleted) brings them back. Gone at once. */
  remove(n: number): Promise<boolean> {
    const m = this.d.model()
    if (!m || !m.byN.has(n)) return Promise.resolve(false)
    const slug = this.d.slug()
    const ref = codeOf(m, n)
    const saved = this.d.runner.change(slug, { op: 'idel', ref }, `deleting ${ref}`)
    const undo = this.d.toasts.undoable(`${ref} deleted`, async () => {
      const ok = await this.d.runner.change(slug, { op: 'iundel', ref }, `restoring ${ref}`)
      if (ok) this.d.toasts.show(`${ref} is back`)
      return ok
    })
    this.d.toasts.show(`Deleted ${ref}`, undo)
    return saved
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
    if (!m || !ns.length) return
    const put = (on: boolean) => this.d.runner.change(this.d.slug(), { op: 'archive', refs: ns.map((n) => codeOf(m, n)), on }, on ? `archiving ${plural(ns.length, 'task')}` : `unarchiving ${plural(ns.length, 'task')}`)
    void put(true)
    this.d.toasts.show(
      `Archived ${plural(ns.length, 'task')}`,
      async () => {
        this.d.toasts.show(`Put back ${plural(ns.length, 'task')}`)
        return put(false)
      },
      { ms: 10000 },
    )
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
    this.d.toasts.show(`${ref} ${said}`, async () => {
      this.d.toasts.show(`${ref} put back`)
      return this.d.runner.change(this.d.slug(), back, `putting ${ref} back`)
    })
    return this.d.runner.change(this.d.slug(), cmd, `moving ${ref}`)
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
