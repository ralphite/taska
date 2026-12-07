// T859 (Yadong r1461): switching to a project not opened for a while left the desktop blank until a reload. The page
// drew the copy this browser kept before T855, whose tasks had a type and no tags, and threw on what was not there.
// T899 (Yadong r1553): a copy was then used only by the page build that kept it, so each Taska update made every
// project wait for the network again. A copy is drawn by a page in the same format (how it holds Taska's data); one
// in another format is only where Taska goes on from.

import { describe, expect, it } from 'vitest'
import { keptCopy, type Stored } from './cache'

const stored = (format?: string): Stored => ({ format, cursor: 'c1', tasks: [], inputs: [], docs: [], voices: [], facts: {} as Stored['facts'], server: {} as Stored['server'] })

describe('the copy this browser kept', () => {
  it('is drawn by a page in the format that kept it, whatever its build', () => {
    expect(keptCopy(stored('f1'), 'f1', 5)).toMatchObject({ draw: true, copy: { cursor: 'c1', at: 5 } })
  })

  it('is not drawn in another format, nor when kept before copies said theirs, but Taska goes on from it', () => {
    expect(keptCopy(stored('f0'), 'f1', 5)).toMatchObject({ draw: false, copy: { cursor: 'c1' } })
    expect(keptCopy(stored(), 'f1', 5)).toMatchObject({ draw: false, copy: { cursor: 'c1' } })
    expect(keptCopy(stored('f1'), '', 5)?.draw).toBe(false)
    expect(keptCopy(null, 'f1', 5)).toBeNull()
  })
})
