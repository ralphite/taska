// The one input box: a line on top saying what it writes to (when that needs saying), the words, and its buttons
// (add files; a voice note, or Send once there are words). Past one line on the desktop the words take the box's
// whole width and the buttons go to a row under them. Props only.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { BoxLine, BoxRight, FeedbackLine } from '../../model/boxFoot'
import { VC_MARK } from '../../model/voiceComments'
import { pickedSkill, skillMenu, type Skill } from '../../model/skills'
import { OUT_ACT_WORD, type OutTone } from '../../model/outgoingStates'
import { INPUT_ACT_WORD, INPUT_STATES, type InputAct, type InputState, type InputTone } from '../../model/inputStates'
import { Icon, type IconName } from '../../ui/Icon'
import { RecBar } from '../../ui/PlaceVoice'
import { SkillMenu, type AddRow } from './SkillMenu'
import { HIT, MUTED } from '../../ui/tones'

/** What the line's buttons do: stop what the box is in, let go of what is picked in the document, send or clear the
 * document's answers, reply to the document's task instead. */
export interface LineEvents {
  stop(): void
  unpick(): void
  sendAnswers(): void
  clearAnswers(): void
  toTask(): void
  /** let go of the comments written in the box */
  discard(): void
}

const NO_LINE_EVENTS: LineEvents = { stop() {}, unpick() {}, sendAnswers() {}, clearAnswers() {}, toTask() {}, discard() {} }

const xButton = (label: string, run: () => void, esc = true) => (
  <button
    onClick={run}
    aria-label={label}
    title={esc ? `${label} · Esc` : label}
    className={`-my-1.5 grid size-11 shrink-0 place-items-center rounded-full hover:text-zinc-800 lg:size-8 lg:hover:bg-zinc-100 dark:hover:text-zinc-200 dark:lg:hover:bg-zinc-800 ${MUTED}`}
  >
    <Icon n="x" c="size-4" />
  </button>
)

function LineRight({ right, on }: { right: BoxRight; on: LineEvents }) {
  if (right.kind === 'x') return xButton(right.label, right.act === 'stop' ? on.stop : right.act === 'discard' ? on.discard : on.unpick, right.act !== 'discard')
  if (right.kind === 'answers')
    return (
      <>
        <button
          onClick={on.sendAnswers}
          className={`${HIT} -my-1 flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-400/10`}
        >
          Send answers
        </button>
        {xButton('Clear answers', on.clearAnswers, false)}
      </>
    )
  return (
    <button
      onClick={on.toTask}
      className={`${HIT} -my-1 flex h-8 shrink-0 items-center rounded-full px-2 text-[13px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200`}
    >
      Reply to {right.code}
    </button>
  )
}

/** The line on top of the box: what it writes to, with its button. */
export function ScopeLine({ line: { icon, label, detail, wideOnly = false, right, tight = false }, on = NO_LINE_EVENTS }: { line: BoxLine; on?: LineEvents }) {
  return (
    <>
      <Icon n={icon} c={`size-3.5 text-zinc-400 dark:text-zinc-500 ${tight ? '@max-xs:hidden' : ''}`} />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium text-zinc-800 dark:text-zinc-100">{label}</span>
        {detail ? <> {wideOnly ? <span className="@max-xs:hidden">{detail}</span> : detail}</> : null}
      </span>
      {right ? <LineRight right={right} on={on} /> : null}
    </>
  )
}

