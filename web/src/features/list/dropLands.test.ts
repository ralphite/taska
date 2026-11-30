// T911, T913 (Yadong r1530 r1534): where the line shows a dragged task would go is where it lands in the list you see.
// The list is a tree; this draws it, drops each task on every line it can show, sends what the page sends (a move,
// shown as the server will make it: model/optimistic), draws it again and checks the task's row sits on that line: in
// the whole list, and in one filtered by a tag that hides a parent.
import { describe, expect, test } from 'vitest'
import { modelOf, task } from '../../stories/fixtures'
import { NO_FILTERS, type ListQuery } from '../../model/route'
import { codeOf } from '../../model/project'
import { preview } from '../../model/optimistic'
import { dropOn } from '../../model/tasks'
import type { Task } from '../../model/types'
import { drawnParent, listBody, type Row } from './rows'

const st = { folded: new Set<number>(), subMore: new Set<number>(), needsAll: false, open: null, desk: true }
const base = [
  task({ n: 1, title: 'G1', status: 'open', when: 'now', group: true }),
  task({ n: 2, title: 'G2', status: 'open', when: 'now', group: true }),
  task({ n: 3, title: 'P', status: 'open', when: 'now', parent: 2 }),
  task({ n: 4, title: 'C1', status: 'open', when: 'now', parent: 3, tags: ['ui'] }),
  task({ n: 5, title: 'C2', status: 'review', when: 'now', parent: 3, tags: ['ui'] }),
  task({ n: 6, title: 'X', status: 'open', when: 'now', tags: ['ui'] }),
  task({ n: 7, title: 'Y', status: 'review', when: 'now' }),
]

/** The rows the list draws. */
function rowsOf(tasks: Task[], list: ListQuery): Row[] {
  const b = listBody(modelOf(tasks), 'tasks', list, st)
  return b.kind === 'rows' ? b.rows : []
}

/** The rows the list draws, top to bottom, by task number. */
const drawn = (tasks: Task[], list: ListQuery) => rowsOf(tasks, list).flatMap((r) => (r.kind === 'task' || r.kind === 'needs' ? [r.it.n] : []))

/** The tasks after task `n` is dropped on row `t` at `y`, as the page sends it (app/tasks/taskDrag, taskActions). */
function dropped(tasks: Task[], list: ListQuery, n: number, t: number, y: number, below: number | null): Task[] {
  const m = modelOf(tasks)
  const on = dropOn(m.byN, n, t, y, true, below)
  if (!on || on.n == null) return tasks
  const under = on.n === t ? drawnParent(rowsOf(tasks, list), t) : t
  const cmd = { op: 'move', ref: codeOf(m, n), to: codeOf(m, on.n), after: on.how === 'after', parent: under == null ? null : codeOf(m, under) } as const
  const f = new Map<number, Partial<Task>>()
  for (const p of preview(m, [cmd], 0).patches) f.set(p.n, { ...f.get(p.n), ...p.f })
  return tasks.map((it) => ({ ...it, ...f.get(it.n) }))
}

describe.each([
  ['the whole list', NO_FILTERS],
  ['a list filtered by a tag, a parent hidden', { ...NO_FILTERS, tag: 'ui' }],
])('a dragged task lands where the line showed: %s', (_, list) => {
  // every drop the line can show: before a row (the line over it) or after it (the line under it)
  const shown = drawn(base, list)
  const lines: { n: number; at: number; t: number; y: number; before: boolean; over: number }[] = []
  for (const n of shown)
    for (const [i, t] of shown.entries())
      for (const y of [0.1, 0.9]) {
        const at = dropOn(modelOf(base).byN, n, t, y, true, shown[i + 1] ?? null)
        if (!at || at.how === 'into' || at.how === 'out' || at.n == null) continue
        const k = shown.indexOf(at.n)
        lines.push({ n, at: at.n, t, y, before: at.how === 'before', over: at.how === 'before' ? (shown[k - 1] ?? 0) : at.n })
      }

  test('there are drops before and after to check', () => expect(lines.length).toBeGreaterThan(4))

  // before a row: that row is the first under it (and its subtasks); after a row: that row is just over it
  test.each(lines)('T$n dropped on the line before=$before T$at', ({ n, at, t, y, before, over }) => {
    const after = dropped(base, list, n, t, y, shown[shown.indexOf(t) + 1] ?? null)
    const rows = drawn(after, list)
    const i = rows.indexOf(n)
    if (before) expect(rows[i + subtree(after, list, n)], rows.join(' ')).toBe(at)
    else expect(rows[i - 1], rows.join(' ')).toBe(over)
    // under what the list draws it under: never under a parent the list hides (T913)
    expect(after.find((it) => it.n === n)?.parent ?? null).toBe(drawnParent(rowsOf(after, list), n))
  })
})

/** How many rows a task takes with its subtasks, as the list draws them. */
function subtree(tasks: Task[], list: ListQuery, n: number): number {
  const rows = rowsOf(tasks, list)
  const i = rows.findIndex((r) => (r.kind === 'task' || r.kind === 'needs') && r.it.n === n)
  const d = (rows[i] as { depth: number }).depth
  let k = i + 1
  while (k < rows.length && (rows[k] as { depth?: number }).depth !== undefined && ((rows[k] as { depth: number }).depth > d)) k++
  return k - i
}
