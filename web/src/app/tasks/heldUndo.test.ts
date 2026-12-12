// T939 (D169): approving an agent's held change applies it and makes the task done at once; Undo right after takes all
// of it back (the server reverts the approval's whole changeset), not "changed since".
import { expect, test } from 'vitest'
import { modelOf, task } from '../../stories/fixtures'
import type { Command } from '../../model/commands'
import { TaskActions, type TaskActionsDeps } from './taskActions'

test('Undo after approving a held change sends the revert', async () => {
  const m = modelOf([task({ n: 13, status: 'proposed', when: 'now' })])
  const sent: Command[][] = []
  const undos: (() => Promise<boolean>)[] = []
  const shown: string[] = []
  const deps = {
    slug: () => 'p',
    model: () => m,
    runner: { change: (_s: string, c: Command | readonly Command[]) => (sent.push([c].flat()), Promise.resolve(true)) },
    toasts: {
      undoable: (_l: string, run: () => Promise<boolean>) => ({ run }),
      show: (t: string, undo?: { run: () => Promise<boolean> } | null) => void (shown.push(t), undo && undos.push(undo.run)),
      forget: () => {},
    },
    ui: { getState: () => ({ hold: () => {}, dropHeld: () => {} }) },
    held: () => {},
    listKey: () => 'list',
    openTask: () => null,
    desk: () => true,
    undoSeq: () => 14886,
    noteWith: () => false,
  } as unknown as TaskActionsDeps
  const actions = new TaskActions(deps)
  await actions.change(13, 'status', 'open')
  ;(m.byN.get(13) as { status: string }).status = 'done' // the server applied the held change
  await undos[0]()
  expect(sent[1]).toEqual([{ op: 'revert', seq: 14886 }])
  expect(shown.some((t) => t.includes('changed since'))).toBe(false)
})
