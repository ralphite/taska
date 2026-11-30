// T912: an answer Taska said no to (Not sent), taken back to change it (Edit): what it picked is back in its form, to
// pick again and send; before, the form came back empty.
import { describe, expect, it } from 'vitest'
import { replyDraft } from '../../model/draftTarget'
import type { ProjectModel } from '../../model/project'
import type { Outgoing } from '../../model/outgoing'
import { createBoxStore } from '../../stores/box'
import { createDraftsStore } from '../../stores/drafts'
import { createFormFillStore } from '../../stores/formFill'
import { createOutboxStore } from '../../stores/outbox'
import { memoryStore } from '../../stores/storage'
import { valuesOf } from '../../model/forms'
import { Box } from './box'

const form = [{ at: 0, questions: [
  { id: 'format', type: 'one' as const, ask: 'Which format?', options: ['CSV', 'JSON'] },
  { id: 'cols', type: 'many' as const, ask: 'Which columns?', options: ['Title', 'Status', 'Tags'] },
] }]
const model = { tasks: [{ n: 7, thread: [{ id: 4, kind: 'ask', form }] }], docs: [] } as unknown as ProjectModel

describe('an answer taken back to change (T912)', () => {
  it('puts its picks back in its form', () => {
    const outbox = createOutboxStore(memoryStore())
    const forms = createFormFillStore(memoryStore())
    forms.getState().show('p')
    const box = new Box({
      api: {} as never,
      store: createBoxStore(memoryStore()),
      drafts: createDraftsStore(memoryStore()),
      outbox,
      inputs: { step: () => true } as never,
      runner: {} as never,
      toasts: { show: () => {} } as never,
      model: () => model,
      forms,
    })
    outbox.getState().push({ q: 'q1', slug: 'p', text: '', files: [], scope: 'T7', kind: 'answer', answers: [{ msg: 4, values: { format: 0, cols: [0, 2] } }], state: 'failed', net: false, tries: 1 } as unknown as Outgoing)
    expect(box.editOutgoing('p', replyDraft('T7'), 'q1', 0)).toBe(true)
    const kept = forms.getState().drafts.m4
    expect(kept && valuesOf(form[0].questions, kept.filling)).toEqual({ format: 0, cols: [0, 2] })
  })
})
