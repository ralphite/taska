// T901 (Yadong r1529): what you sent counts at once, before Taska has it: the task you answered or replied on is off
// Needs you, its counts and Home's list; what Taska refused, a cancelled note and an answer to only some of the
// questions in a row are not counted.
import { describe, expect, test } from 'vitest'
import { message, task } from '../stories/fixtures'
import { needsYou } from './needStates'
import { listedWithSent, type Outgoing } from './outgoing'
import { sentPatches } from './project'
import type { Need, Task } from './types'

const out = (scope: string, f: Partial<Outgoing> = {}): Outgoing => ({ q: 'q' + scope, slug: 'p', text: 'Yes', scope, files: [], t: 1, state: 'waiting', tries: 0, ...f })
const ask = message({ id: 2, kind: 'ask', text: 'Keep the old export?', state: 'open' })
const asked = task({ n: 1, thread: [ask], wait: { id: 2, kind: 'ask', text: ask.text, by: ask.by, files: [] } })
const proposed = task({ n: 2, status: 'proposed', thread: [message({ id: 1, kind: 'propose', text: 'Add a CSV export' })] })
const byN = new Map<number, Task>([[1, asked], [2, proposed]])
const laid = (list: Outgoing[]) => {
  const m = new Map(byN)
  for (const p of sentPatches(byN, list)) m.set(p.n, { ...(m.get(p.n) as Task), ...p.f })
  return m
}

describe('in the project', () => {
  test('an answer or a reply on its way takes the task off Needs you', () => {
    expect([...byN.values()].map(needsYou)).toEqual([true, true])
    const m = laid([out('T1', { kind: 'answer' }), out('T2')])
    expect([...m.values()].map(needsYou)).toEqual([false, false])
  })
  test('still going after a failure Taska may come back from; back on the list once Taska refused it', () => {
    expect(needsYou(laid([out('T1', { state: 'failed', net: true })]).get(1) as Task)).toBe(false)
    expect(needsYou(laid([out('T1', { state: 'failed' })]).get(1) as Task)).toBe(true)
    expect(needsYou(laid([out('T1', { kind: 'cancelled' })]).get(1) as Task)).toBe(true)
    expect(needsYou(laid([out('T1', { unsent: true })]).get(1) as Task)).toBe(true)
  })
  test('an answer to another question in a row leaves the one still waiting; one naming none answers them all', () => {
    expect(needsYou(laid([out('T1', { kind: 'answer', answers: [{ msg: 9, words: 'x' }], partial: true })]).get(1) as Task)).toBe(true)
    expect(needsYou(laid([out('T1', { kind: 'answer', answers: [{ msg: 2, words: 'x' }] })]).get(1) as Task)).toBe(false)
    expect(needsYou(laid([out('T1', { kind: 'answer', answers: [{ d: 3, values: { a: 0 } }] })]).get(1) as Task)).toBe(false)
  })
})

describe("in the projects' counts and Home's list", () => {
  const need = (code: string, kind = 'ask', project = 'p'): Need => ({ project, ptitle: 'P', n: Number(code.slice(1)), code, title: code, kind, pri: 'P1', t: '' })
  const needs = [need('T1'), need('T2', 'proposed'), need('T1', 'blocked'), need('T1', 'ask', 'q')]
  const rows = [{ name: 'p', needs: 3 }, { name: 'q', needs: 1 }]
  test('the task you answered is off at once; a session waiting on you and the same code elsewhere stay', () => {
    const got = listedWithSent(rows, needs, [out('T1')])
    expect(got.needs.map((x) => `${x.project} ${x.code} ${x.kind}`)).toEqual(['p T2 proposed', 'p T1 blocked', 'q T1 ask'])
    expect(got.rows).toEqual([{ name: 'p', needs: 2 }, { name: 'q', needs: 1 }])
  })
  test('nothing on its way: the same lists', () => {
    const got = listedWithSent(rows, needs, [])
    expect(got.rows).toBe(rows)
    expect(got.needs).toBe(needs)
  })
})

test("reached Taska: Home's list keeps it off until it is asked again (QA: it came back for 17 s)", async () => {
  const { createDataStore } = await import('../stores/data')
  const need: Need = { project: 'p', ptitle: 'P', n: 1, code: 'T1', title: 'T1', kind: 'ask', pri: 'P1', t: '' }
  const d = createDataStore([{ name: 'p', title: 'P', open: 1, needs: 1 }], [need], 1)
  d.getState().takeSent(out('T1'))
  expect(d.getState().needs).toEqual([])
  expect(d.getState().projects?.[0].needs).toBe(0)
})
