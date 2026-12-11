// A recording's words as it is spoken (T938, Yadong r1570): the page sends the sound to Gemini's live model as it is
// recorded (Taska gives it the way in, good once: services/live_words.py), and its words show in the box over the
// recording's bar. Nothing depends on it: whatever goes wrong (no key, a bad network, the model hanging up), the words
// come after Stop as ever, and how it went is told to the developers' log, never to you.

import type { TaskaApi } from '../../api/taska'
import { LIVE_RATE, NOTHING_HEARD, downsampler, hearLive, liveText, type LiveMessage } from '../../model/liveWords'

/** How it ended: its words; `whole`: it heard the recording to its end (else Taska's own first words are better). */
export interface LiveEnd {
  words: string
  whole: boolean
}

/** A recording being heard. */
export interface LiveTake {
  /** its words so far */
  said(): string
  /** the recording stopped: its last words, at most END_MS later */
  end(): Promise<LiveEnd>
  /** the recording is thrown away */
  drop(): void
}

export interface LiveWordsDeps {
  api: Pick<TaskaApi, 'liveWords' | 'pageLog'>
  socket?(url: string): WebSocket
  /** the sound of `stream`, a stretch at a time, until what it returns is called */
  sound?(ac: AudioContext, stream: MediaStream, got: (sound: Float32Array) => void): Promise<() => void>
}

/** How long after Stop its last words are waited for (0.1 to 0.8 s on 40 real notes). */
export const END_MS = 1500
/** A tenth of a second of sound, in samples: what is sent at a time. */
const CHUNK = LIVE_RATE / 10
/** The sound kept while the way in is not open yet, in chunks (20 s): longer, the words come after Stop. */
const KEPT = 200

// The sound as it is recorded comes from the audio thread, which runs this; it is loaded from here, not from a file.
const READER = `registerProcessor('taska-sound', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0 }
  process(inputs) {
    const sound = inputs[0][0]
    if (sound) for (const v of sound) {
      this.buf[this.n++] = v
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice()); this.n = 0 }
    }
    return true
  }
})`

