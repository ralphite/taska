// The card while you answer: a choice picked, several questions in one form, you replied on a proposal or commented
// on finished work's document.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { T } from '../../stories/fixtures'
import { at, proposal, q, repliedOnProposal, report } from '../../stories/needsCardFixtures'
import { many, one, words } from '../../stories/formFixtures'

export default { title: 'UI/Task pane/Talk/Needs-you card/While you answer' } satisfies Meta
type Story = StoryObj

const FORMAT = one('format', 'Which format should the export use?', ['CSV', 'Excel'])

// ---- more states (T636)
export const QuestionAChoicePicked: Story = { ...at(q('', [FORMAT]), { filled: { format: { kind: 'one', pick: 0 } } }), name: 'Question, a choice picked' }
/** T912: sent, Taska does not have it yet: what you picked, and Sending… where the time goes */
export const AnswerSending: Story = { ...at(q('', [FORMAT]), { going: { values: { format: 0 }, phase: 'sending' } }), name: 'Your answer on its way' }
/** T912: Taska said no: Not sent in red; Retry, Edit (your picks back to change) and × are on the line over the box */
export const AnswerNotSent: Story = { ...at(q('', [FORMAT]), { going: { values: { format: 0 }, phase: 'notSent' } }), name: 'Your answer not sent' }
/** T910 (r1528): one form, several questions, each its own state: a pick in one never changes another, even with the
 * same words (Yes to the first, No to the second; tap to try); one to pick, any to pick and words together. Sent, the
 * answer names each question's value. */
export const SeveralQuestionsInOne: Story = {
  ...at(
    q('Two things before I ship:', [
      one('fallback', 'Keep the old page as a fallback?', ['Yes', 'No']),
      one('today', 'Ship it today?', ['Yes', 'No']),
      many('where', 'Where should I check it first?', ['Phone', 'Desktop', 'Tablet']),
      words('note', 'Anything else before it goes?'),
    ]),
    { filled: { fallback: { kind: 'one', pick: 0 }, today: { kind: 'one', pick: 1 }, where: { kind: 'many', picks: [0, 1] } } },
  ),
  name: 'Several questions in one form, each its own answer',
}
/** T910: two form blocks with words between them, in one ask: still one answer, a value per question */
export const TwoFormsWithWordsBetween: Story = {
  ...at(q('First the file:', [one('format', 'Which format?', ['CSV', 'Excel'])], [one('when', 'Then: export now or tonight?', ['Now', 'Tonight'])])),
  name: 'Two forms with words between',
}
export const ProposalYouReplied: Story = { ...at(repliedOnProposal), name: 'Proposal, you replied' }
export const ProposalYouRepliedPointerOnApprove: Story = {
  ...at(repliedOnProposal),
  name: 'Proposal, you replied, pointer on Approve',
  parameters: { pseudo: { hover: ['button'] } },
}
/** Words on a task in review set it back to open (T606); a comment on one of its documents still answers it here. */
export const FinishedYouCommented: Story = { ...at({ status: 'review', talked: true, thread: [report] }), name: 'Finished, you commented on its document' }
/** you approved the proposal while its question still waits: ✓ Approve beside Send answer */
export const ApprovedQuestionWaits: Story = {
  ...at({ status: 'open', ...q('', [FORMAT]), thread: [proposal, ...q('', [FORMAT]).thread], decided: { from: 'proposed', to: 'open', msg: 7, t: T } }),
  name: 'Proposal approved, its question still waits',
}
/** T728 #3: approved while a question in words still waits: ✓ Approved stays where Approve was, beside ↓ Answer below
 * (it went before; r1003) */
export const ApprovedWordsQuestionWaits: Story = {
  ...at({ status: 'open', ...q('Should the file name say the filter too?'), thread: [proposal, ...q('Should the file name say the filter too?').thread], decided: { from: 'proposed', to: 'open', msg: 7, t: T } }),
  name: 'Proposal approved, its question in words still waits',
}
/** a proposal with a question in words: Approve beside it; A answers it, as the row's Answer does (T728 #3) */
export const ProposalWordsQuestion: Story = {
  ...at({ status: 'proposed', ...q('Should the file name say the filter too?'), thread: [proposal, ...q('Should the file name say the filter too?').thread] }),
  name: 'Proposal, a question in words waits',
}
