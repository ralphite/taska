// The page's pure rules: the copy of the server's data, the address, what needs you, the queue's order, which tasks a
// list shows.

import { describe, expect, it as test } from 'vitest'
import { input, task, message, modelOf, projectFacts } from '../stories/fixtures'
import { queueHead } from './tasks'
import { flat } from './order'
import { needsYou } from './needStates'
import { merge, patched, project } from './project'
import { inputOf, inputPath, NO_FILTERS, parseRoute, projectPath } from './route'
import type { ViewAnswer } from './types'
import { visible } from './visible'
import { becameOf, madeFrom } from './became'
import { actsIn } from './inputStates'

const answer = (a: Partial<ViewAnswer>): ViewAnswer => ({ cursor: 'c1', full: false, tasks: [], inputs: [], docs: [], project: projectFacts(), server: { page: '', update: false, dev: false }, ...a })

describe("the copy of the server's data", () => {
  test('a full answer replaces it, a delta changes and removes, a same answer keeps it', () => {
    const full = merge(null, answer({ full: true, tasks: [task({ n: 1 }), task({ n: 2 })] }), 1)
    expect([...full.tasks.keys()]).toEqual([1, 2])
    const delta = merge(full, answer({ cursor: 'c2', tasks: [task({ n: 2, title: 'New title' })], removed: { tasks: [1], inputs: [], docs: [] } }), 2)
    expect([...delta.tasks.keys()]).toEqual([2])
    expect(delta.tasks.get(2)?.title).toBe('New title')
    const same = merge(delta, { cursor: 'c3', same: true, server: { page: '', update: false, dev: false } }, 3)
    expect(same.tasks).toBe(delta.tasks)
    expect([same.cursor, same.at]).toEqual(['c3', 3])
  })

  test('a question on a closed task is history', () => {
    const c = merge(null, answer({ full: true, tasks: [task({ n: 1, status: 'done', wait: { id: 1, kind: 'ask', text: '?', by: 'codex', files: [] } })] }), 1)
    expect(c.tasks.get(1)?.wait).toBeNull()
  })

  test('a closed task asks nothing; your pending change shows over the copy', () => {
    expect(patched(task({ n: 1, status: 'open', wait: { id: 1, kind: 'ask', text: '?', by: 'codex', files: [] } }), { status: 'done' }).wait).toBe(null)
    const c = merge(null, answer({ full: true, tasks: [task({ n: 1 })] }), 1)
    expect(project(c, [{ n: 1, f: { status: 'done' } }]).byN.get(1)?.status).toBe('done')
  })
})

describe('the address', () => {
  test("places and the list's settings read back the way they were written", () => {
    const list = { ...NO_FILTERS, tag: 'bug', status: 'wait' }
    for (const place of [{ kind: 'tab' }, { kind: 'task', ref: 'F12' }, { kind: 'doc', d: 3 }, { kind: 'new' }] as const) {
      const path = projectPath('taska', 'tasks', place, list)
      const [p, s] = path.split('?')
      const r = parseRoute(p, s ? '?' + s : '')
      expect(r).toMatchObject({ page: 'project', slug: 'taska', place, list })
    }
  })

  test("an input's address names it, and no words ride along (r1092, T689 #2)", () => {
    expect(inputPath('my shop', 'r8')).toBe('/p/my%20shop/inputs#r8')
    expect(inputOf('/p/my%20shop/inputs#r8')).toBe('r8')
    expect(inputOf('/p/shop/inputs')).toBeNull()
    expect(inputOf('/p/shop/#r8')).toBeNull()
    expect(parseRoute('/p/shop/inputs', '?q=export')).toMatchObject({ list: NO_FILTERS })
  })

  test('an old link with the task after # opens it', () => {
    expect(parseRoute('/p/taska/', '', '#B03')).toMatchObject({ place: { kind: 'task', ref: 'B03' } })
  })
})

