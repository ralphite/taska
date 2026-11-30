// An agent's ask as its card shows it (T910): its words with each form in its place, being answered (tap: each
// question its own), answered, or only words.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Frames, States } from '../../stories/Frames'
import { message, modelOf, task } from '../../stories/fixtures'
import { many, one, useLiveForms, withForms, words } from '../../stories/formFixtures'
import { noTaskEvents, talkEnv } from '../../stories/taskFixtures'
import type { Message } from '../../model/types'
import { AskWords } from './AskWords'

export default { title: 'UI/Task pane/Talk/Message/Question/Its words and forms' } satisfies Meta

const by = { by: 'claude-code', ses: 'Shop project work' }
const ASK = message({
  id: 7,
  kind: 'ask',
  ...by,
  ...withForms('Two things before I ship it:', [one('fallback', 'Keep the old page as a fallback?', ['Yes', 'No']), one('today', 'Ship it today?', ['Yes', 'No'])], [many('where', 'Then: where should I check it?', ['Phone', 'Desktop']), words('note', 'Anything else?')]),
  state: 'open',
})
const ANSWERED: Message = { ...ASK, state: 'answered', answer: { values: { fallback: 0, today: 1, where: [0, 1], note: 'Tell me when it is out.' }, reply: 8, t: '' } }
const WORDS = message({ id: 9, kind: 'ask', ...by, text: 'How should the export name its files?', state: 'open' })

function Live({ x, desk }: { x: Message; desk: boolean }) {
  const live = useLiveForms()
  const env = talkEnv(modelOf([task({ n: 12, thread: [x] })]), desk, { form: live.form })
  return <AskWords x={x} env={env} on={{ ...noTaskEvents, fill: live.fill }} keys cls="text-zinc-900 dark:text-zinc-100" />
}

export const ItsStates: StoryObj = {
  name: 'Its states',
  render: () => (
    <Frames phoneWidth={393} deskWidth={720}>
      {(layout) => (
        <States
          tasks={[
            ['two forms with words between, being answered', <Live x={ASK} desk={layout === 'desk'} />],
            ['answered', <Live x={ANSWERED} desk={layout === 'desk'} />],
            ['words only', <Live x={WORDS} desk={layout === 'desk'} />],
          ]}
        />
      )}
    </Frames>
  ),
}
