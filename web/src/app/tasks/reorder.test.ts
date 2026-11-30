// T911, T913 (Yadong r1530 r1534): the list is a tree, so a task dragged before or after a row goes beside it: under
// the parent the list drew that row under (or on its own). One move is sent, the server works out the ranks; Undo
// puts back the ranks it changed and the parent.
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
    toasts: {
      undoable: (_l: string, run: () => Promise<boolean>) => ({ run }),
      show: (_t: string, undo?: { run: () => Promise<boolean> } | null) => void (undo && undos.push(undo.run)),
      forget: () => {},
    },
  } as unknown as TaskActionsDeps
  return { actions: new TaskActions(deps), sent, undos }
}

const moveOf = (cs: Command[]) => {
  const c = cs[0]
  return cs.length === 1 && c.op === 'move' ? c : null
}

describe('a task dragged before or after a row', () => {
  test('under another parent: it goes beside that row, under the same parent as it', async () => {
    const { actions, sent, undos } = setup()
    await actions.reorder(86, 33, false, null)
    expect(moveOf(sent[0])).toEqual({ op: 'move', ref: 'T086', to: 'T033', after: false, parent: null })
    await undos[0]()
    const back = moveOf(sent[1])
    expect(back?.parent).toBe('T085')
    expect(back?.back?.T086).toBe(null)
  })

  test('under the same parent: only the order changes', async () => {
    const { actions, sent, undos } = setup()
    await actions.reorder(90, 86, false, 85)
    expect(moveOf(sent[0])).toEqual({ op: 'move', ref: 'T090', to: 'T086', after: false, parent: 'T085' })
    await undos[0]()
    expect(moveOf(sent[1]) && 'parent' in (moveOf(sent[1]) as object)).toBe(false)
  })
})
