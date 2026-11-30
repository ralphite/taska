// T910 (r1528): a question with two choice groups is a form of two questions; a pick in one never changes the other.
import { describe, expect, test } from 'vitest'
import { answerText, complete, formOf, pickedOf, pickedWords, toggled } from './askForm'
import { answerOf, answerPicks } from './talk'
import { message } from '../stories/fixtures'

const two = 'Two things:\n\nKeep the old page?\n- ( ) Yes\n- ( ) No\n\nShip today?\n- ( ) Yes\n- ( ) No'
const mixed = 'Which size?\n- ( ) Small\n- ( ) Large\n- [ ] Phone\n- [ ] Desk'

describe('a question as a form', () => {
  test('each choice group is a question with its words, kind and options', () => {
    expect(formOf(two)).toEqual([
      { prompt: 'Keep the old page?', multi: false, options: ['Yes', 'No'], base: 0 },
      { prompt: 'Ship today?', multi: false, options: ['Yes', 'No'], base: 2 },
    ])
    // a pick-one run next to a pick-any run is two questions
    expect(formOf(mixed).map((q) => [q.multi, q.options])).toEqual([
      [false, ['Small', 'Large']],
      [true, ['Phone', 'Desk']],
    ])
  })

  test('a pick in the second question keeps the first one (r1528)', () => {
    const f = formOf(two)
    let p = toggled(f, new Set(), 0) // Yes to the first
    p = toggled(f, p, 3) // No to the second
    expect([...p].sort()).toEqual([0, 3])
    expect(complete(f, p)).toBe(true)
    p = toggled(f, p, 1) // the first changed to No: only the first changes
    expect([...p].sort()).toEqual([1, 3])
    p = toggled(f, p, 1) // tapped again: unpicked (T835)
    expect([...p]).toEqual([3])
  })

  test('pick-any ticks stay when a pick-one question next to them is answered', () => {
    const f = formOf(mixed)
    let p = toggled(f, new Set(), 2)
    p = toggled(f, p, 3)
    p = toggled(f, p, 1)
    expect([...p].sort()).toEqual([1, 2, 3])
  })

  test('the answer names each question, and reads back to the same picks even with the same words', () => {
    const f = formOf(two)
    const p = new Set([0, 3])
    const text = answerText(f, p)
    expect(text).toBe('- Keep the old page? → ✓ Yes\n- Ship today? → ✓ No')
    expect([...pickedOf(f, text)].sort()).toEqual([0, 3])
    expect(pickedWords(f, p)).toEqual(['Yes', 'No'])
    // one question: "✓ option" lines, as before
    const one = formOf('Format?\n- [ ] CSV\n- [ ] Excel')
    expect(answerText(one, new Set([0, 1]))).toBe('✓ CSV\n✓ Excel')
    expect([...pickedOf(one, '✓ Excel')]).toEqual([1])
  })

  test('an answered question shows each question its own pick', () => {
    const ask = message({ id: 1, kind: 'ask', text: two })
    const reply = message({ id: 2, by: 'you', kind: 'say', text: '- Keep the old page? → ✓ Yes\n- Ship today? → ✓ No' })
    expect([...(answerPicks([ask, reply], ask) ?? [])].sort()).toEqual([0, 3])
    expect(answerOf([ask, reply], ask)).toEqual(['Yes', 'No'])
    expect(answerPicks([ask], ask)).toBeNull()
  })
})
