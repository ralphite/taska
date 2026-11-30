// The helpers TalkQuestion's stories share: how each draws its part.
import type { StoryObj } from '@storybook/react-vite'
import type { Task, Message, Values } from '../model/types'
import { answerLines, questionsOf } from '../model/forms'
import { many, one, withForms } from './formFixtures'
import { Frames } from './Frames'
import { T, task, message } from './fixtures'
import { doc } from './taskFixtures'
import { talkOf, you, type PageOpts } from './taskPage'

type Story = StoryObj

export const later = (min: number) => new Date(Date.parse(T) + min * 60_000).toISOString()
/** An agent's question: its words and forms, as Taska gives them (T910). */
export const ASK = withForms('', [one('format', 'Which format should the export use?', ['CSV', 'Excel'])])
export const CHECKS = withForms('', [many('formats', 'Which formats should the export offer?', ['CSV', 'Excel', 'JSON'])])
type Asked = ReturnType<typeof withForms>
const asked = (q: Asked | string): Asked => (typeof q === 'string' ? { text: q, form: [] } : q)
export const ask = (q: Asked | string = ASK, id = 4) => message({ id, kind: 'ask', ...asked(q), state: 'open' })
export const waits = (q: Asked | string = ASK, id = 4): Partial<Task> => ({ wait: { id, kind: 'ask', ...asked(q), by: 'claude-code', files: [] } })
export const said = (text: string, id = 5) => ({ ...you(id, text), t: later(2) })
/** Your answer to the ask `x` (its record says so: Taska settles it), and the reply that brought it. */
export function answerWith(x: Message, values: Values, words = '', id = 5): Message[] {
  const reply = { ...you(id, answerLines(questionsOf(x.form), values).join('\n') + (words ? `\n\n${words}` : '')), t: later(2), answers: [{ msg: x.id, values }], note: words }
  return [{ ...x, state: 'answered', answer: { values, reply: id, t: reply.t } }, reply]
}
/** The ask answered by your words alone (no form of its own, or none picked). */
export const repliedTo = (x: Message, words: string, id = 5): Message[] => [{ ...x, state: 'answered', answer: { values: {}, reply: id, t: later(2) } }, said(words, id)]
export const at = (thread: Message[], f: Partial<Task> = {}, o: PageOpts = {}): Story => ({
  render: () => <Frames phoneWidth={393} deskWidth={720}>{(layout) => talkOf(task({ n: 12, thread, ...f }), layout === 'desk', o)}</Frames>,
})
export const answered = answerWith(ask(), { format: 0 })

// ---- more states (T636)
const DOC_FORM = withForms('', [many('formats', 'Which formats?', ['CSV', 'Excel'])])
export const FORM = doc({ d: 14, n: 12, title: 'Export formats', md: DOC_FORM.text, form: DOC_FORM.form, blocks: [{ key: 'c1', kind: 'code', text: DOC_FORM.text, comments: [] }] })
