// What you sent that the server does not have yet: sending never holds the box; inputs go out in order, each once its
// files are up. An input whose files are all up is kept in this browser ("taska.outbox.<project>": {q: {text, scope,
// t, kind?, files, words?}}), so a reload or a closed tab never loses it.

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Answered, FileRef } from '../model/types'
import type { OutFile, Outgoing } from '../model/outgoing'
import { wordsByFile } from '../model/voices'
import { isUp } from '../model/fileStates'
import type { KeyValueStore } from './storage'

export interface OutboxState {
  list: Outgoing[]
  push(o: Outgoing): void
  update(q: string, f: Partial<Outgoing>): void
  /** one of the files on their way is up (or failed) */
  updateFile(fileKey: string, patch: Partial<OutFile>): void
  remove(q: string): void
}

export type OutboxStore = StoreApi<OutboxState>

const KEY = 'taska.outbox.'

interface Kept {
  text?: string
  scope?: string | null
  t?: number
  kind?: 'answer' | 'cancelled'
  answers?: Answered[]
  partial?: boolean
  files?: FileRef[]
  /** each voice note's words as you left them in the box (T682) */
  words?: Record<string, string>
}

const keepable = (o: Outgoing) => o.files.every(isUp)

export function createOutboxStore(kv: KeyValueStore): OutboxStore {
  const keep = (slug: string, list: Outgoing[]) => {
    const all: Record<string, Kept> = {}
    for (const o of list)
      if (o.slug === slug && keepable(o))
        all[o.q] = {
          text: o.text,
          scope: o.scope,
          t: o.t,
          ...(o.kind ? { kind: o.kind } : {}),
          ...(o.answers?.length ? { answers: o.answers } : {}),
          ...(o.partial ? { partial: true } : {}),
          files: o.files.map(({ f, name, mime, size }) => ({ f, name, mime, size })),
          ...(o.words ? { words: wordsByFile(o.words, o.files) } : {}),
        }
    kv.setJson(KEY + slug, Object.keys(all).length ? all : null)
  }
  return createStore<OutboxState>()((set, get) => ({
    list: [],
    push: (o) => {
      set((s) => ({ list: [...s.list, o] }))
      keep(o.slug, get().list)
    },
    updateFile: (fileKey, patch) => {
      const touched = new Set<string>()
      set((s) => ({
        list: s.list.map((o) => {
          if (!o.files.some((x) => x.key === fileKey)) return o
          touched.add(o.slug)
          return { ...o, files: o.files.map((x) => (x.key === fileKey ? { ...x, ...patch } : x)) }
        }),
      }))
      for (const slug of touched) keep(slug, get().list)
    },
    update: (q, f) => {
      const o = get().list.find((x) => x.q === q)
      if (!o) return
      set((s) => ({ list: s.list.map((x) => (x.q === q ? { ...x, ...f } : x)) }))
      keep(o.slug, get().list)
    },
    remove: (q) => {
      const o = get().list.find((x) => x.q === q)
      if (!o) return
      set((s) => ({ list: s.list.filter((x) => x.q !== q) }))
      keep(o.slug, get().list)
    },
  }))
}

/** What did not go out before a reload, in every project, in the order it was sent. */
export function keptOutgoing(kv: KeyValueStore): Outgoing[] {
  const out: Outgoing[] = []
  for (const key of kv.keys()) {
    if (!key.startsWith(KEY)) continue
    const slug = key.slice(KEY.length)
    for (const [q, k] of Object.entries(kv.getJson<Record<string, Kept>>(key) || {}))
      out.push({
        q,
        slug,
        text: k.text || '',
        scope: k.scope || null,
        t: k.t || Date.now(),
        ...(k.kind ? { kind: k.kind } : {}),
        ...(k.answers?.length ? { answers: k.answers } : {}),
        ...(k.partial ? { partial: true } : {}),
        ...(k.words ? { words: k.words } : {}),
        files: (k.files || []).map((f) => ({ ...f })),
        state: 'waiting',
        tries: 0,
        back: true,
      })
  }
  return out.sort((a, b) => a.t - b.t)
}
