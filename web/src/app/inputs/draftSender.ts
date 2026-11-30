// A draft sent from wherever you are (a voice note stopped with Send): to what it is written to. A document's box:
// its voice comments, or a comment; the box shown now: sent as the box sends (with the choices picked on its task's
// question, T908); another task's or the new input's: a
// reply to that task, or a new input; more to add to an input (said on its own line), added to it as Add more adds.

import { draftTarget, type DraftKey } from '../../model/draftTarget'
import type { ProjectModel } from '../../model/project'
import type { BoxStore } from '../../stores/box'
import type { Box } from './box'
import type { DocVoice } from '../voice/docVoice'
import type { InputSender } from './inputSender'
import type { Answered } from '../../model/types'

export interface DraftSenderDeps {
  box: Box
  boxStore: BoxStore
  inputs: InputSender
  docVoice(): DocVoice
  model(slug: string): ProjectModel | null
  /** the choices picked on the question of the task replied to (T145), to go with the draft as one answer */
  picks?(slug: string, code: string): { answers: Answered[]; partial?: boolean; done(): void } | null
}

export class DraftSender {
  private readonly d: DraftSenderDeps
  constructor(d: DraftSenderDeps) {
    this.d = d
  }

  send(slug: string, key: DraftKey): void {
    const t = draftTarget(key)
    if (t.kind === 'doc') return void this.d.docVoice().send(slug, t.d, key)
    const scope = t.kind === 'reply' ? t.code : null
    // T908: a voice note stopped with Send takes the choices picked on its task's question with it, as typing does
    const answer = scope ? (this.d.picks?.(slug, scope) ?? null) : null
    if (key === this.d.boxStore.getState().shown.key) return void this.d.box.send(slug, this.d.model(slug), scope, undefined, answer)
    if (answer) return void this.d.box.send(slug, this.d.model(slug), scope, key, answer)
    if (t.kind === 'amend' && t.mode === 'append') return void this.d.box.appendFrom(slug, this.d.model(slug), t.id)
    const { text, files } = this.d.box.take(slug, key)
    this.d.inputs.push({ slug, text, scope, files: files.map(({ key: k, ...f }) => ({ ...f, key: k })) })
  }
}
