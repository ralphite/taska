// T938 (D168, Yadong r1569): a voice note's words come as you speak. A proposal: the page as it is, changed in one
// place: while recording, the words are over the recording's bar, inside the box. Everything after Stop is today's way
// (the words in the box or sent, then the strong model's swapped in). The words and when each came are what Gemini
// Transcribe Live 1 really gave for a synthetic voice saying this sentence (2026-12-10). Nothing is heard here: the mic
// plays that. Each story is the phone and the desktop, and goes on from where it starts.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DraftFiles, type DraftFile } from '../features/composer/DraftFiles'
import { clock } from '../model/time'
import { VOICE_STEPS } from '../model/voiceStates'
import type { Message } from '../model/types'
import { boxAt, toastOver } from './boxFixtures'
import { record, task, message, waiting } from './fixtures'
import { mine, out, r4, voice } from './fromYouFixtures'
import { Frames } from './Frames'
import { pageOf } from './taskPage'

export default { title: 'Prototype/T938 Words as you speak', parameters: { layout: 'fullscreen' } } satisfies Meta
type Story = StoryObj

// ---------------------------------------------------------------- what the models gave

/** the live model's words, and how long after the recording began each came (ms) */
const HEARD: [number, string][] = [
  [809, '导出'],
  [1078, '导出的'],
  [1341, '刚出的时候'],
  [1528, '导出的时候'],
  [1985, '导出的时候要'],
  [2332, '导出的时候要保留'],
  [2573, '导出的时候要保留我'],
  [2820, '导出的时候要保留我选'],
  [3002, '导出的时候要保留我选的'],
  [3707, '导出的时候要保留我选的筛选和'],
  [4199, '导出的时候要保留我选的筛选和排序。'],
  [4742, '导出的时候要保留我选的筛选和排序，还有'],
  [5680, '导出的时候要保留我选的筛选和排序，还有手机'],
  [6164, '导出的时候要保留我选的筛选和排序，还有手机上点'],
  [6617, '导出的时候要保留我选的筛选和排序，还有手机上点 Export'],
  [7117, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮'],
  [7492, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有'],
  [8013, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应。'],
  [8508, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先'],
  [8960, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个。'],
  [9503, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改'],
  [9894, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完'],
  [10436, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完以后，'],
  [10919, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完以后在手'],
  [11410, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完以后，在手机上'],
  [11922, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完以后，在手机上试一'],
  [12319, '导出的时候要保留我选的筛选和排序，还有手机上点 export 按钮没有反应，先修这个，改完以后在手机上试一下再告'],
  [12977, '导出的时候要保留我选的筛选和排序。还有，手机上点 export 按钮没有反应。先修这个，改完以后在手机上试一下再告诉我。'],
]
/** the strong model's, which replace them */
const FINAL = '导出的时候，要保留我选的筛选和排序。还有，手机上点 Export 按钮没有反应，先修这个。改完以后，在手机上试一下再告诉我。'
const ALL = HEARD[HEARD.length - 1][1]
const LONG_BEFORE = '订单页的导出还是不对。我先筛选了“已付款”和最近 30 天，再点导出，CSV 里却有三月以来的全部订单，大概四千行。列的顺序也和页面上的不一样。财务每周一用 Excel 打开这个文件，一眼就看出来了。文件里应该正好是列表显示的那些行，顺序也一样，列名也要和页面上的一样，从左到右。文件名里最好带上筛选条件。日期用设置里选的格式，不要用 ISO。'

const heardBy = (ms: number) => HEARD.reduce((was, [t, w]) => (t <= ms ? w : was), '')
const letters = (s: string) => s.replace(/[\s，。、？！]/g, '').length
/** the strong model's words for what was heard when it stopped */
const finalOf = (heard: string) => {
  let i = 0
  while (i < FINAL.length && letters(FINAL.slice(0, i)) < letters(heard)) i++
  return FINAL.slice(0, i).replace(/[，。]?$/, '。')
}
/** how loud each moment of a recording is, as a voice is */
const loud = (i: number) => 0.15 + 0.75 * Math.abs(Math.sin(i * 1.7) * Math.sin(i * 0.37))
const LEVELS = 40
const STRONG = VOICE_STEPS.find((x) => x.from === 'fastWords' && x.on === 'strong')?.toast ?? ''
const joined = (a: string, b: string) => (a && b ? `${a}\n${b}` : a || b)

// ---------------------------------------------------------------- the page

interface Start {
  /** the recording, this far in (it stands still); none: not recording */
  at?: number
  /** words before this recording's */
  typed?: string
  /** words said before what `at` hears, in this recording */
  said?: string
  /** stopped, its words in the box */
  stopped?: boolean
  /** no words come as you speak (the network cannot carry them): as today */
  off?: boolean
}

type Sent = { text: string; ms: number; state: 'going' | 'sent' | 'final' }

const ASKED: Message = message({ id: 1, by: 'claude-code', kind: 'say', text: '导出现在会保留筛选。排序也要保留吗？' })

/** The words while they come: where the box's own words are, the last of them in sight. */
function Words({ text }: { text: string }) {
  const el = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const p = el.current
    if (!p) return
    p.scrollTop = p.scrollHeight
    p.toggleAttribute('data-more', p.scrollTop > 2)
  }, [text])
  return (
    <p ref={el} className="m-0 mt-3 max-h-48 overflow-y-auto px-4 text-[16px] leading-6 break-words whitespace-pre-wrap roomy:text-[15px] data-more:mask-t-from-[calc(100%-1.5rem)] lg:scrollbar-thin">
      {text}
    </p>
  )
}

function Live({ desk, start }: { desk: boolean; start: Start }) {
  const [text, setText] = useState(joined(start.typed ?? '', start.stopped ? ALL : ''))
  const [note, setNote] = useState<DraftFile | null>(start.stopped ? { key: 'v', f: voice.f, name: voice.name, mime: voice.mime, ms: 13_000, transcript: 'fast' } : null)
  // a recording: still at `at`, or running
  const [rec, setRec] = useState<{ from: 'main' | 'aux'; still?: boolean } | null>(start.at != null ? { from: 'main', still: true } : null)
  const [ms, setMs] = useState(start.at ?? 0)
  const [sent, setSent] = useState<Sent | null>(null)
  const [toast, setToast] = useState('')
  const [timers] = useState(() => new Set<number>())
  const after = (wait: number, run: () => void) => timers.add(window.setTimeout(run, wait))
  const running = !!rec && !rec.still
  useEffect(() => {
    if (!running) return
    const t0 = Date.now()
    const id = setInterval(() => setMs(Date.now() - t0), 100)
    return () => clearInterval(id)
  }, [running])
  useEffect(() => () => timers.forEach((t) => clearTimeout(t)), [timers])

  const said = start.off ? '' : `${rec?.still ? (start.said ?? '') : ''}${heardBy(ms)}`
  const stop = (send: boolean) => {
    setRec(null)
    const heard = heardBy(ms) || ALL
    const words = said || heard
    const f: DraftFile = { key: 'v', f: voice.f, name: voice.name, mime: voice.mime, ms, transcript: said ? 'fast' : 'wait' }
    if (send) {
      setSent({ text: joined(text, words), ms, state: 'going' })
      setText('')
      after(900, () => setSent((s) => s && { ...s, state: 'sent' }))
      after(5000, () => setSent((s) => s && { ...s, text: s.text.replace(heard, finalOf(heard)), state: 'final' }))
      return
    }
    setNote(f)
    if (said) setText(joined(text, words))
    else after(2000, () => (setText((t) => joined(t, words)), setNote((x) => x && { ...x, transcript: 'fast' })))
    after(6000, () => {
      setText((t) => t.replace(heard, finalOf(heard)))
      setNote((x) => x && { ...x, transcript: 'done' })
      setToast(STRONG)
      after(3000, () => setToast(''))
    })
  }
  const send = () => {
    if (!text.trim()) return
    setSent({ text, ms: note?.ms ?? 0, state: 'going' })
    setText('')
    setNote(null)
    after(900, () => setSent((s) => s && { ...s, state: 'sent' }))
  }

  const ref = { f: voice.f, name: voice.name, mime: voice.mime }
  const talk = sent && sent.state !== 'going' ? [ASKED, mine({ id: 2, text: sent.text })] : [ASKED]
  const words = sent?.state === 'final' ? record(voice.f, sent.text, ALL) : waiting(voice.f, sent?.text)
  const page = pageOf(task({ n: 12, title: '导出要和页面上看到的一样', thread: talk }), desk, {
    inputs: [r4(sent?.ms ? { text: '', files: [{ ...ref, voice: words }] } : { text: sent?.text ?? '' })],
    t: sent?.state === 'going' ? { outgoing: [{ ...out('Sending…').t.outgoing[0], text: sent.text, voices: sent.ms ? [voice] : [] }] } : {},
  })
  const box = boxAt({ at: 'T012' }, desk, {
    text: rec ? '' : text,
    rec: rec ? { time: clock(ms), levels: Array.from({ length: LEVELS }, (_, i) => loud(Math.floor(ms / 100) + i)), from: rec.from } : null,
    hasFiles: !!note,
    files: rec ? (
      joined(text, said) ? <Words text={joined(text, said)} /> : undefined
    ) : note ? (
      <DraftFiles files={[note]} url={() => '#'} onRemove={() => setNote(null)} onView={() => {}} />
    ) : undefined,
    on: {
      text: setText,
      send,
      attach: () => {},
      mic: (aux) => (setMs(0), setRec({ from: aux ? 'aux' : 'main' })),
      recCancel: () => setRec(null),
      recStop: () => stop(false),
      recSend: () => stop(true),
    },
  })
  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-zinc-950">
      <div className="min-h-0 flex-1">{page}</div>
      {toast ? toastOver(toast) : null}
      {box}
    </div>
  )
}

const story = (name: string, start: Start): Story => ({
  name,
  render: () => (
    <Frames deskWidth={760} height={852}>
      {(layout) => <Live desk={layout === 'desk'} start={start} />}
    </Frames>
  ),
})

/** Press the mic in either frame: the words come as they came. ✓ puts them in the box, ↑ sends them, × discards. */
export const TryIt = story('Try it: press the mic', {})
/** Half-way through: the words said so far over the recording's bar. */
export const Speaking = story('While you speak', { at: 8960 })
/** Stopped with ✓: the same words in the box at once, the strong model's still to come. */
export const Stopped = story('Stopped: the words are there', { stopped: true })
/** The box had words: what you say goes on under them. */
export const AfterTyped = story('On top of words you typed', { at: 4199, typed: '排序也要保留。' })
/** A long one: eight lines at most, the last in sight. */
export const LongOne = story('A long one', { at: 12_000, said: LONG_BEFORE })
/** The words cannot come as you speak (bad network): the bar alone, and the words after Stop, as today. */
export const BadNetwork = story('Bad network: as today', { at: 6000, off: true })
