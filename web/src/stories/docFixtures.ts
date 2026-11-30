// A document for stories: a title, words, a heading, a list, a quote, code and a table; comment threads (one
// resolved, one quoting words in a paragraph, one on the whole document) and comments whose words changed.

import type { Comment, Doc } from '../model/types'
import { T } from './fixtures'
import { many, one, withForms } from './formFixtures'

const at = (min: number) => new Date(Date.parse(T) - min * 60_000).toISOString()

/** A comment: an agent's names its session, as a connected agent's does (T711). */
export const comment = (f: Partial<Comment> & { id: number; key: string }): Comment => ({ th: 0, quote: '', text: 'Looks right to me.', by: 'claude-code', t: at(30), files: [], ...((f.by ?? 'claude-code') === 'you' ? {} : { ses: 'Plan review' }), ...f })

export function doc(f: Partial<Doc> = {}): Doc {
  const blocks: Doc['blocks'] = [
    { key: 'title', kind: 'heading', text: '# The rewrite plan', comments: [] },
    { key: 'p1', kind: 'para', text: 'The new page is written from scratch, and the old one stays in use until the ports are swapped.', comments: [comment({ id: 1, key: 'p1', th: 1, quote: 'stays in use', text: 'Until when exactly?', by: 'you', t: at(50) }), comment({ id: 2, key: 'p1', th: 1, quote: 'stays in use', text: 'Until every check is green.', t: at(10) })] },
    { key: 'h1', kind: 'heading', text: '## Steps', comments: [] },
    { key: 'l1', kind: 'list', text: '- Write the goals\n- Build the pilot\n  - one task page\n- Swap the ports', comments: [comment({ id: 3, key: 'l1', th: 3, quote: 'Build the pilot', text: 'Pilot first, yes.', by: 'you' })] },
    { key: 'q1', kind: 'quote', text: '> Nothing the user relies on is frozen.', comments: [] },
    { key: 'c1', kind: 'code', text: '```\nnpm run check\n```', comments: [] },
    { key: 't1', kind: 'table', text: '| Step | Who |\n| --- | --- |\n| Goals | Coordinator |\n| Code | Implementer |', comments: [comment({ id: 4, key: 't1', th: 4, text: 'Done.', by: 'you' })] },
  ]
  return {
    d: 12,
    n: 12,
    title: 'The rewrite plan',
    md: blocks.map((b) => b.text).join('\n\n'),
    t0: at(600),
    t1: at(45),
    by: 'claude-code',
    versions: 2,
    fmt: 'md',
    blocks,
    detached: [{ key: 'old', quote: 'The old page is ported as it is.', comments: [comment({ id: 5, key: 'old', th: 5, text: 'No: a new design.', by: 'you' })] }],
    whole: [comment({ id: 6, key: 'doc', th: 6, text: 'Good plan overall.' })],
    unanswered: 0,
    resolved: { 't1#4': at(5) },
    ...f,
  }
}

/** A long document: enough headings for its contents. */
export const LONG = doc({
  d: 13,
  title: 'How the page is built',
  blocks: [
    { key: 'title', kind: 'heading', text: '# How the page is built', comments: [] },
    ...(
      [
        ['Pages', 'A page puts features together for one address: the project, a task, a document, search. It reads the stores and hands each feature its facts; it draws nothing of its own.', 'The task page', 'TaskPageContainer reads the task, its talk and its documents from the project store and gives TaskPage only what it shows. Opening another task changes the address, not the page.'],
        ['Features', 'A feature is one part of the screen with its own stories: the input box, the talk, the task list. Its components take props only and never import a store, so a story can draw any state with plain data.', 'The talk', 'Talk draws the messages it is given. Who wrote each one, what it came from and whether it is folded are worked out before, in talkFacts.'],
        ['Stores', 'Stores hold what Taska sent and what is on its way back. Each one has a single owner that writes to it; everyone else reads.', 'The outbox', 'What you send waits in the outbox until Taska has it. A reload keeps it, and a voice note keeps its audio in the browser until it is up.'],
        ['Services', 'Services talk to the server and the browser: the live connection, uploads, the microphone, the player. They are the only code that waits on the network.', 'Sending', 'The sender tries again by itself while Taska is out of reach and only gives up when the server refuses; then the input shows Not sent with Retry and Edit.'],
        ['Checks', 'The architecture check fails the build when a feature imports a store, when a page draws a component that has no story, or when a story draws a copy of a product component instead of the real one.', 'A failing check', 'Moving the export button into a new component without a story fails the check with the component’s name and the page that draws it.'],
      ] as const
    ).flatMap(([h, p, ex, e], i) => [
      { key: `h${i}`, kind: 'heading' as const, text: `## ${h}`, comments: [] },
      { key: `p${i}`, kind: 'para' as const, text: p, comments: [] },
      { key: `s${i}`, kind: 'heading' as const, text: `### ${ex}`, comments: [] },
      { key: `e${i}`, kind: 'para' as const, text: e, comments: [] },
    ]),
  ],
  detached: [],
  whole: [],
  resolved: {},
})

