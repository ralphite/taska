import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fillingOf, questionsOf, valuesOf, withFill, type Filling } from '../model/forms'
import type { InlineWorld } from './markdown/inline'
import type { FormBlock } from '../model/types'
import { Form } from './Form'
import { one, many, withForms } from '../stories/formFixtures'
import { act } from '../stories/acts'
import { useMedia } from '../stories/liveParts'
import { Frames, States } from '../stories/Frames'
import { task, modelOf } from '../stories/fixtures'
import { talkEnv } from '../stories/taskFixtures'
import { Rich } from './Markdown'

const meta: Meta = { title: 'Base components/Markdown' }
export default meta
type Story = StoryObj

const m = modelOf([task({ n: 12 }), task({ n: 3, tags: ['bug'], code: 'T003' })])
const world = talkEnv(m, true).world
/** words as a message draws them: its forms drawn in their places, answered here (T910: each question its own state;
 * `answered`: as sent), a code opens what it names (the Actions panel), a picture opens in the page's viewer */
function LiveRich({ text, form = [], answered = null, start = {}, w = world }: { text: string; form?: FormBlock[]; answered?: Filling | null; start?: Filling; w?: InlineWorld }) {
  const qs = questionsOf(form)
  const [filling, setFilling] = useState<Filling>({ ...fillingOf(qs), ...start })
  const media = useMedia(world.url)
  const forms = form.length
    ? { blocks: form, draw: (b: FormBlock, from: number) => <Form questions={b.questions} filling={answered ? null : filling} done={answered ? valuesOf(qs, answered) : null} world={w} onFill={(id, f) => setFilling((x) => withFill(x, id, f))} keyFrom={from} /> }
    : null
  return (
    <div className="p-3 text-[15px] text-zinc-800 dark:text-zinc-200">
      <Rich text={text} world={w} forms={forms} onRef={act('Words: open the code')} onPicture={(f, all) => media.on.view(f, all)} />
      {media.node}
    </div>
  )
}
const rich = (text: string, extra: { world?: InlineWorld } = {}) => <LiveRich text={text} w={extra.world} />

const QUESTION = withForms('Two ways to write it:', [one('format', 'Which format should the export use?', ['CSV', 'Excel', '**Both**, one file each'])])

/** Text as Taska shows it: words, lists, quotes, code, tables, codes that open what they name, choices. */
export const Blocks: Story = {
  name: 'Every kind of block',
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {() => (
        <States
          tasks={[
            ['words: **bold**, *italic*, `code`, a link, a web address, codes', rich('The export *ignores* the **active filter**: see `export.ts`.\nIt still writes every order. Docs: [the guide](https://example.com/guide), https://example.com/a/b.\nF012 and T003 are links; T099 names nothing.')],
            ['headings', rich('# Plan\n\n## Steps\n\n### Keep the sort')],
            ['a quote', rich('> The export should keep the filter I set.\n> Every time.')],
            ['lists, nested by their indent', rich('- Read the filter\n  - from the address\n  - or the saved view\n- Write the rows\n\n1. Fix the filter\n2. Then the sort')],
            ['a table (cards on a phone)', rich('| Step | Who | When |\n|---|:-:|--:|\n| Read the filter | agent | now |\n| Write the rows | agent | later |')],
            ['a narrow table', rich('| Format | Size |\n|---|---|\n| CSV | small |')],
            ['code', rich('```\nconst rows = list.filter(shown)\nexport(rows)\n```')],
            ['a Mermaid diagram', rich('```mermaid\ngraph TD\n  A[You say it] --> B[Organizer files it]\n  B --> C{Agent picks it up}\n  C -->|done| D[Review]\n  C -->|question| E[Needs you]\n```')],
            ['a Mermaid block that is not a diagram', rich('```mermaid\ngraph TD\n  A --> \n```')],
            ['a picture', rich('The screen: ![the list](f3-shot.png)')],
            ['a video (plays in place)', rich('How it works: ![how it works](f8-demo.mp4)')],
          ]}
        />
      )}
    </Frames>
  ),
}

/** A question's choices: shown only, open to pick (one picked), answered (yours ticked). */
export const Choices: Story = {
  name: 'Forms in the words',
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {() => (
        <States
          tasks={[
            ['a form, nothing picked', <LiveRich {...QUESTION} />],
            ['one picked', <LiveRich {...QUESTION} start={{ format: { kind: 'one', pick: 1 } }} />],
            ['two forms with words between', <LiveRich {...TWO} />],
            ['answered', <LiveRich {...QUESTION} answered={{ format: { kind: 'one', pick: 1 } }} />],
            ['a form drawn as its code where no form is given', rich(QUESTION.text)],
          ]}
        />
      )}
    </Frames>
  ),
}

const TWO = withForms('First the file:', [one('format', 'Which format?', ['CSV', 'Excel'])], [many('keep', 'Then: what should it keep?', ['The filter', 'The sort', 'The columns'])])

// ---- more states (T639): pictures and diagrams on their way or failed, forms answered any way
const drawing = { ...world, diagram: () => new Promise<string>(() => {}) }
const gone = { ...world, url: () => '/no-such-file.png' }
const slow = { ...world, url: () => 'http://10.255.255.1/slow.png' }
export const OnTheirWay: Story = {
  name: 'Pictures and diagrams on their way or failed',
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {() => (
        <States
          tasks={[
            ['a picture still loading', rich('The screen: ![the list](f3-shot.png)', { world: slow })],
            ['a picture that could not load', rich('The screen: ![the list](f3-shot.png)', { world: gone })],
            ['a picture from a web address (opens the address)', rich(`The icon: ![icon](${location.origin}/icon-192.png)`)],
            ['a diagram still being drawn: its words meanwhile', rich('```mermaid\ngraph TD\n  A[You say it] --> B[Organizer files it]\n```', { world: drawing })],
          ]}
        />
      )}
    </Frames>
  ),
}
/** pick-any answered (square boxes, several ticked), and an open choice under the pointer */
export const ChoicesMore: Story = {
  name: 'Forms, more',
  parameters: { pseudo: { hover: ['[data-look="pointer"] [data-choice="1"]'] } },
  render: () => (
    <Frames phoneWidth={393} deskWidth={640}>
      {() => (
        <States
          tasks={[
            ['pick any, answered', <LiveRich {...TWO} answered={{ format: { kind: 'one', pick: 0 }, keep: { kind: 'many', picks: [0, 2] } }} />],
            ['open, an option under the pointer', <div data-look="pointer"><LiveRich {...QUESTION} /></div>],
          ]}
        />
      )}
    </Frames>
  ),
}
