// T910: the forms you are answering and have not sent, kept in this browser across reloads, per project: each by what
// it answers ("m<id>": an agent's ask, "d<n>": a document's forms), with the questions it was filled for, so it comes
// back only to the same questions. And the answered forms opened to answer again (Edit).

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Fill, FormDraft } from '../model/forms'
import type { KeyValueStore } from './storage'

export interface FormFillState {
  slug: string
  drafts: Readonly<Record<string, FormDraft>>
  /** answered forms opened to answer again, by what they answer */
  again: ReadonlySet<string>
  /** a project shown: what was kept for it comes back */
  show(slug: string): void
  set(target: string, draft: FormDraft): void
  /** sent, or let go */
  clear(target: string): void
  /** Edit on an answered form: it is a form to fill again (Cancel: `clear`) */
  reopen(target: string): void
}

export type FormFillStore = StoreApi<FormFillState>

const KEY = 'taska.forms.'

const isFill = (f: unknown): f is Fill => {
  const x = f as Fill | null
  return (
    !!x &&
    ((x.kind === 'one' && (x.pick === null || Number.isInteger(x.pick))) ||
      (x.kind === 'many' && Array.isArray(x.picks) && x.picks.every((k) => Number.isInteger(k))) ||
      (x.kind === 'text' && typeof x.words === 'string'))
  )
}

/** What was kept, as it can be read: anything else is let go. */
function read(raw: unknown): Record<string, FormDraft> {
  const out: Record<string, FormDraft> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [target, d] of Object.entries(raw as Record<string, FormDraft>))
    if (/^[md]\d+$/.test(target) && typeof d?.sig === 'string' && d.filling && typeof d.filling === 'object' && Object.values(d.filling).every(isFill)) out[target] = d
  return out
}

export function createFormFillStore(kv: KeyValueStore): FormFillStore {
  const keep = (slug: string, drafts: Record<string, FormDraft>) => kv.setJson(KEY + slug, Object.keys(drafts).length ? drafts : null)
  return createStore<FormFillState>()((set, get) => ({
    slug: '',
    drafts: {},
    again: new Set(),
    show: (slug) => {
      if (slug === get().slug) return
      set({ slug, drafts: read(kv.getJson(KEY + slug)), again: new Set() })
    },
    set: (target, draft) => {
      const drafts = { ...get().drafts, [target]: draft }
      set({ drafts })
      keep(get().slug, drafts)
    },
    clear: (target) => {
      const { [target]: _gone, ...drafts } = get().drafts
      const again = new Set(get().again)
      again.delete(target)
      set({ drafts, again })
      keep(get().slug, drafts)
    },
    reopen: (target) => set({ again: new Set([...get().again, target]) }),
  }))
}
