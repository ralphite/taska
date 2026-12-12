// T941 (D169): a task's and a document's change history, and putting them back. A proposal composed only of the
// page's own parts (see t941/proto.tsx). Each story is the phone and the desktop side by side, and works as the page
// would: a changeset picked shows Revert and Back to before, each asks once, the revert lands at the top of the list
// (and can be reverted), Undo in the toast takes it back; the task's ⋯ menu opens History; a document's versions
// restore as the rules' do.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Frames } from './Frames'
import { DocProto, SPLIT, TaskProto, type DocStart, type TaskStart } from './t941/proto'

export default { title: 'Prototype/T941 History and revert', parameters: { layout: 'fullscreen' } } satisfies Meta
type Story = StoryObj

const task = (name: string, start: TaskStart): Story => ({
  name,
  render: () => <Frames deskWidth={1440} height={900}>{(layout) => <TaskProto desk={layout === 'desk'} start={start} />}</Frames>,
})
const document = (name: string, phone: DocStart, desk: DocStart = phone): Story => ({
  name,
  render: () => <Frames deskWidth={1440} height={900}>{(layout) => (layout === 'desk' ? <DocProto desk start={desk} /> : <DocProto desk={false} start={phone} />)}</Frames>,
})

/** T950's History: its changesets and its subtasks', newest first, by day: who (you, the organizer, an agent by its
 * icon and session), when, what changed in the log's words. The agent's split picked: Revert, Back to before. */
export const TaskHistory = task('Task: history', { screen: 'history', picked: SPLIT })
/** Revert the agent's split asks once: what goes back (the title, the status, two of the three subtasks) and what is
 * left as is (T952: you renamed it since). */
export const RevertAsks = task('Task: revert asks', { screen: 'history', picked: SPLIT, asking: { how: 'revert', c: SPLIT } })
/** Reverted: the revert is the newest changeset (and can be reverted); Undo in the toast. */
export const Reverted = task('Task: reverted', { screen: 'history', done: [{ how: 'revert', c: SPLIT }] })
/** Back to before the split asks once: the title and status back, all three subtasks gone (your rename of T952 too). */
export const BackAsks = task('Task: back to before asks', { screen: 'history', picked: SPLIT, asking: { how: 'back', c: SPLIT } })
/** Back to before the split, the task page: its first title, Open, no subtasks; the agent's message stays. */
export const BackDone = task('Task: back to before, the task', { screen: 'task', done: [{ how: 'back', c: SPLIT }] })
/** Where History is: the task's ⋯ menu, after What agents see. */
export const FromTheMenu = task('Task: History in its menu', { screen: 'task' })
/** D31's versions: the agent's rewrite marked (it dropped your two lines), the versions beside it (the phone: a page
 * of them, a tap opens one). */
export const DocVersions = document('Document: versions', { screen: 'history' }, { screen: 'version', v: 3 })
/** v2 restored: it is v4, Undo in the toast. */
export const DocRestored = document('Document: restored', { screen: 'history', restored: 2 }, { screen: 'version', restored: 2 })
/** Where History is: the document's bar. */
export const DocFrom = document('Document: History in its bar', { screen: 'doc' })
