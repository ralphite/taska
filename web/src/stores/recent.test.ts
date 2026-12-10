import { describe, expect, it } from 'vitest'
import { createRecentStore, type Visit } from './recent'
import type { KeyValueStore } from './storage'

const kv = (kept: unknown): KeyValueStore & { written: unknown } => {
  const k = {
    written: kept as unknown,
    get: () => null,
    set: () => {},
    getJson: <T,>() => k.written as T,
    setJson: (_: string, v: unknown) => void (k.written = v),
    keys: () => [],
  }
  return k
}
const task: Visit = { project: 'home', kind: 'tasks', n: 3, code: 'T03', title: 'Shower door' }

describe("the search's Recent", () => {
  it('drops a kept task without its number, which broke the phone\'s Home each time it opened (T936)', () => {
    const s = createRecentStore(kv([{ project: 'home', kind: 'tasks', code: 'T07', title: 'no number' }, task, { project: 'home', kind: 'docs', d: 2, code: 'D2', title: 'Plan' }]))
    expect(s.getState().list.map((v) => v.code)).toEqual(['T03', 'D2'])
  })
  it('never keeps a visit without its number', () => {
    const store = kv([])
    const s = createRecentStore(store)
    s.getState().saw({ ...task, n: undefined as unknown as number })
    s.getState().saw(task)
    expect(s.getState().list).toEqual([task])
    expect(store.written).toEqual([task])
  })
})
