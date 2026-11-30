// T749 (D132): an agent's questions in a row, one card where the last of them is. A question a page, 1 · 2 · 3 above
// it (a tick once answered, a tap goes back to it); answering a page's one-pick questions turns to the next question
// still to answer; Send sends what is answered so far as one reply, naming the asks it answers (T910: with their
// values), and the others keep waiting. All answered: the card greys, Edit answers again. Each ask's form is answered
// as anywhere else (env.form: kept over a reload); an ask with no form, by words written here.

import { useEffect, useState } from 'react'
import { lastAgentMessage } from '../../model/tasks'
import { answeredCount, valuesOf, type Fill } from '../../model/forms'
import { NEED_STATES, needOf } from '../../model/needStates'
import type { Answered, Task, Message } from '../../model/types'
import { Kbd } from '../../ui/bits'
import { Icon } from '../../ui/Icon'
import { DECIDED_ON, FIELD, MODIFY_LINK, NEED, PRIMARY_BASE, SECOND, chosenTone } from '../../ui/tones'
import { GoingActs, KeepBtn, msgName, type CardEvents } from './NeedsCard'
import { NeedFrame } from '../../ui/NeedFrame'
import { AskWords } from './AskWords'
import type { AnswerGoing, TalkEnv } from './talkEnv'

