// T917 (D165 part 6): every one-tap change is sent and told one way. Nothing to change: nothing is sent or said. Else
// it is said at once with Undo (Z too); if Taska says no, the Undo is forgotten and the row held still lets go, so
// nothing claims it was done (the refusal itself is said by the runner). Undo puts it back the same way: said at once,
// and sent only once the change itself was saved (one Taska refused has nothing to put back).

import type { Command } from '../model/commands'
import type { ChangeRunner } from './changeRunner'
import type { Toasts } from './page/toasts'

export interface QuickDeps {
  runner: ChangeRunner
  toasts: Toasts
}

export interface QuickChange {
  slug: string
  /** what it sends; none: nothing would change */
  commands: readonly Command[]
  /** its words while it is sent, and in Not saved ("moving T3") */
  sending: string
  /** the toast ("T3 is done") */
  said: string
  /** the undo step's name, as Z and Activity say it (default: the toast) */
  label?: string
  /** how long the toast stays */
  ms?: number
  /** the row held still while it is said: let go when it is put back or Taska says no */
  drop?: () => void
  /** how it is put back; none: it has no Undo */
  back?: {
    commands: () => readonly Command[]
    said: string
    sending: string
    /** asked first: false, nothing is put back (it says why itself) */
    can?: (saved: boolean) => boolean
  }
}

/** -> true once saved (also when there was nothing to change), false when Taska said no. */
export function quickChange(d: QuickDeps, c: QuickChange): Promise<boolean> {
  if (!c.commands.length) return Promise.resolve(true)
  const job = { saved: false }
  const back = c.back
  const undo = back
    ? d.toasts.undoable(c.label ?? c.said, async () => {
        if (back.can && !back.can(job.saved)) return false
        c.drop?.()
        d.toasts.show(back.said)
        return d.runner.change(c.slug, back.commands(), back.sending, { needed: () => job.saved })
      })
    : null
  d.toasts.show(c.said, undo, c.ms ? { ms: c.ms } : {})
  const saved = d.runner.change(c.slug, c.commands, c.sending)
  void saved.then((ok) => {
    job.saved = ok
    if (!ok) {
      d.toasts.forget(undo)
      c.drop?.()
    }
  })
  return saved
}
