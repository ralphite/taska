// The one order of a project's work (T913), as the server has it (domain/order.py) and held to the same cases
// (ruleCases.gen.ts): where a task stands in the list, and so when agents take it.
// - Unfinished tasks fall in four groups, in this order: now and in progress, now, later and in progress, later.
// - Within a group, the tasks you placed (rank: dragged, or Do next) keep their order, and the tasks you never placed
//   go in by priority, each just before the first placed task that is less urgent (`flat`).
// - The list is a tree: a subtask stands under its parent, among its siblings in that same order (`tree`).
// - Agents take the work in progress first, then the rest as the tree lists it (`queue`).
// - A move (`moveOf`): beside another task numbers its group again; Do next puts it, and its parents, before the first
//   task of their group that is no more urgent.
// Pure.

import type { Task } from './types'
import { CLOSED } from './vocab.gen'

type Rank = (it: Task) => number | null | undefined
const own: Rank = (it) => it.rank

/** A task the list puts in order: unfinished, not merged or archived. */
export const inOrder = (it: Task) => !it.mergedInto && !it.archived && !(CLOSED as readonly string[]).includes(it.status)

/** Its group: now and in progress, now, later and in progress, later. */
export const bucket = (it: Task) => (it.when !== 'now' ? 2 : 0) + (it.status !== 'doing' ? 1 : 0)

/** Two tasks that can be put before or after each other: both in order, in one group. */
export const sameLine = (a: Task, b: Task) => inOrder(a) && inOrder(b) && bucket(a) === bucket(b)

/** The tasks in order, group by group: the placed ones by rank, the others by priority, each just before the first
 * placed task that is less urgent. */
export function flat(tasks: readonly Task[], rank: Rank = own): Task[] {
  const out: Task[] = []
  for (const b of [0, 1, 2, 3]) {
    const mine = tasks.filter((it) => bucket(it) === b)
    const placed = mine.filter((it) => rank(it) != null).sort((x, y) => (rank(x) as number) - (rank(y) as number) || x.n - y.n)
    const rest = mine.filter((it) => rank(it) == null).sort((x, y) => x.pri.localeCompare(y.pri) || x.n - y.n)
    let i = 0
    for (const r of placed) {
      while (i < rest.length && rest[i].pri.localeCompare(r.pri) < 0) out.push(rest[i++])
      out.push(r)
    }
    out.push(...rest.slice(i))
  }
  return out
}

/** The tasks as the list draws them: each under its parent (when that is among them), siblings in `flat` order. */
export function tree(tasks: readonly Task[]): Task[] {
  const order = flat(tasks)
  const there = new Set(order.map((it) => it.n))
  const kids = new Map<number | null, Task[]>()
  for (const it of order) {
    const up = it.parent != null && there.has(it.parent) ? it.parent : null
    kids.set(up, [...(kids.get(up) ?? []), it])
  }
  const out: Task[] = []
  const add = (it: Task) => {
    out.push(it)
    for (const k of kids.get(it.n) ?? []) add(k)
  }
  for (const it of kids.get(null) ?? []) add(it)
  return out
}

/** The order agents take `work` (of the project's `tasks`): in progress first, then as the list shows the tree. */
export function queue(tasks: readonly Task[], work: readonly Task[]): Task[] {
  const at = new Map(tree(tasks.filter(inOrder)).map((it, k) => [it.n, k]))
  const key = (it: Task) => at.get(it.n) ?? at.size
  return [...work].sort((a, b) => +(a.status !== 'doing') - +(b.status !== 'doing') || key(a) - key(b) || a.n - b.n)
}

/** The ranks that put `it` just before (or after) `to` in their group, numbered 0, 1, 2...: those that change. */
export function beside(tasks: readonly Task[], it: Task, to: Task, after: boolean): Map<number, number> {
  const group = flat(tasks.filter((x) => x.n !== it.n && sameLine(x, to)))
  group.splice(group.indexOf(to) + (after ? 1 : 0), 0, it)
  return new Map(group.flatMap((x, k) => (x.rank === k ? [] : [[x.n, k] as [number, number]])))
}

/** Do next: the ranks that put `it` before the first task of its group that is no more urgent, and each of its parents
 * before the first of theirs, so the list and the agents reach it first among its priority. Mostly only their own ranks
 * change; one less urgent than tasks never placed before that spot numbers its group again. */
export function first(tasks: readonly Task[], byN: ReadonlyMap<number, Task>, it: Task): Map<number, number> {
  const chain: Task[] = []
  for (let up: Task | undefined = it; up && !chain.includes(up); up = up.parent != null ? byN.get(up.parent) : undefined) chain.unshift(up)
  const ranks = new Map<number, number>()
  const rank: Rank = (x) => (ranks.has(x.n) ? ranks.get(x.n) : x.rank)
  for (const x of chain) {
    if (!inOrder(x)) continue
    const group = flat(
      tasks.filter((y) => y.n !== x.n && sameLine(y, x)),
      rank,
    )
    let j = group.findIndex((y) => y.pri >= it.pri)
    if (j < 0) j = group.length
    if (flat([...group, x], rank).indexOf(x) === j) continue // first already
    const a = group
      .slice(0, j)
      .reverse()
      .map(rank)
      .find((r) => r != null)
    const b = group
      .slice(j)
      .map(rank)
      .find((r) => r != null)
    ranks.set(x.n, a != null && b != null ? (a + b) / 2 : a != null ? a + 1 : b != null ? b - 1 : 0)
    if (flat([...group, x], rank).indexOf(x) !== j) {
      group.splice(j, 0, x) // less urgent than tasks never placed there: the group is numbered
      group.forEach((y, k) => ranks.set(y.n, k))
    }
  }
  return new Map([...ranks].filter(([n, r]) => byN.get(n)?.rank !== r))
}
