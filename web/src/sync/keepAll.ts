// Every project's copy kept in this browser, not only the ones opened here (T899), so switching to a project draws at
// once, over a slow tunnel or none. After the page opens, and again when the window comes back a while later, the
// other projects are brought up to date in the background, one at a time: each asks Taska only what changed since
// the copy kept, the first time all of it. Big web page documents' texts, not in a project's copy, are asked for too,
// each version once (the service worker keeps them). A project that does not come stops the round; the next one goes on.

import type { TaskaApi } from '../api/taska'
import { merge } from '../model/project'
import type { CopyCache } from './cache'

/** how long after the page opens the first round starts (ms): what the page itself loads goes first */
export const FIRST_AFTER = 10_000
/** a round at most this often (ms) */
export const EVERY = 10 * 60_000

export class KeepAll {
  private last = -Infinity
  private running = false
  private readonly timer: ReturnType<typeof setTimeout>
  private readonly stopped = new AbortController()

  constructor(
    private readonly d: {
      api: Pick<TaskaApi, 'view' | 'docText'>
      cache: CopyCache
      /** the projects there are */
      slugs(): string[]
      /** the one open in the page (kept up to date as it is) */
      shown(): string
      now?(): number
    },
  ) {
    this.timer = setTimeout(() => void this.round(), FIRST_AFTER)
  }

  private now(): number {
    return this.d.now ? this.d.now() : Date.now()
  }

  /** A round, unless one ran a short while ago (the window came back, the network came back). */
  async round(): Promise<void> {
    if (this.running || this.stopped.signal.aborted || this.now() - this.last < EVERY) return
    this.running = true
    this.last = this.now()
    try {
      for (const slug of this.d.slugs()) {
        if (this.stopped.signal.aborted) return
        const kept = await this.d.cache.get(slug)
        try {
          let copy = kept?.copy ?? null
          if (slug !== this.d.shown()) {
            copy = merge(copy, await this.d.api.view(slug, copy?.cursor ?? null, this.stopped.signal), this.now())
            this.d.cache.put(slug, copy)
          }
          for (const doc of copy?.docs.values() ?? []) if (doc.size) await this.d.api.docText(slug, doc.d, doc.t1)
        } catch {
          this.last = -Infinity // not reached: the next chance goes on
          return
        }
      }
    } finally {
      this.running = false
    }
  }

  stop(): void {
    clearTimeout(this.timer)
    this.stopped.abort()
  }
}
