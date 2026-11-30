// T910 (D166): a form's questions as you answer them, wherever the form is: an agent's ask, its questions in a row, a
// document. Each question its own group: its words, then its options (a circle for one to pick, a box for any) or a
// field for words. Being answered, a tap changes only its own question; answered, the options keep their place and
// shape, quieter, yours ticked (r1003). Props only.

import { Kbd } from './bits'
import { Icon } from './Icon'
import { clean, inlineHtml, type InlineWorld } from './markdown/inline'
import { optionsOf, tapped, valueOf, type Fill, type Filling } from '../model/forms'
import type { Question, Values } from '../model/types'
import { FIELD } from './tones'

export interface FormProps {
  questions: readonly Question[]
  /** being answered: each question's state; null: shown as answered (`done`), or only shown */
  filling: Filling | null
  /** answered: the values given */
  done?: Values | null
  world: InlineWorld
  /** a question's state changed (the others stay as they are) */
  onFill?(id: string, f: Fill): void
  /** the number keys' hints, counted on from this option (the desktop's 1-9); none: no hints */
  keyFrom?: number | null
}

const words = (s: string, world: InlineWorld) => ({ __html: clean(inlineHtml(s, world, false)) })

export function Form({ questions, filling, done = null, world, onFill, keyFrom = null }: FormProps) {
  // each question's first option's number among the form's options (the number keys)
  const starts = questions.map((_, i) => questions.slice(0, i).reduce((n, q) => n + optionsOf(q).length, keyFrom ?? 0))
  return (
    <div data-form="" className="space-y-4">
      {questions.map((q, i) => {
        const from = starts[i]
        return (
          <div key={q.id} role="group" aria-label={q.ask} data-question={q.id} className="space-y-1.5">
            <div className="text-[15px] leading-snug font-medium" dangerouslySetInnerHTML={words(q.ask, world)} />
            <Answer q={q} fill={filling?.[q.id] ?? null} done={done?.[q.id]} world={world} onFill={onFill} keyFrom={keyFrom == null ? null : from} />
          </div>
        )
      })}
    </div>
  )
}

function Answer({ q, fill, done, world, onFill, keyFrom }: { q: Question; fill: Fill | null; done: Values[string] | undefined; world: InlineWorld; onFill?: FormProps['onFill']; keyFrom: number | null }) {
  if (q.type === 'text') {
    if (fill?.kind === 'text' && onFill)
      return <textarea rows={3} className={FIELD} placeholder="Your answer" value={fill.words} onChange={(e) => onFill(q.id, { kind: 'text', words: e.target.value })} />
    return <p className="rounded-xl border border-zinc-200 px-3 py-2.5 whitespace-pre-wrap text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">{typeof done === 'string' && done ? done : '—'}</p>
  }
  const picked = (k: number) => {
    const v = fill ? valueOf(fill) : (done ?? null)
    return Array.isArray(v) ? v.includes(k) : v === k
  }
  // the circle (or the box) and the key at the option's first line, so a long option's are plainly its own (T642 R9)
  const box = `grid size-5 shrink-0 place-items-center border-2 ${q.type === 'many' ? 'rounded-md' : 'rounded-full'}`
  const check = <Icon n="check" c="size-3.5 invisible group-aria-pressed:visible" sw="3" />
  return (
    <div className="space-y-1.5">
      {optionsOf(q).map((o, k) => {
        const text = <span className="min-w-0 flex-1" dangerouslySetInnerHTML={words(o, world)} />
        // not to be picked (answered, or only shown): quiet, never like a form to fill
        if (!fill || !onFill)
          return (
            <div
              key={k}
              aria-pressed={picked(k)}
              className="group flex min-h-11 w-full items-start gap-3 rounded-xl border border-zinc-200 px-3 py-2.5 text-[15px] leading-snug text-zinc-500 aria-pressed:border-zinc-400 aria-pressed:text-zinc-800 dark:border-zinc-800 dark:text-zinc-400 dark:aria-pressed:border-zinc-600 dark:aria-pressed:text-zinc-200"
            >
              <span className={`${box} border-zinc-300 group-aria-pressed:border-zinc-500 group-aria-pressed:bg-zinc-500 group-aria-pressed:text-white dark:border-zinc-700 dark:group-aria-pressed:border-zinc-500 dark:group-aria-pressed:bg-zinc-500 dark:group-aria-pressed:text-zinc-900`}>{check}</span>
              {text}
            </div>
          )
        const n = keyFrom == null ? null : keyFrom + k
        return (
          <button
            key={k}
            data-choice={n ?? k}
            onClick={() => onFill(q.id, tapped(fill, k))}
            aria-pressed={picked(k)}
            className="group flex min-h-11 w-full items-start gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-left text-[15px] leading-snug hover:border-zinc-300 hover:bg-zinc-50 aria-pressed:border-blue-500 aria-pressed:bg-blue-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-600 dark:hover:bg-zinc-800/70 dark:aria-pressed:border-blue-400 dark:aria-pressed:bg-blue-400/10"
          >
            <span className={`${box} border-zinc-300 group-aria-pressed:border-blue-600 group-aria-pressed:bg-blue-600 group-aria-pressed:text-white dark:border-zinc-600 dark:group-aria-pressed:border-blue-400 dark:group-aria-pressed:bg-blue-400 dark:group-aria-pressed:text-zinc-900`}>{check}</span>
            {text}
            {n != null && n < 9 ? <Kbd k={String(n + 1)} /> : null}
          </button>
        )
      })}
    </div>
  )
}
