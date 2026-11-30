// Yadong's rule (T835, r1430): in a question of one choice, the one picked, tapped again, is unpicked, so a slip can
// be taken back. Changing it needs his word. The tapping is model/askForm's (T910); the store keeps the picks.
import { describe, expect, it } from 'vitest'
import { formOf, toggled } from '../model/askForm'
import { createTaskViewStore } from './taskView'
import { memoryStore } from './storage'

describe('picking choices', () => {
  const one = formOf('Go?\n- ( ) yes\n- ( ) no')
  const many = formOf('Which?\n- [ ] yes\n- [ ] no')
  const labels = ['yes', 'no']
  const tap = (s: ReturnType<typeof createTaskViewStore>, form: typeof one, i: number) => s.getState().pick(1, toggled(form, s.getState().choice?.picked ?? new Set(), i), labels)

  it('one choice: another replaces it; the one picked, tapped again, is unpicked', () => {
    const s = createTaskViewStore(memoryStore())
    tap(s, one, 0)
    expect([...s.getState().choice!.picked]).toEqual([0])
    tap(s, one, 1)
    expect([...s.getState().choice!.picked]).toEqual([1])
    tap(s, one, 1)
    expect(s.getState().choice!.picked.size).toBe(0)
  })
  it('many: each tap ticks or unticks', () => {
    const s = createTaskViewStore(memoryStore())
    tap(s, many, 0)
    tap(s, many, 1)
    tap(s, many, 0)
    expect([...s.getState().choice!.picked]).toEqual([1])
  })
  it('the picks come back after a reload by their numbers, with the choices they were picked from (T910)', () => {
    const kv = memoryStore()
    const s = createTaskViewStore(kv)
    s.getState().show('p')
    s.getState().pick(1, new Set([0, 3]), ['Yes', 'No', 'Yes', 'No'])
    const again = createTaskViewStore(kv)
    again.getState().show('p')
    expect(again.getState().kept).toEqual({ n: 1, picked: [0, 3], labels: ['Yes', 'No', 'Yes', 'No'] })
  })
})
