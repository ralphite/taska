// T911 (Yadong r1530): the list is a tree, so a task dragged before or after a row goes beside it: under that row's
// parent (or on its own), with the ranks that put it there; Undo puts back both.
import { describe, expect, test } from 'vitest'
import { modelOf, task } from '../../stories/fixtures'
import type { Command } from '../../model/commands'
import { TaskActions, type TaskActionsDeps } from './taskActions'

function setup() {
  const m = modelOf([
    task({ n: 33, status: 'open', when: 'now', group: true }),
    task({ n: 76, status: 'open', when: 'now', group: true }),
    task({ n: 85, status: 'doing', when: 'now', parent: 76 }),
    task({ n: 86, status: 'review', when: 'now', parent: 85 }),
    task({ n: 90, status: 'review', when: 'now', parent: 85 }),
  ])
  const sent: Command[][] = []
  const undos: (() => Promise<boolean>)[] = []
  const deps = {
    slug: () => 'p',
    model: () => m,
    runner: { change: (_s: string, c: Command | readonly Command[]) => (sent.push([c].flat()), Promise.resolve(true)) },
    toasts: { show: (_t: string, undo?: () => Promise<boolean>) => void (undo && undos.push(undo)) },
  } as unknown as TaskActionsDeps
  return { actions: new TaskActions(deps), sent, undos }
}

const parentOf = (cs: Command[]) => cs.flatMap((c) => (c.op === 'set' && 'parent' in c.f ? [c.f.parent] : []))

describe('a task dragged before or after a row', () => {
  test('under another parent: it goes beside that row, under the same parent as it', async () => {
    const { actions, sent, undos } = setup()
    await actions.reorder(86, 33, false)
    expect(parentOf(sent[0])).toEqual(['none'])
    expect(sent[0].some((c) => c.op === 'set' && c.ref.endsWith('86') && 'rank' in c.f)).toBe(true)
    await undos[0]()
    expect(parentOf(sent[1])).toEqual(['85'])
  })

  test('under the same parent: only the order changes', async () => {
    const { actions, sent } = setup()
    await actions.reorder(90, 86, false)
    expect(parentOf(sent[0])).toEqual([])
    expect(sent[0].length).toBeGreaterThan(0)
  })
})
