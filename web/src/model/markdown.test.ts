// Taska's Markdown read into blocks (a form, T910, is a fenced block like any other: Taska says which), and the
// talk's rules.

import { describe, expect, it as test } from 'vitest'
import { task, message } from '../stories/fixtures'
import { blocks, listOf, plainQuote, withoutForms } from './markdown'
import { needOf, talkPlan } from './needStates'
import { versions } from './talk'

describe('blocks', () => {
  test('paragraphs keep their line breaks; a blank line starts another', () => {
    expect(blocks('one\ntwo\n\nthree')).toEqual([
      { kind: 'para', text: 'one\ntwo' },
      { kind: 'para', text: 'three' },
    ])
  })

  test('headings, quotes, code and tables stand alone', () => {
    const b = blocks('# Plan\n> a\n> b\n```\nx = 1\n```\n| A | B |\n|---|--:|\n| 1 | 2 |')
    expect(b.map((x) => x.kind)).toEqual(['heading', 'quote', 'code', 'table'])
    expect(b[0]).toEqual({ kind: 'heading', level: 1, text: 'Plan' })
    expect(b[1]).toEqual({ kind: 'quote', text: 'a\nb' })
    expect(b[2]).toEqual({ kind: 'code', text: 'x = 1', lang: '', fence: 0 })
    expect(blocks('```Mermaid\ngraph TD\n  A --> B\n```')).toEqual([{ kind: 'code', text: 'graph TD\n  A --> B', lang: 'mermaid', fence: 0 }])
    expect(b[3]).toEqual({ kind: 'table', head: ['A', 'B'], align: ['text-left', 'text-right'], rows: [['1', '2']] })
  })

  test('a list nests by two spaces a level; a line that goes on joins its task', () => {
    expect(listOf('- a\n  - b\n    more\n- c')).toEqual({
      ordered: false,
      tasks: [
        { text: 'a', subs: [{ ordered: false, tasks: [{ text: 'b more', subs: [] }] }] },
        { text: 'c', subs: [] },
      ],
    })
  })

  test('fenced blocks are counted from 0, in a list too, so a form is drawn where Taska says it is', () => {
    const t = '```sh\nls\n```\n\nPick:\n\n- point\n  ```form\n  {}\n  ```'
    expect(blocks(t).flatMap((b) => (b.kind === 'code' ? [[b.lang, b.fence]] : []))).toEqual([
      ['sh', 0],
      ['form', 1],
    ])
    // where no form is drawn (a line about it), a form says its questions
    expect(withoutForms('Two things:\n\n```form\n{}\n```', [{ at: 0, questions: [{ id: 'a', type: 'one', ask: 'Redo it?', options: ['Yes', 'No'] }] }])).toBe('Two things:\n\nRedo it?')
  })

  test('quotes read as words', () => {
    expect(plainQuote('**Bold** and `code`\n| a | b |')).toBe('Bold and code a · b')
  })
})

describe('the talk', () => {
  const form = [{ at: 0, questions: [{ id: 'f', type: 'one' as const, ask: 'Which?', options: ['CSV', 'Excel'] }] }]
  const ask = message({ id: 2, kind: 'ask', text: '```form\n…\n```', form, state: 'answered', answer: { values: { f: 1 }, reply: 3, t: '' } })
  const answer = message({ id: 3, by: 'you', kind: 'say', text: 'Which? → Excel', answers: [{ msg: 2, values: { f: 1 } }] })

  test('a form you answered holds Approve on its card; one on its way too', () => {
    expect(needOf(task({ n: 1, status: 'proposed', talked: true, thread: [ask, answer] })).state).toBe('onAnswer')
    const open = { ...ask, state: 'open' as const, answer: undefined }
    expect(needOf(task({ n: 1, status: 'proposed', talked: true, thread: [open] }), new Map([['m2', { f: 0 }]])).state).toBe('onAnswer')
  })

  test('your decision shows while it is the latest word', () => {
    const p = message({ id: 5, kind: 'propose', text: 'Do it' })
    const decided = task({ n: 1, status: 'open', thread: [p], decided: { from: 'proposed', to: 'open', msg: 5, t: '' } })
    expect(needOf(decided)).toMatchObject({ state: 'decided', dec: { to: 'open' } })
    expect(needOf({ ...decided, thread: [p, message({ id: 6, text: 'Started' })] }).state).toBe('none')
  })

  test('an input you edited, as its versions', () => {
    const v = versions([message({ id: 1, by: 'you', src: 'r1', text: 'Keep the filter' }), message({ id: 2, by: 'you', src: 'r1', text: 'r1 updated:\nKeep the filter and the sort' })])
    expect(v.get(2)).toEqual({ old: false, text: 'and the sort', label: 'added details' })
  })

  // T692 (r1113): the talk shows whole, no "Show earlier"; change only on Yadong's explicit word
  test('the whole talk shows, from its first message', () => {
    const long = task({ n: 1, thread: Array.from({ length: 12 }, (_, i) => message({ id: i + 1 })) })
    expect(talkPlan(long).thread.map((x) => x.id)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
  })
})
