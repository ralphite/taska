// A project as the page shows it: Taska's copy with your changes on their way laid over it, and what you sent on its
// tasks (T901), made once per copy, list of changes and what is on its way.

import { project, sentPatches, type ProjectModel, type ServerCopy } from '../../model/project'
import type { ChangesStore } from '../../stores/changes'
import type { DataStore } from '../../stores/data'
import type { OutboxStore } from '../../stores/outbox'

export class ProjectModels {
  private readonly memo = new Map<string, { copy: ServerCopy; pending: unknown; sent: unknown; model: ProjectModel }>()
  private readonly d: { data: DataStore; changes: ChangesStore; outbox: OutboxStore }
  constructor(d: { data: DataStore; changes: ChangesStore; outbox: OutboxStore }) {
    this.d = d
  }

  /** null until its data comes */
  of = (slug: string): ProjectModel | null => {
    const copy = this.d.data.getState().copies[slug]
    if (!copy) return null
    const pending = this.d.changes.getState().list
    const sent = this.d.outbox.getState().list
    const hit = this.memo.get(slug)
    if (hit && hit.copy === copy && hit.pending === pending && hit.sent === sent) return hit.model
    const mine = pending.filter((c) => c.slug === slug)
    const patches = mine.flatMap((c) => c.patches)
    const made = (more: typeof patches) => project(copy, [...patches, ...more], Math.max(copy.at, ...mine.map((c) => c.t)), mine.flatMap((c) => c.inputPatches || []), mine.flatMap((c) => c.docPatches || []))
    const changed = made([])
    const going = sentPatches(changed.byN, sent.filter((o) => o.slug === slug))
    const m = going.length ? made(going) : changed
    this.memo.set(slug, { copy, pending, sent, model: m })
    return m
  }
}