/** A document with forms to answer (T910): several formats to pick, then the week, with words between. */
const FORMATS = withForms('', [many('formats', 'Which formats should the export offer?', ['CSV', 'Excel', 'JSON'])])
const WEEK = withForms('', [one('week', 'When should it ship?', ['This week', 'Next week'])])
export const CHOICES = doc({
  d: 14,
  title: 'Export formats',
  md: `# Export formats\n\nThe export writes what the list shows.\n\n${FORMATS.text}\n\nThen the week:\n\n${WEEK.text}`,
  form: [{ at: 0, questions: FORMATS.form[0].questions }, { at: 1, questions: WEEK.form[0].questions }],
  blocks: [
    { key: 'title', kind: 'heading', text: '# Export formats', comments: [] },
    { key: 'p1', kind: 'para', text: 'The export writes what the list shows.', comments: [] },
    { key: 'f1', kind: 'code', text: FORMATS.text, comments: [] },
    { key: 'p2', kind: 'para', text: 'Then the week:', comments: [] },
    { key: 'f2', kind: 'code', text: WEEK.text, comments: [] },
  ],
  detached: [],
  whole: [],
  resolved: {},
})
/** Its forms answered: CSV and JSON, this week. */
export const CHOICES_SENT = doc({ ...CHOICES, answer: { values: { formats: [0, 2], week: 0 }, reply: 40, t: T } })

const part = (id: string) => `h:[id='${id}']`
/** A web page an agent wrote, with comments on its parts (one on a part the page no longer has). */
export const WEB = doc({
  d: 15,
  fmt: 'html',
  title: 'Export plan',
  md: `<!doctype html><html><body style="font-family:system-ui;margin:24px;color:#18181b">
<h1 id="top">Export plan</h1><p id="intro">Three ways to ship filtered export, what each costs, and what we recommend.</p>
<div id="a" style="padding:12px;border:1px solid #e4e4e7;border-radius:12px;margin:12px 0">A: export the list as shown</div>
<div id="b" style="padding:12px;border:1px solid #e4e4e7;border-radius:12px;margin:12px 0">B: export with the filters as columns</div>
<div id="c" style="padding:12px;border:1px solid #e4e4e7;border-radius:12px">C: a link that opens the same view</div></body></html>`,
  blocks: [
    { key: part('a'), kind: 'html', text: 'A: export the list as shown', comments: [comment({ id: 21, key: part('a'), th: 21, quote: 'A: export the list as shown', text: 'This one first?', by: 'you', t: at(40) }), comment({ id: 22, key: part('a'), th: 21, quote: 'A: export the list as shown', text: 'Yes: it is the smallest.', t: at(20) })] },
    { key: part('c'), kind: 'html', text: 'C: a link that opens the same view', comments: [comment({ id: 23, key: part('c'), th: 23, quote: 'C: a link that opens the same view', text: 'Later.', by: 'you', t: at(30) })] },
    { key: part('old'), kind: 'html', text: 'D: email it every week', comments: [comment({ id: 24, key: part('old'), th: 24, quote: 'D: email it every week', text: 'Not needed.', by: 'you', t: at(90) })] },
  ],
  detached: [],
  whole: [],
  resolved: {},
})
export const WEB_PART = { a: part('a'), b: part('b'), c: part('c'), old: part('old') }
/** Comments on parts with no room right of them (T501): a paragraph whose words reach its right edge, its count on its
 * top edge clear of them; a row of a chart touching the row above, its count level with its top. */
export const WEB_CORNERS = doc({
  d: 16,
  fmt: 'html',
  title: 'Export timing',
  md: `<!doctype html><html><body style="font:15px/1.55 system-ui;margin:0;padding:24px;color:#18181b">
<h1 style="font-size:24px;margin:0 0 4px">Export timing</h1><p id="sub" style="margin:0 0 22px;color:#52525b;text-align:justify">Two ways to ship filtered export, what each costs, and what we recommend: both keep the columns people chose and finish well inside a second.</p>
<div style="display:flex;flex-direction:column;gap:6px;font-size:13px"><div id="r1" style="display:flex;justify-content:space-between">Read list<span>720 ms</span></div><div id="r2" style="display:flex;justify-content:space-between">Apply filter<span>180 ms</span></div><div id="r3" style="display:flex;justify-content:space-between">Write CSV<span>410 ms</span></div></div></body></html>`,
  blocks: [
    { key: part('sub'), kind: 'html', text: 'Two ways to ship filtered export', comments: [comment({ id: 31, key: part('sub'), th: 31, quote: 'Two ways to ship filtered export', text: 'Which one first?', by: 'you', t: at(40) })] },
    { key: part('r3'), kind: 'html', text: 'Write CSV 410 ms', comments: [comment({ id: 32, key: part('r3'), th: 32, quote: 'Write CSV 410 ms', text: 'Why is writing slower than reading?', by: 'you', t: at(30) })] },
  ],
  detached: [],
  whole: [],
  resolved: {},
})
