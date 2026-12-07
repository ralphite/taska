// The copy of each project kept in this browser (IndexedDB), so opening a project draws at once from it while the
// server's newest view comes. A slow or missing store never holds the page up.
// A copy is drawn only by a page that holds Taska's data the way the page that kept it did (T859: a page drawing a
// copy an older page kept, whose tasks had a type where they now have tags, broke on what was not there, the whole
// page blank until a reload). That way is its format: worked out from the code that says it when the page is built,
// so it changes only when that code does, not with every update of Taska (T899: each update made every project wait
// for the network again). A copy in another format is not drawn, but Taska still sends only what changed since it:
// what it sends then is exactly its newest view.
import type { ServerCopy } from '../model/project'

/** A copy kept: `draw`, whether this page can draw it as it is (else it is only where Taska goes on from). */
export interface Kept {
  copy: ServerCopy
  draw: boolean
}

export interface CopyCache {
  get(slug: string): Promise<Kept | null>
  put(slug: string, copy: ServerCopy): void
  /** none kept any more */
  forget(): Promise<void>
}

export interface Stored {
  /** the format of the page that kept it (none: kept before copies said it) */
  format?: string
  cursor: string
  tasks: ServerCopy['tasks'] extends ReadonlyMap<number, infer I> ? I[] : never
  inputs: ServerCopy['inputs'] extends ReadonlyMap<string, infer I> ? I[] : never
  docs: ServerCopy['docs'] extends ReadonlyMap<number, infer D> ? D[] : never
  voices: ServerCopy['voices'] extends ReadonlyMap<string, infer V> ? V[] : never
  facts: ServerCopy['facts']
  server: ServerCopy['server']
}

const DB = 'taska-view'
const STORE = 'copies'

export class BrowserCopyCache implements CopyCache {
  private db: Promise<IDBDatabase> | null = null
  private timers = new Map<string, number>()
  private readonly format: string

  /** `format`: how this page holds Taska's data; copies kept in another are not drawn */
  constructor(format: string) {
    this.format = format
  }

  private open(): Promise<IDBDatabase> {
    return (this.db ||= new Promise((ok, no) => {
      const r = indexedDB.open(DB, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(STORE)
      r.onsuccess = () => ok(r.result)
      r.onerror = () => no(r.error)
    }))
  }

  async get(slug: string): Promise<Kept | null> {
    if (typeof indexedDB === 'undefined') return null
    const read = (async () => {
      const db = await this.open()
      return await new Promise<Stored | null>((ok) => {
        const q = db.transaction(STORE).objectStore(STORE).get(slug)
        q.onsuccess = () => ok((q.result as Stored) || null)
        q.onerror = () => ok(null)
      })
    })()
    try {
      const s = await Promise.race([read, new Promise<null>((ok) => setTimeout(() => ok(null), 300))])
      return keptCopy(s, this.format, Date.now())
    } catch {
      return null
    }
  }

  async forget(): Promise<void> {
    if (typeof indexedDB === 'undefined') return
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    try {
      const db = await this.open()
      await new Promise<void>((ok) => {
        const t = db.transaction(STORE, 'readwrite')
        t.objectStore(STORE).clear()
        t.oncomplete = t.onerror = t.onabort = () => ok()
      })
    } catch {
      /* no store */
    }
  }

  put(slug: string, copy: ServerCopy): void {
    if (typeof indexedDB === 'undefined') return
    clearTimeout(this.timers.get(slug))
    this.timers.set(
      slug,
      window.setTimeout(async () => {
        const stored: Stored = {
          format: this.format,
          cursor: copy.cursor,
          tasks: [...copy.tasks.values()],
          inputs: [...copy.inputs.values()],
          docs: [...copy.docs.values()],
          voices: [...copy.voices.values()],
          facts: copy.facts,
          server: copy.server,
        }
        try {
          ;(await this.open()).transaction(STORE, 'readwrite').objectStore(STORE).put(stored, slug)
        } catch {
          /* no store */
        }
      }, 1500),
    )
  }
}

/** The copy kept, as the page holds it; drawn only when kept in this page's format (T859, T899). */
export function keptCopy(s: Stored | null, format: string, at: number): Kept | null {
  if (!s?.cursor) return null
  return { copy: asCopy(s, at), draw: !!format && s.format === format }
}

function asCopy(s: Stored, at: number): ServerCopy {
  return {
    cursor: s.cursor,
    tasks: new Map(s.tasks.map((x) => [x.n, x])),
    inputs: new Map(s.inputs.map((x) => [x.id, x])),
    docs: new Map(s.docs.map((x) => [x.d, x])),
    voices: new Map(s.voices.map((x) => [x.f, x])),
    facts: s.facts,
    server: s.server,
    at,
  }
}

export const noCache: CopyCache = { get: async () => null, put: () => {}, forget: async () => {} }
