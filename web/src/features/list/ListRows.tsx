// The task list's rows: a task (state icon, coloured code and title, one meta line), a task that waits on you (an
// amber bar, what the agent said, its one action on the thumb side), a row you just acted on (one quiet line), and the
// group heads. Props only: the list container works out what each row says.

import { useRef, type ReactNode } from 'react'
import { useSwiped } from '../../ui/rowSwipe'
import { deskSlots, forward, backward, type Slot } from '../../model/actions'
import { TASK_ACTS, actTip } from '../../model/taskActs'
import { closed, statusWord } from '../../model/tasks'
import { needRow, shownStatus, type NeedAct } from '../../model/needStates'
import type { Task, RuleProposal } from '../../model/types'
import { plural, whoName } from '../../model/words'
import { Avatar, Count, DraftMark, Hit, Pic, Soft, Who } from '../../ui/bits'
import { Icon, StateIcon } from '../../ui/Icon'
import { ACTION_PILL, MUTED, NEED, PRI_TEXT, CODE_TEXT, actBg, actIcon, actText, needOfAct } from '../../ui/tones'

/** What a row needs to know beyond its task. */
export interface RowFacts {
  code: string
  parentCode: string | null
  /** the first picture of what it was made from */
  image: { f: string; src: string } | null
  kids: { done: number; all: number } | null
  openKids: number
  talk: number
  draft: boolean
  next: boolean
  unread: boolean
  worker: { by: string; tip: string } | null
  /** the day its Later ends, as said ("Mon", "Nov 21"; D115 #21) */
  laterOn?: string
  /** work in progress: what its agent last said, how long ago, and whether over an hour (D115 #30) */
  news: { text: string; age: string; quiet: boolean } | null
  /** where the searched words were found, when not in the title */
  hitLine: string | null
  /** the tasks it waits for (D152 prototype: blocked by) */
  waitsFor?: readonly { n: number; code: string }[]
}

export interface RowEvents {
  /** a row clicked (the desktop's Cmd- or Shift-click picks it instead) */
  open(n: number, how?: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): void
  /** `from`: the button pressed (Later's choices open at it on the desktop, D115 #21) */
  act(n: number, field: string, value: string, label: string, from?: Element): void
  need(n: number, action: string): void
  reopen(n: number): void
  fold(n: number): void
  goto(n: number): void
  picture(group: string, f: string): void
  /** a # tag tapped: the list shows the tasks with it (T855) */
  tag(t: string): void
}

export interface RowLook {
  current: boolean
  selected: boolean
  words: readonly string[]
  desk: boolean
  /** being dragged, or where the dragged one would go: before, after or under it */
  drag?: 'dragging' | 'before' | 'after' | 'into'
  /** drawn swiped this far (the phone; right: mid-swipe forward, left: the ways back left open) */
  swiped?: number
}

/** A row's marks while a task is dragged. */
const dragMarks = (look: RowLook) => (look.drag === 'dragging' ? { 'data-dragging': '' } : look.drag ? { 'data-drop': look.drag } : {})

// The dark tints are opaque (the colours laid on the page's zinc-950): the row's buttons take the row's colour and
// hide the title under them. A picked row stays blue under the pointer.
const ROW_TINT =
  'data-sel:bg-blue-100 dark:data-sel:bg-[color-mix(in_oklab,var(--color-blue-400)_20%,var(--color-zinc-950))] lg:data-sel:hover:bg-blue-100 dark:lg:data-sel:hover:bg-[color-mix(in_oklab,var(--color-blue-400)_20%,var(--color-zinc-950))] lg:hover:bg-zinc-50 dark:lg:hover:bg-[color-mix(in_oklab,var(--color-zinc-900)_70%,var(--color-zinc-950))] lg:aria-[current=true]:bg-blue-50 dark:lg:aria-[current=true]:bg-[color-mix(in_oklab,var(--color-blue-400)_10%,var(--color-zinc-950))] pointer-coarse:transition-colors pointer-coarse:delay-75'