export interface ComposerProps {
  line: BoxLine | null
  /** choices ticked in the document that wait while something else is picked: their own line, over the line */
  waiting?: BoxLine | null
  /** what the line's buttons do */
  lineOn?: LineEvents
  placeholder: string
  sendWord: string
  text: string
  desk: boolean
  composePage: boolean
  /** the voice button's tip (desktop) */
  micTip: string
  files?: ReactNode
  /** words of a voice note that may be misheard, under its files */
  doubts?: ReactNode
  /** the phone: the words shown with the versions to pick from, where you type */
  words?: ReactNode
  /** files wait in the draft: Send shows, as words do */
  hasFiles?: boolean
  /** files can be added here (+); not to a corrected word, the transcription preferences or a comment being edited */
  attach?: boolean
  /** +'s card of files and skills open at first (a story drawing it open) */
  addOpen?: boolean
  /** the box's element, for the layout to measure */
  boxRef?: RefObject<HTMLDivElement | null>
  /** where you write, for the keys (R replies) */
  fieldRef?: (el: HTMLTextAreaElement | null) => void
  /** recording a voice note here: its time, its loudness lately (0 to 1), and which mic started it */
  rec?: { time: string; levels: readonly number[]; from: 'main' | 'aux' } | null
  /** while recording: the words so far (those there already, then what you say, as it comes), over its bar (T938) */
  said?: string
  /** the skills (T821): "/" at the start of the words lists them, to pick one */
  skills?: readonly Skill[]
  on: {
    text(t: string): void
    send(): void
    attach(files: File[]): void
    mic(aux: boolean): void
    /** recording: discard it, stop into the box, stop and send */
    recCancel?(): void
    recStop?(): void
    recSend?(): void
    /** "/" typed at the start: the skills are wanted (loaded once) */
    skillsWanted?(): void
  }
}

interface Btn {
  label: string
  tip: string
  icon: IconName
  iconCls: string
  sw: string
  run(): void
}
const btn = (label: string, tip: string, icon: IconName, run: () => void, iconCls = 'size-5', sw = '1.75'): Btn => ({ label, tip, icon, iconCls, sw, run })

/** +'s card with none of its rows chosen (T834) */
const NONE = -100

/** Where words were put in, when that is all that changed (null: more than that changed). */
function insertedAt(was: string, now: string): number | null {
  if (now.length < was.length) return null
  let a = 0
  while (a < was.length && was[a] === now[a]) a++
  return now.endsWith(was.slice(a)) ? a : null
}

/** The words while they are said: where the box's own words are, the last of them in sight. On the New input page,
 * under the buttons, which stay where they were (a second press where it started sends it: r245). */
