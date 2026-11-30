// The helpers NeedsCard's stories share: how each draws its part.
import type { StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { askTarget, fillingOf, formSig, goingOf, questionsOf, type Filling } from '../model/forms'
import { phaseIn, type OutPhase } from '../model/outgoingStates'
import type { FormBlock, Question, Task, Values } from '../model/types'
import { Frames } from './Frames'
import { T, task, message, modelOf } from './fixtures'
import { noTaskEvents, talkEnv } from './taskFixtures'
import { useLiveForms, withForms } from './formFixtures'
import { NeedsCard } from '../features/task/NeedsCard'

type Story = StoryObj

export const proposal = message({ id: 5, kind: 'propose', text: 'Keep the filter in the export: the rows the list shows, and the filter in the file name.' })
export const report = message({ id: 6, text: 'Done: the export writes the rows the list shows. Tested with three filters.' })
/** What waits on you: an agent's question, with its session as the agent's messages have (T711). */
export const askOf = (text: string, by = 'claude-code', form: FormBlock[] = []) => ({ id: 7, kind: 'ask' as const, text, by, ses: 'Shop project work', files: [], form })
export const you = message({ id: 9, by: 'you', kind: 'say', text: 'Only the filter, not the sort.' })

/** The card with what the page holds for it: its question's form as you fill it in (each question its own state,
 * T910; `filled`: filled in already), Change your decision and its Cancel; deciding and sending show in the Actions
 * panel. */
type CardOpts = { remodify?: boolean; filled?: Filling; going?: { values: Values; phase: OutPhase } }
function LiveCard({ f, o, desk }: { f: Partial<Task>; o: CardOpts; desk: boolean }) {
  const it = task({ n: 12, ...f })
  const [remodify, setRemodify] = useState(!!o.remodify)
  const asked = it.thread.find((x) => x.id === it.wait?.id)
  const qs = questionsOf(asked?.form)
  // your answer on its way (T912), and where it is
  const answers = o.going && asked ? [{ msg: asked.id, values: o.going.values }] : []
  const card = o.going ? phaseIn(o.going.phase, 'card') : null
  const live = useLiveForms(o.filled && asked ? { [askTarget(asked.id)]: { sig: formSig(qs), filling: { ...fillingOf(qs), ...o.filled } } } : {}, undefined, Object.fromEntries(goingOf(answers)))
  const on = { ...noTaskEvents, modify: () => setRemodify(true), cancelModify: () => setRemodify(false), fill: live.fill, reask: live.reask, cancelReask: live.cancelReask }
  return (
    <NeedsCard it={it} env={talkEnv(modelOf([it]), desk, { form: live.form })} on={on} remodify={remodify} going={answers.length ? goingOf(answers) : null} rowGoing={card && answers.length ? { q: 'q1', answers, card } : null} />
  )
}
export const at = (f: Partial<Task>, o: CardOpts = {}): Story => ({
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
/** An agent's open question: its words, and its forms (each a list of questions) after them. */
export function q(words: string, ...blocks: Question[][]) {
  const { text, form } = withForms(words, ...blocks)
  return { thread: [message({ id: 7, kind: 'ask', text, form, state: 'open' })], wait: askOf(text, 'claude-code', form) }
}
export const approved = { status: 'open' as const, thread: [proposal], decided: { from: 'proposed' as const, to: 'open' as const, msg: 5, t: T } }
export const repliedOnProposal = { status: 'proposed' as const, talked: true, thread: [proposal, you] }