// rows out of sight are not laid out until they scroll near (a long list shows at once)
export const ARTICLE =
  '[contain-intrinsic-size:auto_64px] [content-visibility:auto] relative border-b border-zinc-100 data-dragging:opacity-40 after:pointer-events-none after:absolute after:inset-0 after:z-10 data-[drop=before]:after:shadow-[inset_0_2px_0_0_var(--color-blue-500)] data-[drop=after]:after:shadow-[inset_0_-2px_0_0_var(--color-blue-500)] data-[drop=into]:after:bg-blue-500/10 data-[drop=into]:after:ring-2 data-[drop=into]:after:ring-blue-500 data-[drop=into]:after:ring-inset dark:border-zinc-800/70 dark:data-[drop=into]:after:bg-blue-400/15'
const PAD = ['pl-4', 'pl-10', 'pl-16', 'pl-22', 'pl-28', 'pl-34', 'pl-40', 'pl-46', 'pl-52']
const pad = (depth: number) => PAD[Math.min(depth, 8)]

const marks = (look: RowLook) => ({
  ...(look.current ? { 'aria-current': 'true' as const } : {}),
  ...(look.selected ? { 'data-sel': '' } : {}),
})

/** A # tag beside a title: a tap shows the tasks with it (T855). */
function TagMark({ t, onTag }: { t: string; onTag?(t: string): void }) {
  return (
    <button
      title={`Tasks with #${t}`}
      onClick={(e) => (e.stopPropagation(), onTag?.(t))}
      className="ml-1.5 inline-flex h-5 shrink-0 translate-y-[-1px] items-center rounded-md bg-zinc-100 px-1.5 align-middle text-xs font-medium text-zinc-600 first-of-type:ml-2 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
    >
      #{t}
    </button>
  )
}

function CodeTitle({ it, code, look, struck, unread, tags, onTag }: { it: Task; code: string; look: RowLook; struck: boolean; unread?: boolean; tags?: readonly string[]; onTag?(t: string): void }) {
  // the phone: two lines, the tags after the title's words; the desktop: one line, the title cut short before the tags
  return (
    <p className={`line-clamp-2 text-[15px] leading-snug font-medium lg:line-clamp-1 ${tags?.length ? 'lg:flex lg:items-baseline' : ''}`}>
      <span className={`mr-1.5 font-mono text-[13px] font-bold lg:shrink-0 ${CODE_TEXT}`}>
        <Hit text={code} words={look.words} />
      </span>
      {/* T934 (Yadong r1563): between the code and the title, in the words' own gap, so it takes no room of its own */}
      {unread ? <span className="mr-1.5 inline-block size-1.5 shrink-0 rounded-full bg-blue-600 align-middle lg:self-center dark:bg-blue-400" title="New from an agent" /> : null}
      <span className={`${struck ? 'line-through decoration-zinc-400' : ''} ${tags?.length ? 'lg:min-w-0 lg:truncate' : ''}`}>
        <Hit text={it.title} words={look.words} />
      </span>
      {tags?.map((t) => <TagMark key={t} t={t} onTag={onTag} />)}
    </p>
  )
}

/** A group's tasks finished, as a number and a thin bar (T856). */
function GroupProgress({ done, all }: { done: number; all: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={`${done} of ${all} finished`}>
      {done}/{all}
      <span className="h-1 w-12 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
        <span className="block h-full rounded-full bg-emerald-500 dark:bg-emerald-400" style={{ width: `${all ? Math.round((done / all) * 100) : 0}%` }} />
      </span>
    </span>
  )
}

function HitLine({ text, words }: { text: string | null; words: readonly string[] }) {
  return text ? (
    <p className="mt-0.5 line-clamp-1 text-[13px] text-zinc-500 dark:text-zinc-400">
      <Hit text={text} words={words} />
    </p>
  ) : null
}

/** The agent working on a task in progress. */
function WorkerMark({ worker }: { worker: NonNullable<RowFacts['worker']> }) {
  return (
    <span
      aria-label={worker.tip}
      title={worker.tip}
      className="inline-flex shrink-0 rounded-md"
    >
      <Avatar by={worker.by} />
    </span>
  )
}