describe('what needs you and the queue', () => {
  test('a question, or a proposal you have not answered, needs you; finished and archived work does not', () => {
    expect(needsYou(task({ n: 1, wait: { id: 1, kind: 'ask', text: '?', by: 'codex', files: [] } }))).toBe(true)
    expect(needsYou(task({ n: 1, status: 'proposed' }))).toBe(true)
    expect(needsYou(task({ n: 1, status: 'proposed', talked: true }))).toBe(false)
    expect(needsYou(task({ n: 1, status: 'proposed', archived: true }))).toBe(false)
    expect(needsYou(task({ n: 1, status: 'done' }))).toBe(false)
  })

  test('in progress first, then the order you set, then priority; Later last', () => {
    const tasks = [
      task({ n: 1, pri: 'P2' }),
      task({ n: 2, pri: 'P1' }),
      task({ n: 3, pri: 'P2', status: 'doing' }),
      task({ n: 4, pri: 'P0', when: 'later' }),
      task({ n: 5, pri: 'P3', rank: 1 }),
    ]
    expect(flat(tasks).map((x) => x.n)).toEqual([3, 2, 1, 5, 4])
    expect(queueHead(tasks)).toBe(2)
  })
})

describe('which tasks a list shows', () => {
  const tasks = [
    task({ n: 1, title: 'Export ignores the filter' }),
    task({ n: 2, status: 'done', title: 'Sort by priority' }),
    task({ n: 3, when: 'later', title: 'Commit in English' }),
    task({ n: 4, archived: true, title: 'Old export' }),
    task({ n: 5, title: 'Talk', thread: [message({ id: 1, text: 'the CSV export keeps every row' })] }),
  ]
  const ns = (tab: Parameters<typeof visible>[1], list: Partial<typeof NO_FILTERS>) => visible(tasks, tab, { ...NO_FILTERS, ...list }).map((x) => x.n)

  test('Tasks shows open work now; the archive has its own tab; the rules are a document, no tasks (T693, r1118)', () => {
    expect(ns('tasks', {})).toEqual([1, 5])
    expect(ns('tasks', { status: 'done' })).toEqual([2])
    expect(ns('tasks', { status: 'open' })).toEqual([1, 5])
    expect(ns('archive', {})).toEqual([4])
    expect(ns('rules', {})).toEqual([])
  })
})

describe('a recording cancelled with Esc, kept in the inputs (T627)', () => {
  const organizer = { on: true, busy: [] as string[] }
  const kept = { t: '', by: 'you', text: 'Keep the columns too', scope: null, files: [], acked: false, touched: [], org: null, seq: 1, v: 0, id: 'r4', kind: 'cancelled' as const }

  test("it stands as cancelled, is no one's work, and can be sent", () => {
    const m = project({ cursor: '', tasks: new Map(), inputs: new Map([[kept.id, kept]]), docs: new Map(), voices: new Map(), facts: projectFacts({ organizer: { ...organizer, model: '' } }), server: { page: '', update: false, dev: false }, at: 0 })
    expect(becameOf(kept, m, (s) => s)).toEqual({ k: 'cancelled' })
    expect(actsIn(becameOf(kept, m, (s) => s), 'sheet', { others: false })).toEqual(['send'])
    expect(becameOf({ ...kept, moved: { to: 'other', as: 'r1' } }, m, (s) => s).k).toBe('moved')
  })

  test('Send shows it sent at once: an ordinary new input, waiting for the organizer', () => {
    const copy = { cursor: '', tasks: new Map(), inputs: new Map([[kept.id, kept]]), docs: new Map(), voices: new Map(), facts: projectFacts(), server: { page: '', update: false, dev: false }, at: 0 }
    const sent = project(copy, [], 0, [{ id: kept.id, f: { kind: undefined } }]).byId.get(kept.id)!
    const b = becameOf(sent, project({ ...copy, facts: projectFacts({ organizer: { ...organizer, model: '' } }) }), (s) => s)
    expect(b).toEqual({ k: 'organizing' })
    expect(actsIn(b, 'sheet', { others: true })).toEqual([])
  })

  test('T684: an input the organizer has not finished reads Organizing whether it is on it, next or trying again', () => {
    const copy = { cursor: '', tasks: new Map(), inputs: new Map([[kept.id, kept]]), docs: new Map(), voices: new Map(), facts: projectFacts(), server: { page: '', update: false, dev: false }, at: 0 }
    const sent = project(copy, [], 0, [{ id: kept.id, f: { kind: undefined } }]).byId.get(kept.id)!
    for (const busy of [[sent.id], ['r999'], []])
      expect(becameOf(sent, project({ ...copy, facts: projectFacts({ organizer: { model: '', ...organizer, busy } }) }), (s) => s)).toEqual({ k: 'organizing' })
  })
})

