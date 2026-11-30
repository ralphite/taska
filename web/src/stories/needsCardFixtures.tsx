// The helpers NeedsCard's stories share: how each draws its part.
import type { StoryObj } from '@storybook/react-vite'
import { formOf, toggled } from '../model/askForm'
import { useState } from 'react'
import type { Task } from '../model/types'
import { Frames } from './Frames'
import { T, task, message, modelOf } from './fixtures'
import { noTaskEvents, talkEnv } from './taskFixtures'
import { NeedsCard } from '../features/task/NeedsCard'

type Story = StoryObj

export const proposal = message({ id: 5, kind: 'propose', text: 'Keep the filter in the export: the rows the list shows, and the filter in the file name.' })
export const report = message({ id: 6, text: 'Done: the export writes the rows the list shows. Tested with three filters.' })
/** What waits on you: an agent's question, with its session as the agent's messages have (T711). */
export const askOf = (text: string, by = 'claude-code') => ({ id: 7, kind: 'ask' as const, text, by, ses: 'Shop project work', files: [] })
export const you = message({ id: 9, by: 'you', kind: 'say', text: 'Only the filter, not the sort.' })

/** The card with what the page holds for it (stores.taskView): its question's choices picked, Change your decision and
 * its Cancel; deciding and sending show in the Actions panel. */
function LiveCard({ f, o, desk }: { f: Partial<Task>; o: { remodify?: boolean; picked?: number[] }; desk: boolean }) {
  const it = task({ n: 12, ...f })
  const [remodify, setRemodify] = useState(!!o.remodify)
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set(o.picked))
  // as the page picks: each question of the question its own picks (model/askForm, T910)
  const pick = (i: number) => setPicked(toggled(formOf(it.wait?.text ?? ''), picked, i))
  const on = { ...noTaskEvents, modify: () => setRemodify(true), cancelModify: () => setRemodify(false) }
  return <NeedsCard it={it} env={{ ...talkEnv(modelOf([it]), desk), choosing: { picked, pick } }} on={on} remodify={remodify} />
}
export const at = (f: Partial<Task>, o: { remodify?: boolean; picked?: number[] } = {}): Story => ({
  render: () => (
    <Frames phoneWidth={393} deskWidth={720}>
      {(layout) => (
        <div className="p-3">
          <LiveCard f={f} o={o} desk={layout === 'desk'} />
        </div>
      )}
    </Frames>
  ),
})
export const q = (text: string) => ({ thread: [message({ id: 7, kind: 'ask', text })], wait: askOf(text) })
export const approved = { status: 'open' as const, thread: [proposal], decided: { from: 'proposed' as const, to: 'open' as const, msg: 5, t: T } }
export const repliedOnProposal = { status: 'proposed' as const, talked: true, thread: [proposal, you] }