/** The desktop's quick actions, shown on hover over the end of the title, each in its own place. */
function RowActs({ it, needs, on }: { it: Task; needs: boolean; on: RowEvents }) {
  const acts = deskSlots(it, needs).filter((a): a is Slot => a !== null)
  return (
    <div className="relative hidden shrink-0 self-stretch bg-inherit lg:block">
      <div data-row-acts className="absolute inset-y-0 right-0 hidden items-center gap-0.5 bg-inherit [mask-image:linear-gradient(to_right,transparent,black_1.5rem)] pl-6 group-hover:flex">
        {acts.map(([f, v, act]) => (
          <button
            key={act}
            title={actTip(act)}
            aria-label={TASK_ACTS[act].label}
            onClick={(e) => (e.stopPropagation(), f === 'reopen' ? on.reopen(it.n) : on.act(it.n, f, v, TASK_ACTS[act].label, e.currentTarget))}
            className={`grid size-8 place-items-center rounded-lg hover:bg-zinc-900/7 dark:hover:bg-white/10 ${actText(act)}`}
          >
            <Icon n={actIcon(act)} c="size-[18px]" />
          </button>
        ))}
      </div>
    </div>
  )
}

/** The phone's swipe layers under a row: right, the step forward; left, the way back. */
function SwipeLayers({ it, openKids, swiped, on, children }: { it: Task; openKids: number; swiped?: number; on: RowEvents; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  useSwiped(row, swiped)
  const fwd = forward(it)
  const back = backward(it)
  const left = fwd?.[1] === 'done' ? openKids : 0
  const need = fwd && needOfAct(fwd[2])
  return (
    <div className="relative overflow-hidden">
      <div
        data-swipe-left
        hidden
        className={`absolute inset-0 flex items-center gap-2 pl-6 text-sm font-semibold ${need ? NEED[need].btn : 'bg-emerald-600 text-white dark:bg-emerald-500'}`}
      >
        {fwd ? (
          <>
            <Icon n={actIcon(fwd[2])} c="size-5" />
            <span className="flex flex-col leading-tight">
              {TASK_ACTS[fwd[2]].label}
              {left ? <span className="text-xs font-normal">{left} open</span> : null}
            </span>
          </>
        ) : null}
      </div>
      <div data-swipe-right hidden className="absolute inset-y-0 right-0 flex">
        {back.map(([f, v, act], i) => (
          <button
            key={act}
            onClick={() => (act === 'not-yet' ? on.reopen(it.n) : on.act(it.n, f, v, TASK_ACTS[act].label))}
            className={`flex w-19 flex-col items-center justify-center gap-1 text-xs font-semibold text-white ${actBg(act) || (i % 2 ? 'bg-zinc-500 dark:bg-zinc-600' : 'bg-zinc-600 dark:bg-zinc-700')}`}
          >
            <Icon n={actIcon(act)} c="size-5" />
            {TASK_ACTS[act].label}
          </button>
        ))}
      </div>
      <div ref={row} data-swipe={it.n} className="relative touch-pan-y bg-white transition-transform duration-200 select-none [-webkit-touch-callout:none] dark:bg-zinc-950">
        {children}
      </div>
    </div>
  )
}

function Shell({ it, look, facts, on, children }: { it: Task; look: RowLook; facts: RowFacts; on: RowEvents; children: ReactNode }) {
  return (
    <article data-n={it.n} {...dragMarks(look)} className={ARTICLE}>
      <SwipeLayers it={it} openKids={facts.openKids} swiped={look.swiped} on={on}>
        {children}
      </SwipeLayers>
    </article>
  )
}


/** The list narrower than about 90% of its width by default on the desktop (360px; 420px wide, 460px huge): an
 * action's pill (Answer, Accept ...) keeps its icon only, its name in the tip (T764, Yadong r1284; T678). */
export const NARROW_HIDE = '@max-[324px]/list:hidden wide:@max-[378px]/list:hidden huge:@max-[414px]/list:hidden'
export const NARROW_PILL =
  '@max-[324px]/list:w-8 @max-[324px]/list:min-w-0 @max-[324px]/list:px-0 wide:@max-[378px]/list:w-8 wide:@max-[378px]/list:min-w-0 wide:@max-[378px]/list:px-0 huge:@max-[414px]/list:w-8 huge:@max-[414px]/list:min-w-0 huge:@max-[414px]/list:px-0'

export function TaskRow(props: {
  it: Task
  depth: number
  band: string
  foldable: boolean
  folded: boolean
  facts: RowFacts
  look: RowLook
  on: RowEvents
  /** what you just did to it, while the list holds still: the row stays, saying it (T699) */
  said?: string
  /** that change closed it (done, Won't do ...): its title struck and faded; approved or sent back it is not (T766) */
  struck?: boolean
}) {
  const { it, depth, band, foldable, folded, facts, look, on, said, struck = false } = props
  const isClosed = closed(it.status)
  const meta: ReactNode[] = [
    (
      <span key="p" className={PRI_TEXT[it.pri]}>
        {it.pri}
      </span>
    ),
    facts.draft ? (
      <DraftMark key="s" />
    ) : it.status === 'doing' && it.stuck ? (
      // T898: marked in progress, and no agent session is on it
      <span key="s" className="font-semibold text-red-600 dark:text-red-400">
        Stuck
      </span>
    ) : it.status === 'doing' && facts.news ? (
      // what its agent last said and how long ago, amber after an hour without news (D115 #30)
      <span key="s" className="flex min-w-0 items-center gap-1" title={facts.news.text}>
        <span className="min-w-0 truncate">{facts.news.text}</span>
        <span className={`shrink-0 ${facts.news.quiet ? 'text-amber-700 dark:text-amber-400' : ''}`}>· {facts.news.age}</span>
      </span>
    ) : it.status === 'doing' ? (
      <span key="s">In progress</span>
    ) : said ? (
      <span key="s">{said}</span>
    ) : isClosed && band !== 'retired' ? (
      <span key="s">{statusWord(it)}</span>
    ) : null,
    it.when === 'later' && !isClosed ? (
      <Soft key="l">{facts.laterOn ? `Later · ${facts.laterOn}` : 'Later'}</Soft>
    ) : facts.next ? (
      <span key="l" className="font-semibold text-zinc-700 dark:text-zinc-200">
        Next
      </span>
    ) : null,
    it.parent && !depth && facts.parentCode ? (
      <button key="u" title="Part of" className="hover:underline" onClick={(e) => (e.stopPropagation(), on.goto(it.parent as number))}>
        ↳ {facts.parentCode}
      </button>
    ) : null,
    facts.waitsFor?.length ? (
      <button key="b" className="shrink-0 hover:underline" onClick={(e) => (e.stopPropagation(), on.goto(facts.waitsFor?.[0]?.n ?? it.n))}>
        Waits for {facts.waitsFor.map((w) => w.code).join(', ')}
      </button>
    ) : null,
    it.group ? (
      <GroupProgress key="c" done={facts.kids?.done ?? 0} all={facts.kids?.all ?? 0} />
    ) : facts.kids ? (
      <Count key="c" icon="subtasks" n={`${facts.kids.done}/${facts.kids.all}`} label="Subtasks finished" />
    ) : facts.talk ? (
      <Count key="c" icon="comment" n={facts.talk} label={plural(facts.talk, 'comment')} />
    ) : null,
    it.status === 'doing' && !it.stuck && facts.worker ? <WorkerMark key="w" worker={facts.worker} /> : null,
    // where a group stands, in one line (T867)
    it.group && it.next ? (
      <span key="now" title={it.next} className="min-w-0 truncate font-normal text-zinc-600 dark:text-zinc-300">
        {it.next.split('\n')[0]}
      </span>
    ) : null,
  ].filter(Boolean)
  return (
    <Shell it={it} look={look} facts={facts} on={on}>
      <div
        {...marks(look)}
        onClick={(e) => on.open(it.n, e)}
        className={`group relative flex cursor-pointer items-start gap-3 py-2.5 pr-3 ${pad(depth)} ${(isClosed && !it.archived) || struck ? 'opacity-55' : ''} ${ROW_TINT}`}
      >
        {it.group ? <Icon n="folder" c="mt-px size-5 shrink-0 text-zinc-500 dark:text-zinc-400" /> : <StateIcon {...shownStatus(it)} />}
        <div className="min-w-0 flex-1">
          <CodeTitle it={it} code={facts.code} look={look} struck={(isClosed && !it.archived) || struck} unread={facts.unread} tags={it.tags} onTag={on.tag} />
          <HitLine text={facts.hitLine} words={look.words} />
          {meta.length ? (
            <div className="mt-1 flex items-center gap-x-2.5 overflow-hidden text-xs font-medium whitespace-nowrap text-zinc-500 dark:text-zinc-400">
              {meta}
            </div>
          ) : null}
        </div>
        <RowActs it={it} needs={false} on={on} />
        {facts.image ? (
          <button
            aria-label="View image"
            onClick={(e) => (e.stopPropagation(), on.picture('row' + it.n, (facts.image as { f: string }).f))}
            className="-my-0.5 grid size-11 shrink-0 place-items-center rounded-lg hover:brightness-95 dark:hover:brightness-110"
          >
            <span className="size-10 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900">
              <Pic src={facts.image.src} cls="size-full object-cover" />
            </span>
          </button>
        ) : null}
        {foldable ? (
          <button
            aria-expanded={!folded}
            aria-label={`${folded ? 'Show' : 'Hide'} subtasks`}
            onClick={(e) => (e.stopPropagation(), on.fold(it.n))}
            className={`-my-2 -mr-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300 ${MUTED}`}
          >
            <Icon n={folded ? 'right' : 'down'} c="size-4" sw="2" />
          </button>
        ) : null}
      </div>
    </Shell>
  )
}

/** `said`: what you just did, while the list holds still: the same row, its button disabled saying it in the past tense
 * (T699, as a decided card, r1003); its title struck only when that closed it (Accepted, Declined), never when approved
 * (T766: it is work to do now). */
export function NeedsRow({ it, depth, facts, look, excerpt, said, struck = false, act, on }: { it: Task; depth: number; facts: RowFacts; look: RowLook; excerpt: string; said?: string; struck?: boolean; act?: NeedAct; on: RowEvents }) {
  // its pill: what it needs from you (model/needStates); held after you acted, as it was
  const v = act ?? needRow(it)?.act ?? 'accept'
  const label = said ?? TASK_ACTS[v].label
  return (
    <Shell it={it} look={look} facts={facts} on={on}>
      <div
        {...marks(look)}
        onClick={(e) => on.open(it.n, e)}
        className={`group relative flex cursor-pointer items-center gap-3 py-2.5 pr-3 ${pad(depth)} ${ROW_TINT}`}
      >
        <span className="self-start">
          <StateIcon {...shownStatus(it)} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[15px] leading-snug font-medium lg:line-clamp-1">
            <span className={`mr-1.5 font-mono text-[13px] font-bold ${CODE_TEXT}`}>{facts.code}</span>
            <span className={struck ? 'text-zinc-500 line-through decoration-zinc-400 dark:text-zinc-400' : ''}>{it.title}</span>
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-2 text-xs font-medium">
            {<span className={`shrink-0 ${PRI_TEXT[it.pri]}`}>{it.pri}</span>}
            {facts.draft ? <DraftMark /> : null}
            {it.when === 'later' ? (
              <span className="shrink-0">
                <Soft>Later</Soft>
              </span>
            ) : null}
            {it.parent && !depth && facts.parentCode ? (
              <button
                title="Part of"
                onClick={(e) => (e.stopPropagation(), on.goto(it.parent as number))}
                className="shrink-0 text-zinc-500 hover:underline dark:text-zinc-400"
              >
                ↳ {facts.parentCode}
              </button>
            ) : null}
            <span className="min-w-0 truncate font-normal text-zinc-500 dark:text-zinc-400">{excerpt}</span>
          </div>
        </div>
        <RowActs it={it} needs on={on} />
        <button
          data-need={v}
          title={said ? undefined : `${label} · A`}
          aria-label={label}
          disabled={!!said}
          onClick={(e) => (e.stopPropagation(), on.need(it.n, v))}
          className="group/pill -my-1 grid h-11 shrink-0 place-items-center outline-none disabled:cursor-not-allowed"
        >
          <span
            className={`${ACTION_PILL(v)} ${NARROW_PILL} group-disabled/pill:opacity-60 group-enabled/pill:group-hover/pill:brightness-95 group-focus-visible/pill:outline-2 group-focus-visible/pill:outline-offset-2 group-focus-visible/pill:outline-blue-500 dark:group-hover/pill:brightness-125 dark:group-focus-visible/pill:outline-blue-400`}
          >
            <Icon n={NEED[v].icon} c="size-3.5" sw="2.25" />
            {/* a narrow list keeps the icon only, its name in the tip (T678) */}
            <span className={NARROW_HIDE}>{label}</span>
          </span>
        </button>
      </div>
    </Shell>
  )
}

/** An agent's proposed change to the rules, waiting on you (T693): first in Needs you, as a task's proposal is; it
 * opens the proposal, where its changes are seen before Approve. One on shared rules names them (T896). */
export function ProposalRow({ p, onOpen }: { p: RuleProposal; onOpen(): void }) {
  return (
    <article data-proposal={p.id} className={ARTICLE}>
      <div onClick={onOpen} className={`group relative flex cursor-pointer items-center gap-2.5 py-2.5 pr-3 pl-4 ${ROW_TINT}`}>
        <span className="self-start">
          <StateIcon s="proposed" label="Proposed" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[15px] leading-snug font-medium lg:line-clamp-1">
            <span className="mr-1.5 text-[13px] font-bold text-zinc-700 dark:text-zinc-300">{p.shared ? `Shared rules “${p.shared.name}”` : 'Rules'}</span>
            {p.why}
          </p>
          <div className="mt-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
            <Who by={p.by} /> proposes a change
          </div>
        </div>
        <button title="View changes" aria-label="View changes" onClick={(e) => (e.stopPropagation(), onOpen())} className="group/pill -my-1 grid h-11 shrink-0 place-items-center outline-none">
          <span className={`${ACTION_PILL('approve')} ${NARROW_PILL} group-hover/pill:brightness-95 dark:group-hover/pill:brightness-125`}>
            <Icon n="book" c="size-3.5" sw="2.25" />
            <span className={NARROW_HIDE}>View</span>
          </span>
        </button>
      </div>
    </article>
  )
}

/** Under a parent, one line for its subtasks in Later, which the view hides; a tap shows them. */
export function HiddenKidsLine({ parent, depth, open, later, onToggle }: { parent: number; depth: number; open: boolean; later: number; onToggle(): void }) {
  return (
    <button
      data-kids-of={parent}
      aria-expanded={open}
      onClick={onToggle}
      className={`flex h-11 w-full items-center gap-1.5 border-b border-zinc-100 ${pad(depth)} text-[13px] font-semibold text-zinc-500 hover:bg-zinc-50 data-pressed:bg-zinc-100 lg:h-10 dark:border-zinc-800/70 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:data-pressed:bg-zinc-900`}
    >
      <Icon n={open ? 'down' : 'right'} c="size-4" sw="2.25" />
      {open ? 'Show fewer' : `${later} more in Later`}
    </button>
  )
}

export function ArchiveAllLine({ n, onArchive }: { n: number; onArchive(): void }) {
  return (
    <div className="flex h-11 items-center border-b border-zinc-100 pr-1 pl-4 dark:border-zinc-800/70">
      <button onClick={onArchive} className="group/arch -my-1 ml-auto flex h-11 items-center pr-2">
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-[13px] font-semibold text-emerald-800 ring-1 ring-emerald-600/20 ring-inset group-hover/arch:bg-emerald-100 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/25 dark:group-hover/arch:bg-emerald-400/20">
          <Icon n="archive" c="size-4" />
          Archive {n}
        </span>
      </button>
    </div>
  )
}

/** A task row's agent mark says who is on it, never the session (a list names no session, T711). */
export const workerTip = (by: string) => `${whoName(by)} is on it`
