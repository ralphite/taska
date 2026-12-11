// A recording's words as it is spoken (T938): what the live model said so far, read from its messages, and how they
// read (Chinese with the marks Chinese is written with, no stray spaces, the spellings put right). And the sound the
// model wants: 16 kHz, 16-bit, one channel. Pure.

/** One message of the live model, as far as it is read here. */
export interface LiveMessage {
  setupComplete?: unknown
  serverContent?: {
    /** its words so far, changed as it hears more */
    interimInputTranscription?: { text?: string }
    /** its last word on them */
    inputTranscription?: { text?: string }
    generationComplete?: boolean
  }
}

/** What it said so far: the words it is done with, and those still changing. */
export interface LiveHeard {
  done: string
  now: string
}
export const NOTHING_HEARD: LiveHeard = { done: '', now: '' }

export function hearLive(h: LiveHeard, m: LiveMessage): LiveHeard {
  const last = m.serverContent?.inputTranscription?.text
  if (last != null) return { done: h.done + last, now: '' }
  const so = m.serverContent?.interimInputTranscription?.text
  return so != null ? { ...h, now: so } : h
}

const HAN = '\\u3400-\\u9fff\\uf900-\\ufaff'
const MARKS: Record<string, string> = { ',': '，', '?': '？', '!': '！', ';': '；' }

/** The words as they read; `fixes`: wrong and right spellings. (The marks: as services/transcribe.py `full_width`.) */
export function liveText(h: LiveHeard, fixes: readonly (readonly [string, string])[] = []): string {
  let t = (h.done + h.now)
    .replace(new RegExp(`(?<=[${HAN}])\\s*([,?!;])\\s*`, 'g'), (_, m: string) => MARKS[m])
    .replace(/\s+(?=[，。？！；、])/g, '')
    .replace(new RegExp(`(?<=[${HAN}，。？！；、])\\s+(?=[${HAN}])`, 'g'), '')
    .trim()
  for (const [wrong, right] of fixes) if (wrong) t = t.replaceAll(wrong, right)
  return t
}

/** Words said after what was typed, as the box shows them together: on a line of their own. */
export const saidAfter = (typed: string, said: string) => typed + (said && typed.trim() && !typed.endsWith('\n') ? '\n' : '') + said

export const LIVE_RATE = 16000

/** Sound at `rate` samples a second made LIVE_RATE: each sample out is the mean of those it covers (a stretch at a
 * time, what is left over kept for the next). Sound slower than that is stretched. */
export function downsampler(rate: number): (sound: Float32Array) => Int16Array {
  const step = rate / LIVE_RATE
  let rest = new Float32Array(0)
  let at = 0 // where in `rest` the next sample begins
  return (sound) => {
    const all = new Float32Array(rest.length + sound.length)
    all.set(rest)
    all.set(sound, rest.length)
    const out: number[] = []
    while (Math.max(at + step, Math.floor(at) + 1) <= all.length) {
      const from = Math.floor(at)
      const to = Math.max(from + 1, Math.floor(at + step))
      let sum = 0
      for (let i = from; i < to; i++) sum += all[i]
      const v = Math.max(-1, Math.min(1, sum / (to - from)))
      out.push(Math.round(v * 32767))
      at += step
    }
    const used = Math.min(Math.floor(at), all.length)
    rest = all.slice(used)
    at -= used
    return Int16Array.from(out)
  }
}
