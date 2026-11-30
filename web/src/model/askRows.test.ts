// T749 (D132), T910: an agent's asks in a row are one card; your answer to some of them names them with their values,
// the others still wait (their records say so); anything said after the row answers them all.
import { describe, expect, test } from 'vitest'
import { task, message } from '../stories/fixtures'
import { NEED_STATES, needOf, talkPlan } from './needStates'
import { answerOf, askRows, onlyAnswers } from './talk'
import type { FormBlock } from './types'

const one: FormBlock[] = [{ at: 0, questions: [{ id: 'turn', type: 'one', ask: 'Turn the page by itself?', options: ['Yes', 'No'] }] }]
const many: FormBlock[] = [{ at: 0, questions: [{ id: 'where', type: 'many', ask: 'Which ones?', options: ['Phone', 'Desk'] }] }]
const a = message({ id: 1, kind: 'ask', text: '```form\n…\n```', form: one, state: 'answered', answer: { values: { turn: 0 }, reply: 4, t: '' } })
const b = message({ id: 2, kind: 'ask', text: '```form\n…\n```', form: many, state: 'answered', answer: { values: { where: [0, 1] }, reply: 4, t: '' } })
const c = message({ id: 3, kind: 'ask', text: 'What else?', state: 'open' })
const part = message({ id: 4, by: 'you', kind: 'say', text: 'Turn the page by itself? → Yes\nWhich ones? → Phone · Desk', answers: [{ msg: 1, values: { turn: 0 } }, { msg: 2, values: { where: [0, 1] } }] })

describe('questions in a row', () => {
  test('asks one after another are a row; anything else between ends it, and one alone is no row', () => {
    expect(askRows([a, b, c]).map((r) => r.map((x) => x.id))).toEqual([[1, 2, 3]])
    expect(askRows([a, message({ id: 9, text: 'On it' }), b])).toEqual([])
    expect(askRows([a, b, part, c]).map((r) => r.map((x) => x.id))).toEqual([[1, 2, 3]])
    expect(askRows([a, { ...b, state: 'withdrawn' }, c])).toEqual([]) // one taken back ends the row
  })

  test('what each was answered is its record; one on its way counts first', () => {
    expect(answerOf(a)?.values).toEqual({ turn: 0 })
    expect(answerOf(b)?.values).toEqual({ where: [0, 1] })
    expect(answerOf(c)).toBeNull()
    expect(answerOf(c, new Map([['m3', { note: 'A long one' }]]))?.values).toEqual({ note: 'A long one' })
  })

  test('a reply that only answers shows on the cards; one with your own words shows itself', () => {
    expect(onlyAnswers(part)).toBe(true)
    expect(onlyAnswers({ ...part, note: 'and more' })).toBe(false)
  })

  test('the card goes where the last of the row is, even when an earlier one is what still waits', () => {
    const it = task({ n: 1, thread: [a, { ...b, state: 'open', answer: undefined }, c], wait: { id: 2, kind: 'ask', text: b.text, by: b.by, files: [] } })
    expect(talkPlan(it).cardId).toBe(3)
  })
  test('approved before answering: once all are answered, Approved stays on the row card (T749 QA)', () => {
    const done = { ...c, state: 'answered' as const, answer: { values: {}, words: 'x', reply: 5, t: '' } }
    const it = task({ n: 1, status: 'open', talked: true, thread: [a, b, done, part], decided: { from: 'proposed', to: 'open', msg: 3, t: '' } })
    expect(needOf(it).state).toBe('decidedOnAnswer')
    expect(NEED_STATES[needOf(it).state].card).toBe('onQuestion')
  })
})
