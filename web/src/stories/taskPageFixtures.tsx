// The helpers TaskPage's stories share: how each draws its part.
import type { StoryObj } from '@storybook/react-vite'
import type { FormBlock, Task } from '../model/types'
import { Frames } from './Frames'
import { task, message } from './fixtures'
import { PARENT, pageOf, you, type PageOpts } from './taskPage'

type Story = StoryObj

export const body = 'The export writes **every** row; it should write the rows the list shows.\n\n- with the filter\n- with the sort'
export const base = (f: Partial<Task>): Task => task({ n: 12, parent: 3, pri: 'P1', body, next: 'Read the filter from the address', srcs: ['r4'], ...f })
export const at = (f: Partial<Task>, o: PageOpts = {}, height = 820): Story => ({
  render: () => <Frames phoneWidth={393} deskWidth={900} height={height}>{(layout) => pageOf(base(f), layout === 'desk', { others: [PARENT], ...o })}</Frames>,
})
export const said = you(1, 'The export should keep the filter I set.')
/** An agent's question on the page: its words, and the forms Taska read of them (T910; `withForms`). */
export const ask = (id: number, q: string | { text: string; form: FormBlock[] }): Partial<Task> => {
  const { text, form } = typeof q === 'string' ? { text: q, form: [] } : q
  return { wait: { id, kind: 'ask', text, by: 'claude-code', ses: 'Shop project work', files: [], form }, thread: [said, message({ id, kind: 'ask', text, form })] }
}
export const report = message({ id: 6, text: 'Done: the export writes the rows the list shows. Tested with three filters.' })
