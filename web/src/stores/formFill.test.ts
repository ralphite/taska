// T910: a form filled in and not sent comes back after a reload, per project; what cannot be read is let go.
import { expect, test } from 'vitest'
import { createFormFillStore } from './formFill'
import { memoryStore } from './storage'
import { fillingOf, formSig, withFill } from '../model/forms'
import type { Question } from '../model/types'

const qs: Question[] = [{ id: 'a', type: 'one', ask: 'Redo it?', options: ['Yes', 'No'] }]

test('kept over a reload, per project; what cannot be read is let go', () => {
  const kv = memoryStore()
  const s = createFormFillStore(kv)
  s.getState().show('p')
  s.getState().set('m4', { sig: formSig(qs), filling: withFill(fillingOf(qs), 'a', { kind: 'one', pick: 1 }) })
  const again = createFormFillStore(kv)
  again.getState().show('p')
  expect(again.getState().drafts.m4.filling.a).toEqual({ kind: 'one', pick: 1 })
  again.getState().clear('m4')
  expect(createFormFillStore(kv).getState().drafts).toEqual({})
  kv.setJson('taska.forms.q', { m1: { sig: 'x', filling: { a: { kind: 'one', pick: 'no' } } } })
  again.getState().show('q')
  expect(again.getState().drafts).toEqual({})
})