async function soundOf(ac: AudioContext, stream: MediaStream, got: (sound: Float32Array) => void): Promise<() => void> {
  const url = URL.createObjectURL(new Blob([READER], { type: 'text/javascript' }))
  try {
    await ac.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const node = new AudioWorkletNode(ac, 'taska-sound')
  node.port.onmessage = (e: MessageEvent<Float32Array>) => got(e.data)
  ac.createMediaStreamSource(stream).connect(node)
  // an analyser has what it hears worked out without playing it: the recording is never heard from the speaker
  node.connect(ac.createAnalyser())
  if (ac.state === 'suspended') void ac.resume().catch(() => {})
  return () => {
    node.port.onmessage = null
    node.disconnect()
  }
}

const base64 = (pcm: Int16Array) => {
  let s = ''
  const b = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  for (const v of b) s += String.fromCharCode(v)
  return btoa(s)
}

export class LiveWords {
  constructor(private readonly d: LiveWordsDeps) {}

  /** Hear the recording of `stream`; `show`: its words as they come. */
  hear(slug: string, scope: string | null, ac: AudioContext, stream: MediaStream, show: (words: string) => void): LiveTake {
    return new Take(this.d, slug, scope, ac, stream, show)
  }
}

class Take implements LiveTake {
  private heard = NOTHING_HEARD
  private fixes: readonly (readonly [string, string])[] = []
  private ws: WebSocket | null = null
  private ready = false
  private kept: string[] = []
  private rest: number[] = []
  private down: (s: Float32Array) => Int16Array
  private quiet: () => void = () => {}
  /** it ended its words before the recording did: what is said after that it may not hear */
  private cut = false
  private stopped = 0
  /** why it is over; null: it goes on */
  private why: string | null = null
  private whole = false
  private done: ((e: LiveEnd) => void) | null = null
  private ending: Promise<LiveEnd> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  // when, for the developers' log (ms after it began)
  private readonly t0 = Date.now()
  private readonly at: { open?: number; first?: number; last?: number } = {}
  private sent = 0

  constructor(
    private readonly d: LiveWordsDeps,
    private readonly slug: string,
    scope: string | null,
    ac: AudioContext,
    stream: MediaStream,
    private readonly show: (words: string) => void,
  ) {
    this.down = downsampler(ac.sampleRate)
    ;(d.sound ?? soundOf)(ac, stream, (s) => this.got(s)).then(
      (quiet) => (this.why != null || this.stopped ? quiet() : (this.quiet = quiet)),
      (e) => this.over(`no sound: ${(e as Error)?.message || e}`),
    )
    this.open(scope).catch((e) => this.over(`not opened: ${(e as Error)?.message || e}`))
  }

  said(): string {
    return liveText(this.heard, this.fixes)
  }

  end(): Promise<LiveEnd> {
    return (this.ending ??= new Promise((ok) => {
      this.done = ok
      this.stopped = Date.now()
      this.quiet()
      if (this.why != null) return this.tell()
      if (this.rest.length) this.put(Int16Array.from(this.rest))
      this.rest = []
      if (this.ready) this.send({ activityEnd: {} })
      this.timer = setTimeout(() => this.over('late'), END_MS)
    }))
  }

  drop(): void {
    this.over('dropped')
  }

  private async open(scope: string | null): Promise<void> {
    const way = await this.d.api.liveWords(this.slug, scope)
    if (this.why != null) return
    if (!way.url) return this.over('')
    this.fixes = way.fixes
    const ws = this.d.socket ? this.d.socket(way.url) : new WebSocket(way.url)
    this.ws = ws
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => ws.send(JSON.stringify({ setup: way.setup }))
    ws.onclose = (e) => this.over(`closed ${e.code} ${e.reason}`.trim())
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      let m: LiveMessage
      try {
        m = JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data)) as LiveMessage
      } catch {
        return
      }
      this.on(m)
    }
  }

  private on(m: LiveMessage): void {
    if (this.why != null) return
    if (m.setupComplete) {
      this.at.open = Date.now() - this.t0
      this.ready = true
      this.send({ activityStart: {} })
      for (const c of this.kept.splice(0)) this.send({ audio: { data: c, mimeType: `audio/pcm;rate=${LIVE_RATE}` } })
      if (this.stopped) this.send({ activityEnd: {} })
      return
    }
    const c = m.serverContent
    if (!c) return
    const was = this.heard
    this.heard = hearLive(was, m)
    if (this.heard !== was) {
      this.at.first ??= Date.now() - this.t0
      if (!this.stopped) this.show(this.said())
    }
    if (c.inputTranscription || c.generationComplete) {
      if (!this.stopped) this.cut = true
      else {
        this.whole = !this.cut
        this.at.last = Date.now() - this.stopped
        this.over('done')
      }
    }
  }

  private got(sound: Float32Array): void {
    if (this.why != null || this.stopped) return
    for (const v of this.down(sound)) this.rest.push(v)
    while (this.rest.length >= CHUNK) this.put(Int16Array.from(this.rest.splice(0, CHUNK)))
  }

  private put(pcm: Int16Array): void {
    const data = base64(pcm)
    if (this.ready) return this.send({ audio: { data, mimeType: `audio/pcm;rate=${LIVE_RATE}` } })
    this.kept.push(data)
    if (this.kept.length > KEPT) this.over('the way in did not open')
  }

  private send(realtimeInput: Record<string, unknown>): void {
    if (this.ws?.readyState !== 1) return
    if (realtimeInput.audio) this.sent += 1
    this.ws.send(JSON.stringify({ realtimeInput }))
  }

  private over(why: string): void {
    if (this.why != null) return
    this.why = why
    clearTimeout(this.timer)
    this.quiet()
    this.kept = []
    this.rest = []
    if (this.ws) {
      this.ws.onclose = null
      this.ws.close()
    }
    // '': not on here; thrown away: nothing to tell
    if (why && why !== 'dropped')
      void this.d.api
        .pageLog(this.slug, [{ kind: 'live', level: this.whole || why === 'done' ? 'info' : 'warn', msg: `words as you speak: ${why}`, whole: this.whole, letters: this.said().length, opened: this.at.open, first: this.at.first, last: this.at.last, secs: Math.round((Date.now() - this.t0) / 1000), chunks: this.sent, ua: navigator.userAgent }])
        .catch(() => {})
    this.tell()
  }

  private tell(): void {
    this.done?.({ words: this.said(), whole: this.whole })
  }
}