describe('what became of an input, in one set of words (T629)', () => {
  const m = modelOf([task({ n: 14, tags: ['bug'] }), task({ n: 12 }), task({ n: 7 })], [], { organizer: { on: true, model: '', busy: [] } })
  const org = (msg: string, f = {}) => ({ ok: true, msg, t: '', keep: false, changed: true, undone: false, ...f })
  const of = (f: Parameters<typeof input>[0]) => becameOf(input(f), m, (s) => (s === 'mobile-app' ? 'Mobile app' : s))

  test("the organizer's note says what was done to each task, and what else it says stays as a note", () => {
    const b = of({ id: 'r1', acked: true, touched: [14, 12, 7], org: org('Created T014; added to T012 and T007 · asked about the sort') })
    expect(b).toMatchObject({ k: 'filed', note: 'asked about the sort' })
    expect(b.k === 'filed' && b.tasks.map((x) => [x.task.code, x.did])).toEqual([['T014', 'Created'], ['T012', 'Added to'], ['T007', 'Added to']])
  })

  test('where one stands when no task came of it', () => {
    expect(of({ id: 'r2', org: org('B99 is not in this project', { ok: false }) })).toEqual({ k: 'failed', why: 'B99 is not in this project', raw: 'B99 is not in this project', retry: true })
    // the service's own words in plain ones; Taska's own reason as it is
    expect(of({ id: 'r2', org: org('Gemini HTTP 503: overloaded', { ok: false }) })).toMatchObject({ k: 'failed', why: 'busy' })
    // its key refused: where to fix it, and Retry once it is fixed (nothing asks again by itself)
    expect(of({ id: 'r2', org: org('Gemini HTTP 401: API key not valid', { ok: false }) })).toMatchObject({ k: 'failed', why: 'Gemini key not accepted · check GEMINI_API_KEY on the server', retry: true })
    expect(of({ id: 'r2', org: org('T500 is not in this project', { ok: false }) })).toMatchObject({ k: 'failed', why: 'T500 is not in this project' })
    expect(of({ id: 'r3', org: org('Left for your agent', { keep: true }) })).toEqual({ k: 'agent' })
    expect(of({ id: 'r4', acked: true, org: org('Left for your agent', { keep: true }) })).toEqual({ k: 'handled' })
    expect(of({ id: 'r5', acked: true, org: org('Nothing to file: a thank-you') })).toEqual({ k: 'note', text: 'Nothing to file: a thank-you' })
    expect(of({ id: 'r6', acked: true, kind: 'answer', scope: 7 })).toMatchObject({ k: 'answer', task: { code: 'T007' } })
    expect(of({ id: 'r7', acked: true, moved: { to: 'mobile-app', as: 'r4' } })).toEqual({ k: 'moved', to: 'Mobile app', as: '#4', href: '/p/mobile-app/' })
  })
  test('T714 #10594: an input said in T012 that made T014 and T007 shows "Created" for those two, not for T012 or an older task', () => {
    const said = '2026-10-23T14:30:00-07:00'
    const later = '2026-10-23T14:31:00-07:00'
    const made = modelOf([
      task({ n: 12, srcs: ['r1'], t0: '2026-10-22T09:00:00-07:00' }),
      task({ n: 14, tags: ['bug'], srcs: ['r1'], t0: later }),
      task({ n: 7, srcs: ['r1'], t0: later }),
      task({ n: 9, srcs: ['r1'], t0: '2026-10-22T09:00:00-07:00' }), // made before, by an agent: only added to
      task({ n: 3, srcs: ['r0', 'r1'], t0: later }), // made from another input
    ])
    const r = input({ id: 'r1', t: said, scope: 12, touched: [12, 14, 9, 3, 7] })
    expect(madeFrom(r, made).map((x) => x.code)).toEqual(['T014', 'T007'])
    expect(madeFrom({ ...r, touched: [12] }, made)).toEqual([])
  })
})

describe('the agents\' queue, as /next hands out work (T728 #4)', () => {
  test('a proposal you replied on, or work in review, is not queued; a task with an open subtask waits for it', () => {
    const tasks = [
      task({ n: 1, status: 'proposed', pri: 'P0' }),
      task({ n: 2, status: 'review', pri: 'P0' }),
      task({ n: 3, pri: 'P1' }),
      task({ n: 4, pri: 'P2', parent: 3 }),
    ]
    expect(queueHead(tasks)).toBe(4)
  })
})