function SaidSoFar({ text }: { text: string }) {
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

export function Composer({ line, waiting = null, lineOn, placeholder, sendWord, text, desk, composePage, micTip, files, doubts, words, hasFiles = false, attach = true, addOpen = false, boxRef, fieldRef, rec = null, said = '', skills = [], on }: ComposerProps) {
  const area = useRef<HTMLTextAreaElement | null>(null)
  // T821: the skills that fit the "/" being typed, the one chosen, and the words Esc closed the list for
  const [skillSel, setSkillSel] = useState(addOpen ? NONE : 0)
  const [skillsOff, setSkillsOff] = useState(false) // Esc or leaving the box closed it, until the words change
  // T834: + opens a card of files and the skills (the phone has no easy "/"); it closes on a pick, Esc or a tap elsewhere
  const [plus, setPlus] = useState(addOpen)
  const plusCard = useRef<HTMLDivElement | null>(null)
  const plusBtn = useRef<HTMLButtonElement | null>(null)
  const plusMenu = plus && !rec && attach
  const menu = plusMenu ? skills : rec || skillsOff ? null : skillMenu(text, skills)
  const sel = menu ? Math.min(skillSel, menu.length - 1) : 0
  useEffect(() => {
    if (attach) on.skillsWanted?.() // the skills known before + is first tapped
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attach])
  useEffect(() => {
    if (!plusMenu) return
    const away = (e: PointerEvent) => {
      const t = e.target as Node
      if (!plusCard.current?.contains(t) && !plusBtn.current?.contains(t)) setPlus(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setPlus(false)
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', esc, true)
    }
  }, [plusMenu])
  const pickSkill = (sk: Skill) => {
    const v = pickedSkill(sk)
    mine.current = { text: v, start: v.length, end: v.length } // the caret after the space, where you go on
    // back into the box in the tap itself: picked from +'s card the box had left it, and iOS shows its keyboard only
    // for a focus in the tap
    if (area.current && document.activeElement !== area.current) area.current.focus()
    on.text(v)
    setSkillSel(0)
    setPlus(false)
    // the caret is placed as the words are put in (below); here only back into the box, and not over a key typed
    // since (the check found a key typed at once put before the space)
    requestAnimationFrame(() => {
      const t = area.current
      if (!t) return
      if (document.activeElement !== t) t.focus()
      if (t.value === v) t.setSelectionRange(v.length, v.length)
    })
  }
  const box = useRef<HTMLDivElement | null>(null)
  const back = useRef<HTMLDivElement | null>(null)
  // the quote lines of comments on a document ("> “…”") are drawn quieter, as quotes, behind the words you edit
  const quoted = text.split('\n').some((l) => VC_MARK.test(l))
  const picker = useRef<HTMLInputElement>(null)
  // T834 r1438: the phone's ways to add files, each opened at once where the phone lets it (the camera, the Files
  // app); its photos come through the phone's own menu (a page cannot open them alone). The desktop has one.
  const camera = useRef<HTMLInputElement>(null)
  const photos = useRef<HTMLInputElement>(null)
  const anyFile = useRef<HTMLInputElement>(null)
  const open = (way: 'files' | 'camera' | 'photos' | 'any') => {
    setPlus(false)
    ;({ files: picker, camera, photos, any: anyFile })[way].current?.click()
  }
  const adds: AddRow[] = desk
    ? [{ label: 'Files', icon: 'file', run: () => open('files') }]
    : [
        { label: 'Camera', icon: 'camera', run: () => open('camera') },
        { label: 'Photos', icon: 'image', run: () => open('photos') },
        { label: 'Files', icon: 'file', run: () => open('any') },
      ]
  const has = !!text.trim() || hasFiles
  // where you were in the words: words put in from elsewhere (a voice note's, another tab's) keep your place in
  // yours, as typing there would
  const mine = useRef({ text, start: text.length, end: text.length })
  // words longer than the box fade at its bottom while more of them is below
  const more = (t: HTMLTextAreaElement) => t.toggleAttribute('data-more', t.scrollTop + t.clientHeight < t.scrollHeight - 2)
  const keep = (t: HTMLTextAreaElement) => {
    mine.current = { text: t.value, start: t.selectionStart, end: t.selectionEnd }
  }
  useLayoutEffect(() => {
    const t = area.current
    const was = mine.current
    if (!t) return
    if (text === was.text) { // words put in here (a skill picked): the caret where they said, at once
      if (t.selectionStart !== was.start || t.selectionEnd !== was.end) t.setSelectionRange(was.start, was.end)
      return
    }
    const at = insertedAt(was.text, text)
    if (was.text && at != null) {
      const by = text.length - was.text.length
      const move = (i: number) => (i > at ? i + by : i)
      t.setSelectionRange(move(was.start), move(was.end))
    }
    keep(t)
  }, [text])
  useLayoutEffect(() => {
    const t = area.current
    const b = box.current
    if (!t || !b) return
    // empty is one line; past one line (measured beside the buttons) the words take the box's whole width and the
    // buttons go to a row under them, on the phone as on the desktop
    b.removeAttribute('data-multi')
    t.style.height = ''
    if (rec && said) return // the words show over the recording's bar, not in here
    if (t.value) {
      t.style.height = 'auto'
      t.style.height = Math.min(t.scrollHeight, desk && composePage ? 320 : 192) + 'px'
    }
    if (t.value && (t.value.includes('\n') || t.scrollHeight > 52)) {
      b.setAttribute('data-multi', '')
      t.style.height = 'auto'
      t.style.height = Math.min(t.scrollHeight, 192) + 'px'
    }
    more(t)
  })
  return (
    <div
      ref={(el) => {
        box.current = el
        if (boxRef) boxRef.current = el
      }}
      id="composer"
      className="group/box relative flex flex-col rounded-4xl border border-zinc-200 bg-white shadow-sm focus-within:border-zinc-300 lg:mx-auto lg:max-w-[42rem] dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-none dark:focus-within:border-zinc-700"
    >
      {waiting ? (
        <div className="@container flex h-8 items-center gap-1.5 pt-1 pr-1.5 pl-4 text-[13px] text-zinc-500 dark:text-zinc-400">
          <ScopeLine line={waiting} on={lineOn} />
        </div>
      ) : null}
      <div hidden={!line} className="@container flex h-8 items-center gap-1.5 pt-1 pr-1.5 pl-4 text-[13px] text-zinc-500 dark:text-zinc-400">
        {line ? <ScopeLine line={line} on={lineOn} /> : null}
      </div>
      {files}
      {doubts}
      {rec && said ? <SaidSoFar text={said} /> : null}
      {menu ? (
        <SkillMenu
          menu={menu}
          sel={plusMenu ? skillSel : sel}
          typed={plusMenu ? '' : text}
          cardRef={plusCard}
          adds={plusMenu ? adds : undefined}
          on={{ pick: pickSkill, select: setSkillSel }}
        />
      ) : null}
      <div className={`flex items-end gap-1.5 p-1 group-data-[multi]/box:flex-wrap lg:gap-0.5 lg:group-data-[compose]/app:order-first ${attach || rec ? '' : 'pl-3 group-data-[multi]/box:justify-end group-data-[multi]/box:pl-1'}`}>
        <button
          hidden={!rec && !attach}
          aria-label={rec ? 'Discard the recording' : 'Add files'}
          title={desk ? (rec ? 'Discard · Esc' : 'Add files') : undefined}
          ref={plusBtn}
          aria-expanded={rec || !skills.length ? undefined : plus}
          onClick={() => {
            if (rec) return on.recCancel?.()
            if (!skills.length) return picker.current?.click() // no skills: + is files, as before
            setSkillSel(NONE) // none chosen until pointed at (-1, -2 ...: the rows that add files)
            setPlus(!plus)
          }}
          className={`${HIT} grid size-8.5 shrink-0 place-items-center rounded-full text-zinc-500 group-data-[multi]/box:mr-auto hover:bg-zinc-100 aria-expanded:bg-zinc-100 aria-expanded:text-zinc-800 dark:aria-expanded:bg-zinc-800 dark:aria-expanded:text-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100`}
        >
          <Icon n={rec ? 'x' : 'plus'} c="size-5" />
        </button>
        <div className="grid min-w-0 flex-1 has-[textarea[data-more]]:mask-b-from-[calc(100%-1.5rem)] group-data-[multi]/box:order-first group-data-[multi]/box:basis-full group-data-[multi]/box:px-2 group-data-[multi]/box:pt-1">
          {quoted && !rec && !words ? (
            // the same words, behind the field's own (which are clear): the same font, size and wrapping, so each
            // letter is where the field has it; it takes no room of its own and scrolls with the field
            <div
              ref={back}
              aria-hidden
              className="pointer-events-none col-start-1 row-start-1 overflow-hidden px-1 py-[5px] text-[16px] leading-6 break-words whitespace-pre-wrap [contain:size] roomy:text-[15px]"
            >
              {text.split('\n').map((l, i) => (
                <span key={i}>
                  {i ? '\n' : ''}
                  {VC_MARK.test(l) ? (
                    <>
                      <span className="text-transparent">{l.slice(0, 2)}</span>
                      <span className="rounded bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">{l.slice(2)}</span>
                    </>
                  ) : (
                    l
                  )}
                </span>
              ))}
              {'\u200b'}
            </div>
          ) : null}
          <textarea
            ref={(el) => {
              area.current = el
              fieldRef?.(el)
            }}
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-label="Input"
            className={`col-start-1 row-start-1 max-h-48 min-h-8.5 w-full min-w-0 resize-none bg-transparent px-1 py-[5px] text-[16px] leading-6 outline-none placeholder:text-zinc-500 dark:placeholder:text-zinc-400 roomy:text-[15px] lg:scrollbar-thin ${rec || words ? 'invisible' : ''} ${quoted ? 'text-transparent caret-zinc-900 selection:bg-blue-500/25 dark:caret-zinc-100' : ''}`}
            onScroll={(e) => {
              if (back.current) back.current.scrollTop = e.currentTarget.scrollTop
              more(e.currentTarget)
            }}
            onChange={(e) => {
              keep(e.currentTarget)
              if (e.currentTarget.value.startsWith('/') && !text.startsWith('/')) on.skillsWanted?.()
              setSkillSel(0)
              setSkillsOff(false)
              on.text(e.currentTarget.value)
            }}
            onSelect={(e) => keep(e.currentTarget)}
            onBlur={() => setSkillsOff(true)}
            onKeyDown={(e) => {
              if (menu && !e.nativeEvent.isComposing) {
                const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
                if (step) {
                  e.preventDefault()
                  return setSkillSel((sel + step + menu.length) % menu.length)
                }
                if ((e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') {
                  e.preventDefault()
                  return pickSkill(menu[sel])
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  return setSkillsOff(true)
                }
              }
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                on.send()
              }
            }}
            onPaste={(e) => {
              const list = [...(e.clipboardData?.files || [])]
              if (list.length) {
                e.preventDefault()
                on.attach(list)
              }
            }}
          />
          {rec ? null : words}
          {/* the same box while recording, wherever it is */}
          <div hidden={!rec} role="status" aria-label="Recording" className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5 px-1">
            {rec ? <RecBar time={rec.time} levels={rec.levels} /> : null}
          </div>
        </div>
        {(() => {
          // a second press where the recording started sends it; the other button stops it into the box
          const recSend = btn('Stop and send', 'Stop and send · ⇧↵', 'up', () => on.recSend?.(), 'size-5', '2')
          const recStop = btn('Stop and put words in the box', 'Stop, words into the box · ↵', 'check', () => on.recStop?.(), 'size-5', '2.5')
          const mic = (aux: boolean, cls?: string) => btn('Record a voice note', micTip, 'mic', () => on.mic(aux), cls)
          const main = rec ? (rec.from === 'main' ? recSend : recStop) : has ? btn(`${sendWord} (Shift + Enter)`, `${sendWord} · ⇧↵`, 'up', on.send, 'size-5', '2.25') : mic(false)
          const aux = rec ? (rec.from === 'main' ? recStop : recSend) : mic(true, 'size-5')
          return (
            <>
              <button
                data-box="aux"
                aria-label={aux.label}
                title={desk ? aux.tip : undefined}
                hidden={!(rec || has)}
                onClick={aux.run}
                className={`${HIT} mr-3 grid size-8.5 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 lg:mr-0 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100`}
              >
                <Icon n={aux.icon} c={aux.iconCls} sw={aux.sw} />
              </button>
              <button
                data-box="main"
                aria-label={main.label}
                title={desk ? main.tip : undefined}
                onClick={main.run}
                className={`${HIT} grid size-8.5 shrink-0 place-items-center rounded-full bg-zinc-900 text-white disabled:opacity-25 lg:hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:lg:hover:bg-white`}
              >
                <Icon n={main.icon} c={main.iconCls} sw={main.sw} />
              </button>
            </>
          )
        })()}
      </div>
      {(
        [
          [picker, {}],
          [camera, { accept: 'image/*', capture: 'environment' }],
          [photos, { accept: 'image/*,video/*' }],
          [anyFile, { accept: '*/*' }],
        ] as const
      ).map(([ref, how], k) => (
        <input
          key={k}
          ref={ref}
          type="file"
          multiple={!('capture' in how)}
          hidden
          {...how}
          onChange={(e) => {
            on.attach([...(e.target.files || [])])
            e.target.value = ''
          }}
        />
      ))}
    </div>
  )
}

/** × at the end of the line: it goes (`cancel`: what it names, still on its way, is not sent, T666) */
const Dismiss = ({ onClick, cancel = false }: { onClick(): void; cancel?: boolean }) => (
  <button onClick={onClick} aria-label={cancel ? 'Cancel' : 'Dismiss'} {...(cancel ? { title: 'Cancel: it is not sent' } : {})} className={`-my-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 ${MUTED}`}>
    <Icon n="x" c="size-3.5" sw="2" />
  </button>
)

const Pulse = () => <span className="size-2 shrink-0 animate-pulse rounded-full bg-blue-500 dark:bg-blue-400" />
/** what became of it, its mark by its tone (model/inputStates): moving while Taska is on it, red when it failed,
 * green once it went somewhere, grey where it rests; a move and an undo say so */
const MARK: Record<InputTone, ReactNode> = {
  busy: <Pulse />,
  failed: <Icon n="alert" c="size-4 text-red-600 dark:text-red-400" sw="2" />,
  done: (
    <span className="grid size-4 shrink-0 place-items-center rounded-full bg-emerald-500 text-white dark:bg-emerald-400 dark:text-emerald-950">
      <Icon n="check" c="size-3" sw="3" />
    </span>
  ),
  quiet: <span className="size-2 shrink-0 rounded-full bg-zinc-400" />,
  plain: (
    <span className="grid size-4 shrink-0 place-items-center rounded-full bg-emerald-500 text-white dark:bg-emerald-400 dark:text-emerald-950">
      <Icon n="check" c="size-3" sw="3" />
    </span>
  ),
}
const BECAME_MARK: Partial<Record<InputState, ReactNode>> = { moved: <Icon n="arrow" c="size-4 text-zinc-500" sw="2" />, undone: <Icon n="undo" c="size-4 text-zinc-500" sw="2" /> }
/** what is on its way, in its tone: amber while it waits for Taska, red when Taska said no */
const LINE_TONE: Record<OutTone, string> = { busy: '', partial: 'text-amber-600 dark:text-amber-400', failed: 'text-red-600 dark:text-red-400' }

/** The line above the box: what happened to what you sent last; while it is on its way, its × cancels it. */
export function Feedback({ line, on }: { line: FeedbackLine | null; on: { dismiss(): void; cancel(q: string): void; retry(q: string): void; edit(q: string): void; open(n: number): void; undoFiling(): void; move(): void; retryOrganizer(): void } }) {
  const link = (label: string, run: () => void) => (
    <button onClick={run} className="-my-2 h-11 shrink-0 rounded-full px-2 font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-400/10">
      {label}
    </button>
  )
  const more = (n: number) => (n > 0 ? ` (+${n})` : '')
  let node: ReactNode = null
  if (line)
    switch (line.kind) {
      case 'going': {
        const tone = LINE_TONE[line.show.tone]
        node = (
          <>
            {line.show.tone === 'busy' ? <Pulse /> : <Icon n="alert" c={`size-4 ${tone}`} sw="2" />}
            <span className={`min-w-0 flex-1 truncate ${line.show.tone === 'failed' ? tone : ''}`}>
              {line.show.say}
              {more(line.more)} · {line.text}
            </span>
            {line.show.acts.includes('retry') ? link(OUT_ACT_WORD.retry, () => on.retry(line.q)) : null}
            {line.show.acts.includes('edit') ? link(OUT_ACT_WORD.edit, () => on.edit(line.q)) : null}
            {line.show.acts.includes('cancel') ? <Dismiss cancel onClick={() => on.cancel(line.q)} /> : null}
          </>
        )
        break
      }
      case 'became': {
        const { b } = line
        const tone = INPUT_STATES[b.k].tone
        const first = b.k === 'filed' ? b.tasks[0]?.task : b.k === 'answer' ? b.task : undefined
        const act = (a: InputAct) =>
          a === 'open' && b.k === 'moved' ? (
            <a key={a} href={b.href} className="-my-2 flex h-11 shrink-0 items-center rounded-full px-2 font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-400/10">
              {b.as || INPUT_ACT_WORD.open}
            </a>
          ) : (
            <span key={a} className="contents">
              {link(INPUT_ACT_WORD[a], () => (a === 'open' ? first && on.open(first.n) : a === 'undo' ? on.undoFiling() : a === 'move' ? on.move() : on.retryOrganizer()))}
            </span>
          )
        node = (
          <>
            {BECAME_MARK[b.k] ?? MARK[tone]}
            <span className={`line-clamp-2 min-w-0 flex-1 leading-snug ${tone === 'failed' ? 'text-red-600 dark:text-red-400' : ''}`} title={b.k === 'failed' ? b.raw : undefined}>
              {line.text}
            </span>
            {line.acts.map(act)}
            <Dismiss onClick={on.dismiss} />
          </>
        )
        break
      }
    }
  return (
    <div
      hidden={!line}
      role="status"
      className="mb-1.5 flex min-h-7 items-center gap-2 rounded-full bg-white/95 pr-1 pl-2.5 text-[13px] text-zinc-600 lg:mx-auto lg:max-w-[42rem] dark:bg-zinc-950/95 dark:text-zinc-300"
    >
      {node}
    </div>
  )
}
