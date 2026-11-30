// A question you replied to instead, not answered and asked again, taken back by the agent.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { message } from '../../stories/fixtures'
import { ASK, FORM, ask, at, later, repliedTo, waits } from '../../stories/talkQuestionFixtures'
import { one, withForms } from '../../stories/formFixtures'

const AGAIN = withForms('Still: which format?', [one('format', 'Format?', ['CSV', 'Excel'])])

export default { title: 'UI/Task pane/Talk/Message/Question/Not answered with a choice' } satisfies Meta
type Story = StoryObj

export const SkippedYouRepliedInstead: Story = { ...at(repliedTo(ask(), 'Whichever is quicker.'), { talked: true }), name: 'Skipped: you replied instead' }
export const PointingToADocumentYouRepliedInstead: Story = {
  ...at(repliedTo(ask('Pick the formats in D14.'), 'Whichever is quicker.'), { talked: true }, { docs: [FORM] }),
  name: 'Question pointing to a document, you replied instead',
}
export const NotAnsweredAskedAgainLater: Story = {
  ...at([{ ...ask(ASK, 4), state: 'withdrawn' }, { ...ask(AGAIN, 6), t: later(30) }], waits(AGAIN, 6)),
  name: 'Not answered, asked again later',
}
export const TakenBackByTheAgent: Story = { ...at([{ ...ask(), state: 'withdrawn' }, { ...message({ id: 5, kind: 'withdraw', text: 'Found it in the notes: CSV.' }), t: later(3) }]), name: 'Taken back by the agent' }
