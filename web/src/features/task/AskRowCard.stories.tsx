// T749 / T750 (D132): an agent's questions in a row, one card: the page's own card (AskRowCard), each send answered
// here as Taska would (T910: the reply names the asks it answers with their values; their records say answered, the
// others keep waiting). An ask's form is answered as anywhere (kept as you fill it in); one without a form, by words.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { AskRowCard } from './AskRowCard'
import { askRowOf } from '../../model/talk'
import type { Answered, Task, Message } from '../../model/types'
import { Frames } from '../../stories/Frames'
import { task, message, modelOf } from '../../stories/fixtures'
import { noTaskEvents, talkEnv } from '../../stories/taskFixtures'
import { many, one, useLiveForms, withForms } from '../../stories/formFixtures'

export default { title: 'Task/Questions in a row (T749)' } satisfies Meta
type Story = StoryObj

const by = { by: 'claude-code', ses: 'Shop project work' }
const ask = (id: number, words: string, ...blocks: Parameters<typeof withForms>[1][]) => message({ id, kind: 'ask', ...by, ...withForms(words, ...blocks), state: 'open' })
const QS: Message[] = [
  ask(1, '', [one('turn', '选了答案后，自动翻到下一个问题吗？', ['自动翻到下一个', '每页按 Next'])]),
  ask(2, '', [one('part', '允许只答一部分就发吗？', ['允许，没答的继续等 Yadong', '全部答完才能发']), many('where', '在哪里试？', ['手机', '电脑'])]),
  ask(3, '原型里还想看到哪种情况？'),
]
const PART: Answered[] = [
  { msg: 1, values: { turn: 0 } },
  { msg: 2, values: { part: 0, where: [0, 1] } },
]
const REST: Answered[] = [{ msg: 3, words: '只答一部分就发的样子' }]

/** The talk after a reply, as Taska settles it: the asks it names answered with their values. */
function answer(thread: readonly Message[], answers: readonly Answered[]): Message[] {
  const id = Math.max(...thread.map((x) => x.id)) + 1
  const reply = message({ id, by: 'you', kind: 'say', text: '', answers: [...answers] })
  return [
    ...thread.map((x) => {
      const a = answers.find((y) => y.msg === x.id)
      return a ? { ...x, state: 'answered' as const, answer: { values: a.values ?? {}, words: a.words, reply: id, t: '' } } : x
    }),
    reply,
  ]
}

/** what still waits: the latest ask still open */
const waitOf = (thread: readonly Message[]) => {
  const w = thread.filter((x) => x.state === 'open').at(-1)
  return w ? { id: w.id, kind: 'ask' as const, text: w.text, by: w.by, ses: w.ses, files: [], form: w.form } : null
}

function Live({ desk, start, status = 'open' }: { desk: boolean; start: readonly Answered[][]; status?: Task['status'] }) {
  const [thread, setThread] = useState<Message[]>(() => start.reduce<Message[]>(answer, [...QS]))
  const live = useLiveForms()
  const it: Task = task({ n: 1, status, thread, wait: waitOf(thread) })
  const row = askRowOf(thread, 1)!
  const on = { ...noTaskEvents, fill: live.fill, reask: live.reask, cancelReask: live.cancelReask, sendRow: (_n: number, answers: Answered[]) => setThread((t) => answer(t, answers)) }
  return <AskRowCard it={it} row={row} env={talkEnv(modelOf([it]), desk, { form: live.form })} on={on} />
}

const at = (start: readonly Answered[][] = [], status?: Task['status']): Story => ({
  render: () => (
    <Frames phoneWidth={393} deskWidth={720}>
      {(layout) => (
        <div className="p-3">
          <Live desk={layout === 'desk'} start={start} status={status} />
        </div>
      )}
    </Frames>
  ),
})

export const ThreeQuestionsTheFirstOpen: Story = { ...at(), name: 'Three questions, the first open' }
export const TwoSentTheOneInWordsWaits: Story = { ...at([PART]), name: 'Two sent, the one in words still waits' }
export const AllSent: Story = { ...at([PART, REST]), name: 'All sent' }
export const ProposedApproveBeside: Story = { ...at([], 'proposed'), name: 'Proposed: Approve beside, the phone turns by the pages' }
