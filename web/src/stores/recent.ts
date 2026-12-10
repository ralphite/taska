// The tasks and documents you opened lately, for the desktop search's Recent (T479): newest first, at most 12, each
// as it was when you opened it (its words show while its project's data is not here). Kept in this browser
// ("taska.recent").

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Pri, Status } from '../model/types'
import type { KeyValueStore } from './storage'

export interface Visit {
  project: string
  kind: 'tasks' | 'docs'
  /** the task, or the document's task */
  n: number
  /** the document */
  d?: number
  code: string
  title: string
  /** a task's status; a document's task's code */
  status?: Status
  pri?: Pri
  on?: string
}

const KEY = 'taska.recent'
const MOST = 12
/** a visit the page can draw: a task's has its number, a document's its number (T936: one kept without its task's number
 * broke the phone's Home, every time it opened) */
const whole = (v: Visit) => !!v && typeof v.project === 'string' && (v.kind === 'docs' ? typeof v.d === 'number' : v.kind === 'tasks' && typeof v.n === 'number')
const same = (a: Visit, b: Visit) => a.project === b.project && a.kind === b.kind && (a.kind === 'docs' ? a.d === b.d : a.n === b.n)

export interface RecentState {
  list: readonly Visit[]
  saw(v: Visit): void
}

export type RecentStore = StoreApi<RecentState>

export function createRecentStore(kv: KeyValueStore): RecentStore {
  return createStore<RecentState>()((set, get) => ({
    list: (kv.getJson<Visit[]>(KEY) ?? []).filter(whole),
    saw: (v) => {
      if (!whole(v)) return
      const was = get().list
      if (was[0] && same(was[0], v) && was[0].title === v.title && was[0].status === v.status && was[0].pri === v.pri) return
      const list = [v, ...was.filter((x) => !same(x, v))].slice(0, MOST)
      kv.setJson(KEY, list)
      set({ list })
    },
  }))
}
