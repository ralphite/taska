// Several rows picked on the desktop: Cmd-click picks one more (or lets it go), Shift-click every row from the last one
// picked; the open task counts as picked when you start. The bar over the list changes them all at once, with Undo.

import { codeOf, type ProjectModel } from '../../model/project'
import { field, type Command } from '../../model/commands'
import { plural } from '../../model/words'
import type { UiStore } from '../../stores/ui'
import type { ChangeRunner } from '../changeRunner'
import type { ListOrder } from './listOrder'
import type { Toasts } from '../page/toasts'
import { quickChange } from '../quickChange'

export interface SelectionDeps {
  ui: UiStore
  order: ListOrder
  runner: ChangeRunner
  toasts: Toasts
  slug(): string
  model(): ProjectModel | null
  /** the task open now */
  open(): number | null
}

export class Selection {
  private readonly d: SelectionDeps
  private from: number | null = null
  constructor(d: SelectionDeps) {
    this.d = d
  }

  pick(n: number, range: boolean): void {
    const rows = this.d.order.rows()
    const sel = new Set(this.d.ui.getState().selected)
    const open = this.d.open()
    if (!sel.size && open != null && rows.includes(open)) {
      sel.add(open)
      this.from = open
    }
    const a = rows.indexOf(this.from ?? -1)
    const b = rows.indexOf(n)
    if (range && a >= 0 && b >= 0) for (const k of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) sel.add(k)
    else if (sel.has(n)) sel.delete(n)
    else sel.add(n)
    this.from = n
    this.d.ui.getState().setSelected(sel)
  }

  clear(): void {
    this.from = null
    this.d.ui.getState().setSelected(new Set())
  }

  /** Every picked row given `f` = `v` ("3 tasks are done"), with Undo; nothing to change, nothing said (T917). */
  set(f: string, v: unknown, said: string): void {
    const m = this.d.model()
    const ns = [...this.d.ui.getState().selected].filter((n) => m?.byN.has(n) && (m.byN.get(n) as unknown as Record<string, unknown>)[f] !== v)
    this.clear()
    if (!m) return
    const before = new Map(ns.map((n) => [n, (m.byN.get(n) as unknown as Record<string, unknown>)[f]]))
    const all = (to: (n: number) => unknown) => ns.map((n): Command => ({ op: 'set', ref: codeOf(m, n), f: field(f, to(n)) }))
    const many = plural(ns.length, 'task')
    void quickChange(this.d, {
      slug: this.d.slug(),
      commands: all(() => v),
      sending: `changing ${many}`,
      said: `${many} ${said}`,
      back: { commands: () => all((n) => before.get(n)), said: `Put back ${many}`, sending: `changing ${many}` },
    })
  }
}
