// The desktop pane's bar over a document: what it is (D4 and its title, or Editing), what can be done to it (Comment
// mode and Full screen for a web page, Copy, Edit, Move, Delete), and the way back, first and plain to see. A narrow
// bar (T547: a 1100 wide window) keeps the buttons' icons and says their words under the pointer, so the title stays
// and nothing is cut.
// Props only.

import type { MouseEvent, ReactNode } from 'react'
import type { Doc } from '../../model/types'
import { Kbd } from '../../ui/bits'
import { Icon } from '../../ui/Icon'
import type { IconName } from '../../ui/icon-paths'
import { SEP_V } from '../../ui/tones'

// words shown only when the bar has room (the pane's header is the container "bar"); a web page's bar has one button
// more (Full screen, T751), so its words need more room before the title is squeezed out
const WIDE = 'hidden @2xl/bar:inline'
const WIDER = 'hidden @4xl/bar:inline'

/** A button of the bar: its icon, and its words when the bar has room (`ask`: a destructive question it asks, as
 * Delete?: always in words, in red). */
const PaneBtn = ({ pressed, icon, label, ask = false, danger = false, wide = WIDE, onClick, children }: { pressed?: boolean; icon: IconName; label: string; ask?: boolean; danger?: boolean; wide?: string; onClick(e: MouseEvent<HTMLButtonElement>): void; children?: ReactNode }) => (
  <button
    onClick={onClick}
    title={label}
    aria-label={label}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm aria-pressed:bg-amber-100 aria-pressed:text-amber-900 dark:aria-pressed:bg-amber-900/60 dark:aria-pressed:text-amber-100 ${ask ? 'bg-red-50 font-semibold text-red-600 hover:bg-red-100 dark:bg-red-400/10 dark:text-red-400 dark:hover:bg-red-400/20' : danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-400/10' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}
  >
    <Icon n={icon} c="size-4" />
    <span className={ask ? '' : wide}>{label}</span>
    {children}
  </button>
)

export function DocPaneHead({ d, editing }: { d: Pick<Doc, 'd' | 'title' | 'fmt'>; editing: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden text-sm">
      <Icon n={editing ? 'pencil' : d.fmt === 'html' ? 'web' : 'doc'} c="size-[18px] text-zinc-500 dark:text-zinc-400" />
      {editing ? <span className="font-semibold">Editing</span> : null}
      <span className="shrink-0 font-mono font-bold text-zinc-700 dark:text-zinc-200">D{d.d}</span>
      <span className={`truncate ${editing ? '' : 'font-semibold'}`}>{d.title}</span>
    </span>
  )
}

/** Delete asking again, the other buttons step aside (Delete stays where it was, at the end): a narrow bar keeps the
 * document's name in sight while you decide. */
/** A web page has no Edit (T895). `whole`: the box comments on the whole document (a Markdown one's Comment, r1095);
 * a web page's Comment picks its parts instead. */
export function DocPaneActs({ web, inspect, whole, deleting, on }: { web: boolean; inspect: boolean; whole: boolean; deleting: boolean; on: { inspect(): void; whole(): void; full(): void; copy(): void; edit(): void; move(from: HTMLElement): void; remove(): void } }) {
  if (deleting) return <PaneBtn icon="trash" label="Delete?" ask danger onClick={on.remove} />
  const on_ = web ? inspect : whole
  const wide = web ? WIDER : WIDE
  return (
    <>
      <PaneBtn pressed={on_} icon="comment" label="Comment" wide={wide} onClick={web ? on.inspect : on.whole}>
        {on_ ? (
          <span className={wide}>
            <Kbd k="Esc" />
          </span>
        ) : null}
      </PaneBtn>
      {web ? <PaneBtn icon="open" label="Full screen" wide={wide} onClick={on.full} /> : null}
      <PaneBtn icon="copy" label="Copy" wide={wide} onClick={on.copy} />
      {/* T895 r1522: a web page is the agent's to change, not edited by hand */}
      {web ? null : <PaneBtn icon="pencil" label="Edit" wide={wide} onClick={on.edit} />}
      <PaneBtn icon="arrow" label="Move" wide={wide} onClick={(e) => on.move(e.currentTarget)} />
      <span className={SEP_V} />
      <PaneBtn icon="trash" label="Delete" danger wide={wide} onClick={on.remove} />
    </>
  )
}

/** Back to where it was opened from: Documents, Activity or Deleted, else its task. */
export function DocPaneNav({ to, onBack }: { to: string; onBack(): void }) {
  return (
    <button onClick={onBack} aria-label={`Back to ${to}`} title={`Back to ${to} · Esc`} className="flex h-9 items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700">
      <Icon n="left" c="size-4" sw="2.25" />
      <span>
        <span className={WIDE}>Back to </span>
        {to}
      </span>
      <span className={WIDE}>
        <Kbd k="Esc" />
      </span>
    </button>
  )
}
