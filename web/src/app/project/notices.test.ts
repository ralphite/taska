import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Need } from '../../model/types'
import { createDataStore } from '../../stores/data'
import { memoryStore } from '../../stores/storage'
import { Notices, inQuiet, type NoticesDeps } from './notices'

describe("the app's icon counts what needs you in every project (D115 #19)", () => {
  const need = (code: string): Need => ({ project: 'p', ptitle: 'P', n: 1, code, title: 't', kind: 'ask', pri: 'P2', t: '' })
  afterEach(() => vi.unstubAllGlobals())
  test('counted as what needs you changes; off in Settings, no count; where the browser cannot, nothing', () => {
    const set = vi.fn(() => Promise.resolve())
    const clear = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, setAppBadge: set, clearAppBadge: clear })
    const data = createDataStore([], [need('T1'), need('B2')])
    const n = new Notices(memoryStore(), () => {}, { data, slug: () => '', desk: () => true } as unknown as NoticesDeps)
    expect(set).toHaveBeenLastCalledWith(2)
    data.getState().setProjects([], [need('T1'), need('B2'), need('T3')], 1)
    expect(set).toHaveBeenLastCalledWith(3)
    n.setBadgeOn(false)
    expect(clear).toHaveBeenCalled()
    vi.stubGlobal('navigator', {})
    expect(Notices.badgeable()).toBe(false)
    n.stop()
  })
})

describe('what newly needs you in another project tells you (T914)', () => {
  const need = (project: string, code: string): Need => ({ project, ptitle: project.toUpperCase(), n: 1, code, title: 't', kind: 'ask', pri: 'P2', t: '' })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  test('one answered and one new there: still told, by the thing, not by the number', () => {
    vi.useFakeTimers()
    const told: string[] = []
    vi.stubGlobal('Notification', Object.assign(function (this: unknown, title: string) { told.push(title) }, { permission: 'granted' }))
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const kv = memoryStore()
    kv.setJson('taska.notifications.on', true)
    kv.setJson('taska.notifications.quiet', false)
    const data = createDataStore([], [], 0)
    const n = new Notices(kv, () => {}, { data, slug: () => 'here', desk: () => true } as unknown as NoticesDeps)
    data.getState().setProjects([{ name: 'q', title: 'Q', open: 1, needs: 1 }], [need('q', 'T1')], 1)
    data.getState().setProjects([{ name: 'q', title: 'Q', open: 1, needs: 1 }], [need('q', 'T2')], 2)
    vi.advanceTimersByTime(9000)
    expect(told).toEqual(['1 new thing needs you in Q'])
    n.stop()
  })
})

describe('quiet hours (D115 #43), kept as the server keeps a phone’s', () => {
  const at = (h: number, m = 0) => h * 60 + m
  test('over midnight', () => {
    const night = { from: '22:00', to: '08:00' }
    expect([at(23), at(7, 59), at(8), at(12)].map((t) => inQuiet(night, t))).toEqual([true, true, false, false])
  })
  test('within a day, and none when from is to', () => {
    expect([at(12, 30), at(23)].map((t) => inQuiet({ from: '12:00', to: '13:00' }, t))).toEqual([true, false])
    expect(inQuiet({ from: '10:00', to: '10:00' }, at(10))).toBe(false)
  })
})
