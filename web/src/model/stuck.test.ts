// T898 (Yadong r1526): a task marked in progress that no agent session is on shows Stuck, where its status shows.

import { describe, expect, test } from 'vitest'
import { message, task } from '../stories/fixtures'
import { shownStatus } from './needStates'

describe('Stuck (T898)', () => {
  test('in progress with nobody on it shows Stuck; with a session on it, In progress', () => {
    expect(shownStatus(task({ n: 1, status: 'doing', stuck: true }))).toEqual({ s: 'stuck', label: 'Stuck' })
    expect(shownStatus(task({ n: 1, status: 'doing' }))).toEqual({ s: 'doing', label: 'In progress' })
  })
  test('a question waiting on the user shows Needs you, not Stuck', () => {
    const ask = message({ id: 2, kind: 'ask', text: 'Which one?' })
    const asked = task({ n: 1, status: 'doing', stuck: true, thread: [ask], wait: { id: 2, kind: 'ask', text: ask.text, by: ask.by, files: [] } })
    expect(shownStatus(asked).s).toBe('wait')
  })
})
