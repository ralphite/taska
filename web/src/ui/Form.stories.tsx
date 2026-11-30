// T910 (D166): a form's questions as you answer them, anywhere it is (an ask, its asks in a row, a document): each
// question its own state, a tap changes only its own (try two questions with the same words); answered, quieter,
// yours ticked; only shown (taken back).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fillingOf, withFill, type Filling } from '../model/forms'
import type { Question, Values } from '../model/types'
import { Frames, States } from '../stories/Frames'
import { modelOf, task } from '../stories/fixtures'
import { many, one, words } from '../stories/formFixtures'
import { talkEnv } from '../stories/taskFixtures'
import { Form } from './Form'

export default { title: 'Base components/Form' } satisfies Meta
type Story = StoryObj

const world = talkEnv(modelOf([task({ n: 12 })]), true).world
const FORMAT = one('format', 'Which format should the export use?', ['CSV', 'Excel', '**Both**, one file each'])
const SEVERAL: Question[] = [
  one('fallback', 'Keep the old page as a fallback?', ['Yes', 'No']),
  one('today', 'Ship it today?', ['Yes', 'No']),
  many('where', 'Where should I check it first?', ['Phone', 'Desktop', 'Tablet']),
  words('note', 'Anything else before it goes?'),
]

/** A form you fill in here, as the page does: each question its own state. */
function Live({ questions, start = {}, keys = false }: { questions: Question[]; start?: Filling; keys?: boolean }) {
  const [filling, setFilling] = useState<Filling>({ ...fillingOf(questions), ...start })
  return <Form questions={questions} filling={filling} world={world} onFill={(id, f) => setFilling((x) => withFill(x, id, f))} keyFrom={keys ? 0 : null} />
}
const done = (questions: Question[], values: Values) => <Form questions={questions} filling={null} done={values} world={world} />

export const States_: Story = {
  name: 'Its states',
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {(layout) => (
        <States
          tasks={[
            ['one to pick, nothing picked', <Live questions={[FORMAT]} keys={layout === 'desk'} />],
            ['one picked', <Live questions={[FORMAT]} start={{ format: { kind: 'one', pick: 1 } }} keys={layout === 'desk'} />],
            ['any to pick', <Live questions={[many('keep', 'Which should it keep?', ['The filter', 'The sort', 'The columns'])]} start={{ keep: { kind: 'many', picks: [0, 2] } }} />],
            ['several questions, the same words in two, each its own', <Live questions={SEVERAL} start={{ fallback: { kind: 'one', pick: 0 }, today: { kind: 'one', pick: 1 } }} />],
            ['answered', done(SEVERAL, { fallback: 0, today: 1, where: [0, 1], note: 'Keep the old page a week.' })],
            ['only shown (taken back)', done([FORMAT], {})],
          ]}
        />
      )}
    </Frames>
  ),
}

export const LongOptions: Story = {
  name: 'Long options',
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {() => (
        <Live
          questions={[
            one('keep', 'Which should I build?', [
              'Keep the filter in the file itself: the export writes only the rows the list shows, and names the file after the filter, so a file opened next month still says what it holds.',
              'Keep the filter beside the file: the export writes every row as it does now, and a second small file lists the filter.',
              'Ask each time',
            ]),
          ]}
          start={{ keep: { kind: 'one', pick: 1 } }}
        />
      )}
    </Frames>
  ),
}
