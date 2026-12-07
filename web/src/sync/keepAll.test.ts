// T899 (Yadong r1553, D158): every project's copy is kept in this browser, so switching to one not opened here draws
// at once. In the background, one at a time, each asks Taska only what changed since the copy kept.

import { describe, expect, it, vi } from 'vitest'
import type { ServerCopy } from '../model/project'
import type { ViewAnswer } from '../model/types'
import type { CopyCache, Kept } from './cache'
import { EVERY, KeepAll } from './keepAll'

const answer = (cursor: string) => ({ cursor, full: true, tasks: [], inputs: [], docs: cursor === 'c-new' ? [{ d: 7, t1: 'v2', size: 900000 }, { d: 8, t1: 'v1', md: 'small' }] : [], voices: [] }) as unknown as ViewAnswer

function setup(kept: Record<string, string>, fail: string[] = []) {
  const put = new Map<string, ServerCopy>()
  const asked: [string, string | null][] = []
  const texts: string[] = []
  let now = 1_000_000
  const cache: CopyCache = {
    get: async (s) => (kept[s] ? ({ copy: { cursor: kept[s] } as ServerCopy, draw: true } as Kept) : null),
    put: (s, c) => void put.set(s, c),
    forget: async () => {},
  }
  const api = {
    view: async (s: string, cursor: string | null) => {
      asked.push([s, cursor])
      if (fail.includes(s)) throw new Error('unreachable')
      return answer(`${s}-new`)
    },
    docText: async (s: string, d: number, t1: string) => {
      texts.push(`${s} D${d} ${t1}`)
      return ''
    },
  }
  const k = new KeepAll({ api, cache, slugs: () => ['a', 'b', 'c'], shown: () => 'b', now: () => now })
  return { k, put, asked, texts, later: (ms: number) => (now += ms) }
}

describe('keeping every project', () => {
  it('asks for each project but the open one, from the copy kept, and keeps what comes', async () => {
    vi.useFakeTimers()
    const { k, put, asked, texts } = setup({ a: 'a-old' })
    await k.round()
    expect(asked).toEqual([['a', 'a-old'], ['c', null]])
    expect([...put.keys()]).toEqual(['a', 'c'])
    expect(put.get('c')?.cursor).toBe('c-new')
    expect(texts).toEqual(['c D7 v2']) // a big web page's text too; the others are in the copy
    k.stop()
    vi.useRealTimers()
  })

  it('runs again only a while later; a project that does not come stops the round and the next chance goes on', async () => {
    vi.useFakeTimers()
    const ok = setup({})
    await ok.k.round()
    await ok.k.round()
    expect(ok.asked.length).toBe(2)
    ok.later(EVERY)
    await ok.k.round()
    expect(ok.asked.length).toBe(4)
    ok.k.stop()

    const off = setup({}, ['a'])
    await off.k.round()
    expect(off.asked).toEqual([['a', null]])
    await off.k.round()
    expect(off.asked.length).toBe(2)
    off.k.stop()
    vi.useRealTimers()
  })
})
