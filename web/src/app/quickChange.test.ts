// T917 (D165 part 6, Yadong r1534): every one-tap change is told one way. Nothing to change: nothing is sent or
// said. Taska says no: the toast's Undo and the row held still are taken back, and Undo then sends nothing.
import { describe, expect, test } from 'vitest'
import type { Command } from '../model/commands'
import { quickChange, type QuickDeps } from './quickChange'

function setup(ok: boolean) {
  const sent: Command[][] = []
  const said: string[] = []
  const steps: { run: () => Promise<boolean> }[] = []
  const forgot: unknown[] = []
  const d = {
    runner: {
      change: (_s: string, c: readonly Command[], _w: string, o: { needed?: () => boolean } = {}) =>
        Promise.resolve().then(() => {
          if (o.needed && !o.needed()) return true
          sent.push([...c])
          return ok
        }),
    },
    toasts: {
      undoable: (_l: string, run: () => Promise<boolean>) => {
        const step = { run }
        steps.push(step)
        return step
      },
      show: (t: string) => void said.push(t),
      forget: (s: unknown) => void forgot.push(s),
    },
  } as unknown as QuickDeps
  return { d, sent, said, steps, forgot }
}

const change = (commands: Command[], drop = () => {}) => ({
  slug: 'p',
  commands,
  sending: 'archiving 1 task',
  said: 'Archived 1 task',
  drop,
  back: { commands: (): Command[] => [{ op: 'archive', refs: ['T1'], on: false }], said: 'Put back 1 task', sending: 'unarchiving 1 task' },
})
const archive: Command[] = [{ op: 'archive', refs: ['T1'], on: true }]

describe('a one-tap change', () => {
  test('with nothing to change, nothing is sent or said', async () => {
    const { d, sent, said, steps } = setup(true)
    expect(await quickChange(d, change([]))).toBe(true)
    expect([sent, said, steps]).toEqual([[], [], []])
  })

  test('saved: said at once with Undo, and Undo puts it back', async () => {
    const { d, sent, said, steps } = setup(true)
    expect(await quickChange(d, change(archive))).toBe(true)
    expect(said).toEqual(['Archived 1 task'])
    await steps[0].run()
    expect(said.at(-1)).toBe('Put back 1 task')
    expect(sent.at(-1)).toEqual([{ op: 'archive', refs: ['T1'], on: false }])
  })

  test('refused: its Undo and the held row are taken back, and Undo sends nothing', async () => {
    const { d, sent, steps, forgot } = setup(false)
    let dropped = 0
    expect(await quickChange(d, change(archive, () => void dropped++))).toBe(false)
    expect(forgot).toEqual([steps[0]])
    expect(dropped).toBe(1)
    await steps[0].run()
    expect(sent).toEqual([archive])
  })
})
