import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStore } from '../../stores/storage'
import { draftKey } from '../../model/draftTarget'
import { Voice, type VoiceDeps } from './voice'

// T891: the Home Screen app's microphone, refused after Taska came back from the background, stays refused until the
// page loads again (WebKit bug 319706): refused there, the page loads again and the note starts again.

const refused = () => Object.assign(new Error('The request is not allowed'), { name: 'NotAllowedError' })
const KEY = draftKey({ kind: 'new' })

function voice(home: boolean, session = memoryStore(), open = vi.fn().mockRejectedValue(refused())) {
  const reload = vi.fn()
  const show = vi.fn()
  const start = vi.fn()
  const d = {
    api: { pageLog: vi.fn().mockResolvedValue(undefined) },
    mic: { open, done: vi.fn() },
    store: { getState: () => ({ rec: null, start, stop: vi.fn(), tick: vi.fn() }) },
    toasts: { show },
    fields: { get: () => null, focus: vi.fn() },
    desk: () => false,
    session,
    homeScreen: () => home,
    reload,
  } as unknown as VoiceDeps
  return { v: new Voice(d), reload, show, open, session }
}

describe('a refused microphone in the Home Screen app (T891)', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } })
    vi.stubGlobal('MediaRecorder', class {})
  })
  afterEach(() => vi.unstubAllGlobals())

  it('loads the page again, and the note starts again where it was asked for', async () => {
    const a = voice(true)
    await a.v.start('taska', KEY, 'T63', 'main')
    expect(a.reload).toHaveBeenCalledTimes(1)
    expect(a.show).not.toHaveBeenCalled()

    // the page loaded again: the same tab's store, a new page
    const b = voice(true, a.session)
    b.v.recordAgain()
    await vi.waitFor(() => expect(b.open).toHaveBeenCalledTimes(1))
    // refused again so soon: it says the microphone is not allowed, and does not load the page again
    await vi.waitFor(() => expect(b.show).toHaveBeenCalledTimes(1))
    expect(b.reload).not.toHaveBeenCalled()
    // the note is started again once only
    b.v.recordAgain()
    expect(b.open).toHaveBeenCalledTimes(1)
  })

  it('in a browser tab says the microphone is not allowed, as before', async () => {
    const a = voice(false)
    await a.v.start('taska', KEY, null, 'main')
    expect(a.reload).not.toHaveBeenCalled()
    expect(a.show).toHaveBeenCalledTimes(1)
  })

  it('starts nothing after a reload that was not for the microphone', () => {
    const a = voice(true)
    a.v.recordAgain()
    expect(a.open).not.toHaveBeenCalled()
  })
})
