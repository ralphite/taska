// An agent's question answered: with a choice, a checklist, your own words; the pointer on it; Approve beside it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Frames } from '../../stories/Frames'
import { T, task, message } from '../../stories/fixtures'
import { talkOf } from '../../stories/taskPage'
import { CHECKS, answerWith, answered, ask, at, repliedTo } from '../../stories/talkQuestionFixtures'
import { many, one, withForms, words } from '../../stories/formFixtures'

const SEVERAL = withForms('Two things before I ship:', [
  one('fallback', 'Keep the old page as a fallback?', ['Yes', 'No']),
  one('today', 'Ship it today?', ['Yes', 'No']),
  many('where', 'Where should I check it first?', ['Phone', 'Desktop', 'Tablet']),
  words('note', 'Anything else before it goes?'),
])

export default { title: 'UI/Task pane/Talk/Message/Question/Answered' } satisfies Meta
type Story = StoryObj

export const Answered = at(answered)
export const AnsweredPointerOnItModify: Story = { ...at(answered), name: 'Pointer on it: Edit', parameters: { pseudo: { hover: ['.group\\/form'] } } }
export const ChecklistAnswered: Story = { ...at(answerWith(ask(CHECKS), { formats: [0, 2] })), name: 'A checklist answered' }
/** T910: several questions answered, each its own value; your words with them show as your message */
export const SeveralAnsweredWithWords: Story = { ...at(answerWith(ask(SEVERAL), { fallback: 0, today: 1, where: [0, 1], note: 'Keep the old page a week.' }, 'And tell me when it is out.')), name: 'Several questions answered, with your words' }
export const NoChoicesAnsweredByYourWords: Story = { ...at(repliedTo(ask('Should the old export stay for a while?'), 'A week, then remove it.')), name: 'No choices, answered by your words' }
export const AnsweredApproveBesideIt: Story = { ...at(answered, { status: 'proposed', by: 'claude-code' }), name: 'Approve beside it' }
/** the desktop (the phone has no pointer) */
export const AnsweredPointerOnApprove: Story = {
  render: () => <Frames phone={false} deskWidth={720}>{() => talkOf(task({ n: 12, thread: answered, status: 'proposed', by: 'claude-code' }), true)}</Frames>,
  name: 'Pointer on Approve',
  parameters: { pseudo: { hover: ['section button:has(svg):not(:disabled)'] } },
}
// ---- more states (T639): answered, and then the proposal approved or the work accepted
const proposal = message({ id: 3, kind: 'propose', text: 'Keep the filter in the export file name.' })
const report = message({ id: 3, text: 'Done: the export keeps the filter.' })
export const AnsweredThenApproved: Story = {
  ...at([proposal, ...answered], { status: 'open', decided: { from: 'proposed', to: 'open', msg: 4, t: T } }),
  name: 'Then the proposal approved',
}
export const AnsweredThenAccepted: Story = {
  ...at([report, ...answered], { status: 'done', decided: { from: 'review', to: 'done', msg: 4, t: T } }),
  name: 'Then the work accepted',
}
