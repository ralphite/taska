// T914 (Yadong r1534): what needs you is one list. Needs you shows it; its button, the sidebar, the tab's title, Home
// and the notifications count it from that list, so they never disagree (before, a session waiting on you showed 2 in
// the sidebar, 1 on the button and one row; an answer finishing a row of questions was off the project but not Home).
import { describe, expect, test } from 'vitest'
import { message, modelOf, task, T } from '../../stories/fixtures'
import { NO_FILTERS } from '../../model/route'
import { needsCount } from '../../model/rules'
import { listedWithSent, type Outgoing } from '../../model/outgoing'
import { leavesOpen, sentPatches } from '../../model/project'
import { needsYou } from '../../model/needStates'
import type { AgentSeen, Need, Task } from '../../model/types'
import { listBody, viewChips } from './rows'

const st = { folded: new Set<number>(), subMore: new Set<number>(), needsAll: false, open: null, desk: false }
const at = Date.parse(T)
const ask = (id: number, text: string) => message({ id, kind: 'ask', text, state: 'open' })
const asked = (n: number, ...qs: ReturnType<typeof ask>[]) => {
  const w = qs[qs.length - 1]
  return task({ n, thread: qs, wait: { id: w.id, kind: 'ask', text: w.text, by: w.by, files: [] } })
}

describe('a project counts what it lists', () => {
  const waits = (on: number, ago: number) => ({ session: `S${on}`, waitingFor: 'approve Bash', since: at - ago, on })
  const agents: AgentSeen[] = [{ name: 'claude-code', t: at, waiting: false, blocked: [waits(2, 240_000), waits(3, 240_000), waits(3, 200_000), waits(4, 30_000), waits(5, 240_000)] }]
  const m = modelOf(
    [
      asked(1, ask(1, 'Keep the old export?')),
      task({ n: 2, status: 'doing', title: 'A session waits on you here' }),
      { ...asked(3, ask(2, 'Which colour?')), status: 'doing' },
      task({ n: 4, status: 'doing', title: 'Waited 30 s: not yet' }),
      task({ n: 5, status: 'doing', archived: true, title: 'Archived' }),
    ],
    [],
    { agents },
  )
  test('a task waiting on you, or with a session waiting on you a minute, is one row; the counts are its rows', () => {
    const b = listBody(m, 'tasks', { ...NO_FILTERS, status: 'wait' }, st)
    const listed = b.kind === 'rows' ? b.rows.flatMap((r) => (r.kind === 'task' || r.kind === 'needs' ? [r.it.n] : [])) : []
    expect(listed.sort()).toEqual([1, 2, 3])
    expect(needsCount(m)).toBe(3)
    expect(viewChips(m, 'tasks', NO_FILTERS).find((c) => c.value === 'wait')?.count).toBe(3)
  })
})

describe('answering the last open question of a row takes it off the project and Home alike', () => {
  const it = asked(1, ask(2, 'Which colour?'), ask(3, 'Which font?'))
  const out = (q: string, f: Partial<Outgoing>): Outgoing => ({ q, slug: 'p', text: '', scope: 'T1', kind: 'answer', files: [], t: 1, state: 'waiting', tries: 0, ...f })
  const first = out('a', { answers: [{ msg: 2, words: 'Red' }], ...(leavesOpen(it, [{ msg: 2 }], []) ? { partial: true } : {}) })
  const second = out('b', { answers: [{ msg: 3, words: 'Serif' }], ...(leavesOpen(it, [{ msg: 3 }], [first]) ? { partial: true } : {}) })
  const need: Need = { project: 'p', ptitle: 'P', n: 1, code: 'T1', title: 'T1', kind: 'ask', pri: 'P1', t: '' }
  const onProject = (sent: Outgoing[]) => {
    const p = sentPatches(new Map([[1, it]]), sent)[0]
    return needsYou({ ...it, ...(p?.f ?? {}) } as Task)
  }
  const onHome = (sent: Outgoing[]) => listedWithSent([{ name: 'p', needs: 1 }], [need], sent).needs.length > 0
  test('one of two answered: both still list it', () => {
    expect(first.partial).toBe(true)
    expect([onProject([first]), onHome([first])]).toEqual([true, true])
  })
  test('both answered, one after the other: both drop it', () => {
    expect(second.partial).toBeUndefined()
    expect([onProject([first, second]), onHome([first, second])]).toEqual([false, false])
  })
})
