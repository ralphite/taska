// Forms in a document (T910), one story for each state: the page's own facts (factsOf, with what you filled in) and
// DocView, whose paragraphs DocBlock draws (a form in its place), in the desktop's pane and the phone's sheet.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Doc } from '../../model/types'
import { Frames } from '../../stories/Frames'
import { CHOICES, CHOICES_SENT, doc } from '../../stories/docFixtures'
import { message } from '../../stories/fixtures'
import { many, one as oneOf, withForms, words } from '../../stories/formFixtures'
import { docAt, type DocHere } from '../../stories/docPage'

export default { title: 'UI/Document pane/Choices' } satisfies Meta
type Story = StoryObj

const one = (d: Doc, h: DocHere = {}): Story => ({ render: () => <Frames height={620} deskWidth={900} phoneWidth={393}>{(layout) => docAt(d, layout === 'desk', h)}</Frames> })

export const Checklist: Story = { ...one(CHOICES), name: 'Nothing ticked' }
/** Filled in here and not sent: how many wait, over the text; the phone sends them with that line's Send answers (it
 * has no box over a document, T643), the desktop with the box's line. */
export const TickedNotSent: Story = { ...one(CHOICES, { filled: { formats: { kind: 'many', picks: [0, 2] } } }), name: 'Ticked, not sent yet' }
/** Sent: quieter, Sent and Edit under the last form. */
export const Sent: Story = { ...one(CHOICES_SENT), name: 'Sent' }
/** Edit pressed: the forms can be answered again (Cancel leaves them as sent). */
export const SentChanging: Story = { ...one(CHOICES_SENT, { again: true }), name: 'Sent, being changed' }
/** The task's question pointed here, and you replied on the task instead of ticking. */
export const Skipped: Story = {
  ...one(CHOICES, { task: { thread: [message({ id: 31, kind: 'ask', text: 'Pick the formats in D14.', state: 'answered', answer: { values: {}, reply: 32, t: '' } }), message({ id: 32, by: 'you', kind: 'say', text: 'CSV is enough for now.' })] } }),
  name: 'Skipped: replied on the task instead',
}
// ---- more states (T639)
const SEVERAL = withForms('', [many('offer', 'Which should it offer?', ['CSV', 'Excel']), oneOf('when', 'And when?', ['This week', 'Next week']), words('why', 'Anything it must keep?')])
const MIXED = doc({ d: 14, title: 'Export formats', md: `# Export formats\n\n${SEVERAL.text}`, form: SEVERAL.form, blocks: [{ key: 'title', kind: 'heading', text: '# Export formats', comments: [] }, { key: 'm1', kind: 'code', text: SEVERAL.text, comments: [] }], detached: [], whole: [], resolved: {} })
/** several questions in one form: one to pick, any to pick, words */
export const WordsAndChoices: Story = { ...one(MIXED), name: 'Several questions in one form' }
