// What you are doing on a task's page that the address does not say: the talks shown whole (Show earlier), the long
// messages opened, the hidden messages shown for a moment, the decision or answer being chosen again, the task being
// edited, the subtask being added, and the choices picked in an open question (kept over a reload as
// taska.choice.<project>, with the question's choices they were picked from, so they come back only to the same ones).

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { KeyValueStore } from './storage'

export interface Choice {
  n: number
  picked: ReadonlySet<number>
}

export interface TaskViewState {
  slug: string
  opened: ReadonlySet<number>
  peeking: ReadonlySet<number>
  remodify: number | null
  reask: number | null
  editing: number | null
  subFor: number | null
  choice: Choice | null
  /** the choices picked before a reload, and the question's choices they were picked from */
  kept: { n: number; picked: number[]; labels: string[] } | null
  /** a project shown: what was kept for it comes back */
  show(slug: string): void
  toggleOpened(id: number): void
  peek(id: number): void
  setRemodify(n: number | null): void
  /** task n's question now has these picks (model/askForm toggles them); `labels` are its choices, kept with them */
  pick(n: number, picked: ReadonlySet<number>, labels: readonly string[]): void
  startReask(id: number, choice: Choice): void
  endAnswer(): void
  setEditing(n: number | null): void
  setSubFor(n: number | null): void
}

export type TaskViewStore = StoreApi<TaskViewState>

const key = (slug: string) => 'taska.choice.' + slug

export function createTaskViewStore(kv: KeyValueStore): TaskViewStore {
  const kept = (slug: string) => {
    const x = kv.getJson<{ n: number; picked: number[]; labels: string[] }>(key(slug))
    return x && typeof x.n === 'number' && Array.isArray(x.picked) && Array.isArray(x.labels) && x.picked.every((i) => typeof i === 'number')
      ? { n: x.n, picked: x.picked, labels: x.labels }
      : null
  }
  const keep = (slug: string, c: Choice | null, labels: readonly string[]) => {
    if (c?.picked.size) kv.setJson(key(slug), { n: c.n, picked: [...c.picked].sort((a, b) => a - b), labels: [...labels] })
    else kv.set(key(slug), null)
  }
  return createStore<TaskViewState>()((set, get) => ({
    slug: '',
    opened: new Set(),
    peeking: new Set(),
    remodify: null,
    reask: null,
    editing: null,
    subFor: null,
    choice: null,
    kept: null,
    show: (slug) => {
      if (get().slug === slug) return
      set({ slug, opened: new Set(), peeking: new Set(), remodify: null, reask: null, editing: null, subFor: null, choice: null, kept: kept(slug) })
    },
    toggleOpened: (id) =>
      set((s) => {
        const opened = new Set(s.opened)
        if (opened.has(id)) opened.delete(id)
        else opened.add(id)
        return { opened }
      }),
    peek: (id) => set((s) => ({ peeking: new Set([...s.peeking, id]) })),
    setRemodify: (remodify) => set({ remodify }),
    pick: (n, picked, labels) => {
      const choice = { n, picked: new Set(picked) }
      keep(get().slug, choice, labels)
      set({ choice, kept: null })
    },
    startReask: (reask, choice) => set({ reask, choice }),
    endAnswer: () => {
      keep(get().slug, null, [])
      set({ choice: null, reask: null, kept: null })
    },
    setEditing: (editing) => set({ editing }),
    setSubFor: (subFor) => set({ subFor }),
  }))
}
