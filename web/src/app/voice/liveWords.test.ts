import { afterEach, describe, expect, test, vi } from 'vitest'
import { LiveWords, END_MS } from './liveWords'

// T938: a recording heard as it is spoken. Whatever goes wrong, the words come after Stop as ever: here, what it
// gives back in each case, and that nothing is sent before the way in is open.

class FakeSocket {
  readyState = 0
  binaryType = ''
  sent: Record<string, unknown>[] = []
  onopen: (() => void) | null = null
  onclose: ((e: { code: number; reason: string }) => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  send(s: string) {
    this.sent.push(JSON.parse(s))
  }
  close() {
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  say(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
}

const ac = { sampleRate: 16000 } as AudioContext
const stream = {} as MediaStream
const flush = () => new Promise((r) => setTimeout(r, 0))

function take(url = 'wss://live?access_token=t') {
  const socket = new FakeSocket()
  let feed: (s: Float32Array) => void = () => {}
  const log: Record<string, unknown>[] = []
  const shown: string[] = []
  const api = { liveWords: vi.fn().mockResolvedValue({ url, setup: { model: 'models/live' }, fixes: [['斯多利', 'Storybook']] }), pageLog: vi.fn(async (_s: string, l: Record<string, unknown>[]) => (log.push(...l), { ok: true as const })) }
  const live = new LiveWords({ api, socket: () => socket as unknown as WebSocket, sound: async (_a, _s, got) => ((feed = got), () => (feed = () => {})) })
  const t = live.hear('taska', 'T12', ac, stream, (w) => shown.push(w))
  return { t, socket, feed: (n: number) => feed(new Float32Array(n)), log, shown, api }
}

afterEach(() => vi.useRealTimers())

describe('words as you speak', () => {
  test('the sound waits for the way in, then goes; the words show as they come; Stop gives its last words, whole', async () => {
    const x = take()
    await flush()
    expect(x.api.liveWords).toHaveBeenCalledWith('taska', 'T12')
    x.feed(3200) // two tenths of a second before it is open
    x.socket.open()
    expect(x.socket.sent).toEqual([{ setup: { model: 'models/live' } }])
    x.socket.say({ setupComplete: {} })
    expect(x.socket.sent.slice(1).map((m) => Object.keys((m as { realtimeInput: object }).realtimeInput)[0])).toEqual(['activityStart', 'audio', 'audio'])
    x.socket.say({ serverContent: { interimInputTranscription: { text: '用 斯多利 看, 好' } } })
    expect(x.shown).toEqual(['用Storybook看，好'])
    const end = x.t.end()
    expect(x.socket.sent.at(-1)).toEqual({ realtimeInput: { activityEnd: {} } })
    x.socket.say({ serverContent: { inputTranscription: { text: '用斯多利看，好吗？' } } })
    expect(await end).toEqual({ words: '用Storybook看，好吗？', whole: true })
    expect(x.shown.length).toBe(1) // nothing shows after Stop
    expect(x.log[0]).toMatchObject({ kind: 'live', level: 'info', whole: true })
  })

  test('it ended its words before the recording did (it stops hearing after about 3 min 40 s): not whole', async () => {
    const x = take()
    await flush()
    x.socket.open()
    x.socket.say({ setupComplete: {} })
    x.socket.say({ serverContent: { inputTranscription: { text: '前面的话。' } } })
    const end = x.t.end()
    x.socket.say({ serverContent: { generationComplete: true } })
    expect(await end).toEqual({ words: '前面的话。', whole: false })
  })

  test('no last words in time: what it had, not whole', async () => {
    vi.useFakeTimers()
    const x = take()
    await vi.advanceTimersByTimeAsync(0)
    x.socket.open()
    x.socket.say({ setupComplete: {} })
    x.socket.say({ serverContent: { interimInputTranscription: { text: '导出' } } })
    const end = x.t.end()
    await vi.advanceTimersByTimeAsync(END_MS)
    expect(await end).toEqual({ words: '导出', whole: false })
    expect(x.log[0]).toMatchObject({ level: 'warn', msg: 'words as you speak: late' })
  })

  test('hung up: the words so far, not whole', async () => {
    const x = take()
    await flush()
    x.socket.open()
    x.socket.say({ setupComplete: {} })
    x.socket.say({ serverContent: { interimInputTranscription: { text: '导出' } } })
    x.socket.onclose?.({ code: 1011, reason: 'Internal error encountered.' })
    expect(await x.t.end()).toEqual({ words: '导出', whole: false })
    expect(x.log[0].msg).toBe('words as you speak: closed 1011 Internal error encountered.')
  })

  test('not on here (no key): nothing opened, nothing told', async () => {
    const x = take('')
    await flush()
    expect(x.socket.readyState).toBe(0)
    expect(await x.t.end()).toEqual({ words: '', whole: false })
    expect(x.log).toEqual([])
  })
})
