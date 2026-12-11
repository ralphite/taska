// A voice note's words as you speak (T938, Yadong r1570): over the recording's bar, inside the box, after the words
// already there. Stopped, they are in the box at once; the strong model's take their place, as ever (Whole workflow).
// They cannot come (a bad network): the bar alone, and the words after Stop (Recording).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { at } from '../../stories/composerFixtures'

export default { title: 'UI/Input box/Voice/Words as you speak' } satisfies Meta
type Story = StoryObj

const SAID = '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个。'
const LONG =
  '订单页的导出还是不对。我先筛选了“已付款”和最近 30 天，再点导出，CSV 里却有三月以来的全部订单，大概四千行。列的顺序也和页面上的不一样。财务每周一用 Excel 打开这个文件，一眼就看出来了。文件里应该正好是列表显示的那些行，顺序也一样，列名也要和页面上的一样，从左到右。文件名里最好带上筛选条件。日期用设置里选的格式，不要用 ISO。'

export const WhileYouSpeak: Story = { ...at({ rec: true, said: SAID }), name: 'While you speak' }
export const InATask: Story = { ...at({ at: 'T012', rec: true, said: SAID }), name: 'In a task' }
export const OnTopOfWordsYouTyped: Story = { ...at({ rec: true, text: '排序也要保留。', said: '导出的时候要保留我选的' }), name: 'On top of words you typed' }
export const WithANoteAlreadyThere: Story = {
  ...at({ rec: true, text: 'Keep the filter, and the sort.', files: [{ key: 'v', f: 'f5-voice_0-09.webm', name: 'voice_0-09.webm', mime: 'audio/webm', ms: 9000, transcript: 'done' }], said: '导出的时候要保留我选的' }),
  name: 'With a note already there',
}
/** eight lines at most, the last in sight */
export const ALongOne: Story = { ...at({ rec: true, said: LONG + SAID }), name: 'A long one' }
export const TheNewInputPage: Story = { ...at({ at: 'new', rec: true, said: SAID }), name: 'The New input page' }
