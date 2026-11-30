// T911 (Yadong r1530 r1534): where the line shows a dragged task would go is where it lands in the list you see. The
// list is a tree; this draws it after every drop the line can show and checks the task's row sits there.
import { describe, expect, test } from 'vitest'
import { modelOf, task } from '../../stories/fixtures'
import { NO_FILTERS } from '../../model/route'
import { dropOn, placeBeside } from '../../model/tasks'
import type { Task } from '../../model/types'
import { listBody } from './rows'

const st = { folded: new Set<number>(), subMore: new Set<number>(), needsAll: false, open: null, desk: true }
const base = [
  task({ n: 1, title: 'G1', status: 'open', when: 'now', group: true }),
  task({ n: 2, title: 'G2', status: 'open', when: 'now', group: true }),
  task({ n: 3, title: 'P', status: 'open', when: 'now', parent: 2 }),
  task({ n: 4, title: 'C1', status: 'open', when: 'now', parent: 3 }),
  task({ n: 5, title: 'C2', status: 'review', when: 'now', parent: 3 }),
  task({ n: 6, title: 'X', status: 'open', when: 'now' }),
  task({ n: 7, title: 'Y', status: 'review', when: 'now' }),
]

/** The rows the list draws, top to bottom, by task number. */
function drawn(tasks: Task[]): number[] {
  const b = listBody(modelOf(tasks), 'tasks', NO_FILTERS, st)
  return b.kind === 'rows' ? b.rows.flatMap((r) => (r.kind === 'task' || r.kind === 'needs' ? [r.it.n] : [])) : []
}

/** The tasks after a drop's changes. */
function dropped(tasks: Task[], n: number, t: number, after: boolean): Task[] {
  const m = modelOf(tasks)
  const { ranks, parent } = placeBeside(m.tasks, m.byN, n, t, after)
  const rank = new Map(ranks.map((p) => [p.n, p.rank]))
  return tasks.map((it) => ({ ...it, ...(rank.has(it.n) ? { rank: rank.get(it.n) } : {}), ...(parent && it.n === n ? { parent: parent.to } : {}) }))
}

describe('a dragged task lands where the line showed', () => {
  // every drop the line can show: before a row (the line over it) or after it (the line under it)
  const shown = drawn(base)
  const lines: { n: number; at: number; before: boolean; over: number; under: number | null }[] = []
  for (const n of shown)
    for (const [i, t] of shown.entries())
      for (const y of [0.1, 0.9]) {
        const at = dropOn(modelOf(base).byN, n, t, y, true, shown[i + 1] ?? null)
        if (!at || at.how === 'into' || at.how === 'out' || at.n == null) continue
        // where the line is: between the row over it and the row under it
        const k = shown.indexOf(at.n)
        lines.push(at.how === 'before' ? { n, at: at.n, before: true, over: shown[k - 1] ?? 0, under: at.n } : { n, at: at.n, before: false, over: at.n, under: shown[k + 1] ?? null })
      }

  test('there are drops before and after to check', () => expect(lines.length).toBeGreaterThan(10))

  // before a row: that row is the first under it (and its subtasks); after a row: that row is just over it
  test.each(lines)('T$n dropped on the line before=$before T$at', ({ n, at, before, over }) => {
    const after = dropped(base, n, at, !before)
    const rows = drawn(after)
    const i = rows.indexOf(n)
    if (before) expect(rows[i + subtree(after, n)], rows.join(' ')).toBe(at)
    else expect(rows[i - 1], rows.join(' ')).toBe(over)
  })
})

/** How many rows a task takes with its subtasks. */
function subtree(tasks: Task[], n: number): number {
  return 1 + tasks.filter((k) => k.parent === n).reduce((s, k) => s + subtree(tasks, k.n), 0)
}
