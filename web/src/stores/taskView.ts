// What you are doing on a task's page that the address does not say: the talks shown whole (Show earlier), the long
// messages opened, the hidden messages shown for a moment, the decision being chosen again, the task being edited and
// the subtask being added. (A form being answered is in stores/formFill.)

import { createStore, type StoreApi } from 'zustand/vanilla'

export interface TaskViewState {
  slug: string
  opened: ReadonlySet<number>
  peeking: ReadonlySet<number>
  remodify: number | null
  editing: number | null
  subFor: number | null
  /** a project shown: what is kept for it starts again */
  show(slug: string): void
  toggleOpened(id: number): void
  peek(id: number): void
  setRemodify(n: number | null): void
  setEditing(n: number | null): void
  setSubFor(n: number | null): void
}

export type TaskViewStore = StoreApi<TaskViewState>

export function createTaskViewStore(): TaskViewStore {
  return createStore<TaskViewState>()((set, get) => ({
    slug: '',
    opened: new Set(),
    peeking: new Set(),
    remodify: null,
    editing: null,
    subFor: null,
    show: (slug) => {
      if (get().slug === slug) return
      set({ slug, opened: new Set(), peeking: new Set(), remodify: null, editing: null, subFor: null })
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
    setEditing: (editing) => set({ editing }),
    setSubFor: (subFor) => set({ subFor }),
  }))
}