export function AskRowCard({ it, row, env, on, going = null }: {
  it: Task
  row: readonly Message[]
  env: TalkEnv
  on: CardEvents
  /** your answer to some of them on its way: what it answers, and where it is */
  going?: AnswerGoing | null
}) {
  const now = row.map((x) => env.form(x))
  const formed = (i: number) => !!row[i].form?.length
  const goes = (i: number) => !!going?.answers.some((a) => a.msg === row[i].id)
  // answered: Taska has it, or it is on its way
  const has = (i: number) => row[i].state === 'answered' || goes(i)
  // a page answered again (Edit): its form is a form again; an ask with words, its words a field again
  const [editing, setEditing] = useState(false)
  const [words, setWords] = useState<string[]>(() => row.map((x) => x.answer?.words ?? ''))
  const sent = (i: number) => has(i) && !(formed(i) ? now[i].filling : editing)
  const done = row.every((_, i) => sent(i))
  const filled = (i: number) => (formed(i) ? !!now[i].filling && answeredCount(now[i].qs, now[i].filling) > 0 : words[i].trim() !== '')
  const toSend = row.flatMap((_, i) => (!sent(i) && filled(i) ? [i] : []))
  const open = row.filter((_, i) => !sent(i)).length
  const [page, setPage] = useState(() => Math.max(0, row.findIndex((_, i) => !has(i))))
  const at = Math.min(page, row.length - 1)
  const x = row[at]
  const go = (to: number) => setPage(Math.max(0, Math.min(row.length - 1, to)))
  const send = () => {
    if (!toSend.length) return
    const answers: Answered[] = toSend.map((i) => {
      const f = now[i].filling
      return formed(i) && f ? { msg: row[i].id, values: valuesOf(now[i].qs, f) } : { msg: row[i].id, words: words[i].trim() }
    })
    on.sendRow(it.n, answers)
    setEditing(false)
    const left = row.findIndex((_, i) => !has(i) && !toSend.includes(i))
    if (left >= 0) setPage(left)
  }
  // a question of this page answered: only its own state changes; every one-pick question of the page answered, on
  // to the next question still to answer (D132)
  const fill = (q: Message, id: string, f: Fill) => {
    on.fill(q, id, f)
    const n = now[at]
    if (f.kind !== 'one' || f.pick == null || !n.filling) return
    const next = { ...n.filling, [id]: f }
    const allPicked = n.qs.every((y) => {
      const g = next[y.id]
      return g?.kind === 'one' && g.pick != null
    })
    if (allPicked) {
      const after = row.findIndex((_, i) => i > at && !sent(i) && !filled(i))
      if (after >= 0) setTimeout(() => setPage(after), 250)
    }
  }
  const pageOn = { ...on, fill }
  // the keys as on one question: ← → turn the page, ⌘↵ sends (a number picks, as on one question: app/actions)
  useEffect(() => {
    if (!env.desk || done) return
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable
      const mineBox = t.dataset.askRow === String(it.n)
      if (typing && !(mineBox && e.key === 'Enter' && e.metaKey)) return
      if (e.key === 'ArrowRight' && !e.metaKey && !e.altKey) go(at + 1)
      else if (e.key === 'ArrowLeft' && !e.metaKey && !e.altKey) go(at - 1)
      else if (e.key === 'Enter' && e.metaKey) send()
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  })
  const need = needOf(it)
  const keep = need.keep != null && (!done || (NEED_STATES[need.state].card === 'onQuestion' && lastAgentMessage(it)?.id === row.at(-1)?.id))
  const pages = (
    <div className="flex items-center gap-1" role="tablist" aria-label="Questions">
      {row.map((q, i) => (
        <button
          key={q.id}
          role="tab"
          aria-selected={i === at}
          aria-label={`Question ${i + 1}${has(i) ? ', answered' : ''}`}
          onClick={() => setPage(i)}
          className={`grid size-7 place-items-center rounded-full text-xs font-semibold ${
            i === at
              ? sent(i)
                ? 'bg-zinc-600 text-white dark:bg-zinc-300 dark:text-zinc-900'
                : 'bg-amber-500 text-amber-950 dark:bg-amber-400'
              : has(i) || filled(i)
                ? 'bg-white text-zinc-600 ring-1 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-700'
                : 'text-zinc-500 ring-1 ring-zinc-300 dark:text-zinc-400 dark:ring-zinc-700'
          }`}
        >
          {(has(i) || filled(i)) && i !== at ? <Icon n="check" c="size-3.5" sw="3" /> : i + 1}
        </button>
      ))}
    </div>
  )
  const here = sent(at)
  const body = (
    <>
      {pages}
      <AskWords x={x} env={env} on={pageOn} now={now[at]} cls={`[&>p]:text-[16px] [&>p]:font-medium ${here ? 'text-zinc-600 dark:text-zinc-300' : 'text-zinc-900 dark:text-zinc-100'}`} />
      {formed(at) ? null : here ? (
        <p className="rounded-xl border border-zinc-200 px-3 py-2.5 whitespace-pre-wrap text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">{x.answer?.words || going?.answers.find((a) => a.msg === x.id)?.words || '—'}</p>
      ) : (
        <textarea rows={3} data-ask-row={it.n} className={FIELD} placeholder="Your answer" value={words[at]} onChange={(e) => setWords((all) => all.map((w, k) => (k === at ? e.target.value : w)))} />
      )}
    </>
  )
  // beside Approve or Accept the phone has no room for ‹ ›: the pages above turn it (T749 QA)
  const turn = (to: number, icon: 'left' | 'right', label: string) => (
    <button onClick={() => go(to)} disabled={to < 0 || to >= row.length} aria-label={label} className={`${SECOND} w-11 px-0 disabled:opacity-40 ${keep ? 'max-lg:hidden' : ''}`}>
      <Icon n={icon} c="size-4.5" sw="2.25" />
    </button>
  )
  const n = toSend.length
  const reopen = () => {
    for (const q of row) if (q.form?.length) on.reask(it.n, q.id)
    setWords(row.map((q) => q.answer?.words ?? ''))
    setEditing(true)
  }
  const cancel = () => {
    for (const q of row) if (q.form?.length && now[row.indexOf(q)].filling && q.state === 'answered') on.cancelReask(q.id)
    setEditing(false)
  }
  const reopened = editing || row.some((q, i) => formed(i) && q.state === 'answered' && !!now[i].filling)
  return (
    <NeedFrame
      icon="ask"
      title={<>{msgName(row[row.length - 1])} asks you</>}
      t={row.at(-1)?.t}
      quiet
      done={done}
      going={going?.card ?? null}
      now={env.now}
      act={
        going ? (
          <GoingActs q={going.q} acts={going.card.acts} on={on} />
        ) : done ? (
          <button onClick={reopen} className={MODIFY_LINK}>
            Edit
          </button>
        ) : reopened ? (
          <button onClick={cancel} className={MODIFY_LINK.replace(/lg:opacity-0\S*|lg:group-hover\S*/g, '')}>
            Cancel
          </button>
        ) : null
      }
      body={body}
      foot={
        <>
          {turn(at - 1, 'left', 'Previous question')}
          {turn(at + 1, 'right', 'Next question')}
          {keep ? <KeepBtn it={it} need={need} on={on} /> : null}
          {here ? (
            <button disabled aria-pressed className={`${DECIDED_ON(chosenTone('answer'))} flex-1 lg:flex-none`}>
              <Icon n="check" c="size-4" sw="2.25" />
              Sent
            </button>
          ) : (
            <button disabled={!n} onClick={send} className={`${PRIMARY_BASE} ${NEED.answer.btn} flex-1 whitespace-nowrap lg:flex-none`}>
              {n && n < open ? `Send ${n} of ${open}` : 'Send answers'}
              {env.desk ? <Kbd k="⌘↵" /> : null}
            </button>
          )}
        </>
      }
    />
  )
}
