// T899: a copy kept in another format (an older page's) is not drawn (T859), but Taska is asked only what changed since
// it; what then shows is Taska's newest view. A copy in this page's format draws at once.

import { describe, expect, it } from 'vitest'
import type { TaskaApi } from '../api/taska'
import type { ServerCopy } from '../model/project'
import type { ViewAnswer } from '../model/types'
import type { CopyCache } from './cache'
import { ProjectSync, type Presence } from './projectSync'

const copy = (cursor: string) => ({ cursor, tasks: new Map(), inputs: new Map(), docs: new Map(), voices: new Map(), facts: {}, server: {}, at: 0 }) as unknown as ServerCopy
const presence: Presence = { hidden: () => false, focused: () => true, nap: async () => {}, blurred: () => new Promise(() => {}), watch: () => () => {} }

async function open(draw: boolean) {
  const asked: (string | null)[] = []
  const shown: [string, boolean][] = []
  const api = {
    view: async (_s: string, cursor: string | null) => {
      asked.push(cursor)
      return { cursor: 'new', full: false, tasks: [], inputs: [], docs: [], voices: [] } as unknown as ViewAnswer
    },
    changes: (_s: string, _c: string, _w: number, signal?: AbortSignal) => new Promise((_, no) => signal?.addEventListener('abort', () => no(new Error('stop')))),
  } as unknown as TaskaApi
  const cache: CopyCache = { get: async () => ({ copy: copy('old'), draw }), put: () => {}, forget: async () => {} }
  const sync = new ProjectSync('demo', api, cache, { copy: (_s, c, fresh) => void shown.push([c.cursor, fresh]), reach: () => {}, keyNeeded: () => {}, gone: () => {} }, presence)
  await sync.start()
  sync.close()
  return { asked, shown }
}

describe('opening a project with a copy kept', () => {
  it('draws a copy in this format at once, then what changed', async () => {
    const { asked, shown } = await open(true)
    expect(asked).toEqual(['old'])
    expect(shown).toEqual([['old', false], ['new', true]])
  })

  it('does not draw a copy in another format, and still asks only what changed since it', async () => {
    const { asked, shown } = await open(false)
    expect(asked).toEqual(['old'])
    expect(shown).toEqual([['new', true]])
  })
})
