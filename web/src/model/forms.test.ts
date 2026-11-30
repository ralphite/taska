// T910 (r1528, D166): a form on the page is what Taska read; each question keeps its own state (a one question holds
// at most one pick by its shape), and the values and their words are Taska's own (the FORMS cases, from the server).
import { describe, expect, test } from 'vitest'
import { FORMS } from './ruleCases.gen'
import { answerLines, fillingOf, formNow, formSig, questionsOf, tapped, valuesOf, withFill, type Filling } from './forms'
import type { Question } from './types'

const qs: Question[] = [
  { id: 'a', type: 'one', ask: 'Redo it?', options: ['Yes', 'No'] },
  { id: 'b', type: 'one', ask: 'And the copy?', options: ['Yes', 'No'] },
  { id: 'c', type: 'many', ask: 'Which?', options: ['Unit', 'Browser'] },
]

describe('answering a form', () => {
  test('a pick in one question never changes another, even with the same words (r1528)', () => {
    let f: Filling = fillingOf(qs)
    f = withFill(f, 'a', tapped(f.a, 0))
    f = withFill(f, 'b', tapped(f.b, 1))
    f = withFill(f, 'a', tapped(f.a, 1)) // another option of a one question replaces its pick
    expect(valuesOf(qs, f)).toEqual({ a: 1, b: 1 })
    f = withFill(f, 'c', tapped(f.c, 1))
    f = withFill(f, 'c', tapped(f.c, 0))
    expect(valuesOf(qs, f)).toEqual({ a: 1, b: 1, c: [0, 1] })
    f = withFill(f, 'b', tapped(f.b, 1)) // tapped again: none (T835)
    expect(valuesOf(qs, f)).toEqual({ a: 1, c: [0, 1] })
  })

  test("the server's own cases: the same values, said in the same words", () => {
    for (const c of FORMS) {
      const q = questionsOf(c.ask.form)
      let f = fillingOf(q)
      for (const [id, v] of c.taps) {
        const now = f[id]
        f = withFill(f, id, now.kind === 'text' ? { kind: 'text', words: String(v) } : tapped(now, Number(v)))
      }
      expect(valuesOf(q, f), c.name).toEqual(c.ask.answer?.values)
      expect(answerLines(q, valuesOf(q, f)).join('\n'), c.name).toBe(c.reply.split('\n\n')[0])
      expect(c.ask.state, c.name).toBe('answered')
    }
  })

  test('what a form shows: on its way first, then what Taska has, else what you filled in for these questions', () => {
    const mine = { sig: formSig(qs), filling: withFill(fillingOf(qs), 'a', { kind: 'one', pick: 0 }) }
    expect(formNow(qs, undefined, mine, false, null).filling?.a).toEqual({ kind: 'one', pick: 0 })
    expect(formNow(qs, { values: { a: 1 } }, mine, false, null)).toMatchObject({ filling: null, done: { a: 1 } })
    expect(formNow(qs, { values: { a: 1 } }, undefined, true, null).filling?.a).toEqual({ kind: 'one', pick: 1 }) // Edit
    expect(formNow(qs, undefined, mine, false, { a: 1 })).toMatchObject({ filling: null, done: { a: 1 }, going: true })
    const other = { sig: formSig([qs[0]]), filling: mine.filling } // kept for other questions: not brought back
    expect(formNow(qs, undefined, other, false, null).filling?.a).toEqual({ kind: 'one', pick: null })
  })
})
