import { describe, expect, it } from 'vitest'
import { replyDraft } from '../../model/draftTarget'
import type { ProjectModel } from '../../model/project'
import { createBoxStore } from '../../stores/box'
import { createDraftsStore } from '../../stores/drafts'
import { createOutboxStore } from '../../stores/outbox'
import { memoryStore } from '../../stores/storage'
import { Box } from './box'
import { DraftSender } from './draftSender'

const model = { byId: new Map(), byN: new Map(), docs: [], inputs: [], width: 1 } as unknown as ProjectModel

function page() {
  const store = createBoxStore(memoryStore())
  const drafts = createDraftsStore(memoryStore())
  const pushed: Record<string, unknown>[] = []
  const box = new Box({
    api: {} as never,
    store,
    drafts,
    outbox: createOutboxStore(memoryStore()),
    inputs: { push: (o: Record<string, unknown>) => (pushed.push(o), { q: 'q1' }), flush: async () => {} } as never,
    runner: {} as never,
    toasts: { show: () => {} } as never,
  })
  store.getState().show('p')
  let ended = 0
  const answer = { answers: [{ msg: 4, values: { where: 0 } }], done: () => ended++ }
  return { box, store, drafts, pushed, answer, ended: () => ended }
}

describe('an answer with words (T145, T802)', () => {
  it('what is answered and what you wrote in the box go as one answer, whichever you send with', () => {
    const a = page()
    a.drafts.getState().set('p', replyDraft('T5'), 'and keep the old one a week')
    expect(a.box.send('p', model, 'T5', replyDraft('T5'), a.answer)).toBe(true)
    expect(a.pushed).toEqual([expect.objectContaining({ text: 'and keep the old one a week', answers: a.answer.answers, scope: 'T5', kind: 'answer' })])
    expect(a.drafts.getState().of('p')[replyDraft('T5')] || '').toBe('')
    expect(a.ended()).toBe(1)
  })
  it('the answer alone goes when nothing is written', () => {
    const a = page()
    a.box.send('p', model, 'T5', replyDraft('T5'), a.answer)
    expect(a.pushed).toEqual([expect.objectContaining({ text: '', answers: a.answer.answers, kind: 'answer' })])
  })
  it('words with nothing picked go as a reply, as before', () => {
    const a = page()
    a.drafts.getState().set('p', replyDraft('T5'), 'not sure yet')
    a.box.send('p', model, 'T5', replyDraft('T5'), null)
    expect(a.pushed).toEqual([expect.objectContaining({ text: 'not sure yet', scope: 'T5' })])
    expect(a.pushed[0].kind).toBeUndefined()
  })
  it('T908 r1525: a voice note stopped with Send takes the choices picked with it, as one answer', () => {
    const a = page()
    const key = replyDraft('T5')
    a.store.getState().setShown(key, 'T5')
    a.store.getState().addFile(key, { key: 'v1', f: 'f9.webm', name: 'voice 0-16.webm', mime: 'audio/webm', size: 9, ms: 16000 })
    const sender = new DraftSender({ box: a.box, boxStore: a.store, inputs: {} as never, docVoice: () => ({}) as never, model: () => model, picks: () => a.answer })
    sender.send('p', key)
    expect(a.pushed).toEqual([expect.objectContaining({ answers: a.answer.answers, scope: 'T5', kind: 'answer', files: [expect.objectContaining({ f: 'f9.webm' })] })])
    expect(a.ended()).toBe(1)
  })
})
