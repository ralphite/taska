// T910 (Yadong r1528 r1535, D166): a form is what Taska read from an agent's ```form block when it was written
// (server/taska/domain/forms.py, the one reader of them); the page gets its questions and never reads forms from the
// words. While you fill one in, each question has its own state, of its own kind: a one question holds at most one
// pick by its shape, so a pick in one question can never change another. An answer is a value per question, as Taska
// keeps it, and said in words the way Taska says it (held to the server's own cases: formCases in ruleCases.gen.ts).
// Pure.

import type { AnswerValue, FormBlock, Question, Values } from './types'

/** One question being answered. */
export type Fill = { kind: 'one'; pick: number | null } | { kind: 'many'; picks: readonly number[] } | { kind: 'text'; words: string }

/** A form being answered: each question's state, by its id. */
export type Filling = Readonly<Record<string, Fill>>

/** Every question of a text's forms, in order. */
export const questionsOf = (form: readonly FormBlock[] | undefined): Question[] => (form ?? []).flatMap((b) => b.questions)

/** A question's options (a text question has none). */
export const optionsOf = (q: Question): readonly string[] => q.options ?? []

/** A question as answered with `v` (nothing yet: empty). */
export function fillOf(q: Question, v?: AnswerValue): Fill {
  if (q.type === 'one') return { kind: 'one', pick: typeof v === 'number' && v >= 0 && v < optionsOf(q).length ? v : null }
  if (q.type === 'many') return { kind: 'many', picks: Array.isArray(v) ? v.filter((k) => k >= 0 && k < optionsOf(q).length) : [] }
  return { kind: 'text', words: typeof v === 'string' ? v : '' }
}

/** The questions as answered with `values` (none: all empty). */
export const fillingOf = (qs: readonly Question[], values?: Values | null): Filling => Object.fromEntries(qs.map((q) => [q.id, fillOf(q, values?.[q.id])]))

/** A question's state after option `k` is tapped: a one question's pick is it (tapped again, none, T835); a many
 * question's picks gain or lose it. */
export function tapped(f: Fill, k: number): Fill {
  if (f.kind === 'one') return { kind: 'one', pick: f.pick === k ? null : k }
  if (f.kind === 'many') return { kind: 'many', picks: f.picks.includes(k) ? f.picks.filter((x) => x !== k) : [...f.picks, k].sort((a, b) => a - b) }
  return f
}

/** A filling with one question's state changed: the others stay as they were. */
export const withFill = (filling: Filling, id: string, f: Fill): Filling => ({ ...filling, [id]: f })

/** A question's state as the value Taska keeps; null while nothing is picked or written. */
export function valueOf(f: Fill | undefined): AnswerValue | null {
  if (!f) return null
  if (f.kind === 'one') return f.pick
  if (f.kind === 'many') return f.picks.length ? [...f.picks] : null
  return f.words.trim() ? f.words.trim() : null
}

/** The values of the questions answered so far, in their order. */
export function valuesOf(qs: readonly Question[], filling: Filling): Values {
  const out: Values = {}
  for (const q of qs) {
    const v = valueOf(filling[q.id])
    if (v != null) out[q.id] = v
  }
  return out
}

/** How many of the questions are answered. */
export const answeredCount = (qs: readonly Question[], filling: Filling) => Object.keys(valuesOf(qs, filling)).length

/** What a value says in words: the option, the options (" · " between), the words written. */
export function valueWords(q: Question, v: AnswerValue): string {
  if (q.type === 'one' && typeof v === 'number') return optionsOf(q)[v] ?? ''
  if (q.type === 'many' && Array.isArray(v)) return v.map((k) => optionsOf(q)[k] ?? '').join(' · ')
  return String(v)
}

/** An answer as people read it, a line each question answered: "<ask> → <what>" (domain/forms.py answer_lines). */
export const answerLines = (qs: readonly Question[], values: Values): string[] => qs.flatMap((q) => (q.id in values ? [`${q.ask} → ${valueWords(q, values[q.id])}`] : []))

/** The questions as they are, to tell whether something kept for them still fits them. */
export const formSig = (qs: readonly Question[]) => JSON.stringify(qs.map((q) => [q.id, q.type, q.options ?? []]))

/** Whether two fillings say the same. */
export const sameValues = (qs: readonly Question[], a: Filling, b: Filling) => JSON.stringify(valuesOf(qs, a)) === JSON.stringify(valuesOf(qs, b))

/** A form filled in and not sent: the questions it was filled for (`formSig`), and how. */
export interface FormDraft {
  sig: string
  filling: Filling
}

/** A form as it shows now: being answered (`filling`), or answered (`done`: Taska has it, or it is on its way). */
export interface FormNow {
  qs: Question[]
  filling: Filling | null
  done: Values | null
  going: boolean
}

/** What a form shows: an answer on its way; else the answer Taska has, unless opened to answer again; else what you
 * filled in and did not send (when it was for these questions), or what you answered before, or nothing. */
export function formNow(qs: Question[], stored: { values: Values } | undefined, draft: FormDraft | undefined, again: boolean, going: Values | null): FormNow {
  if (going) return { qs, filling: null, done: going, going: true }
  if (stored && !again) return { qs, filling: null, done: stored.values, going: false }
  const mine = draft && draft.sig === formSig(qs) ? draft.filling : null
  return { qs, filling: { ...fillingOf(qs, stored?.values), ...(mine ?? {}) }, done: null, going: false }
}

/** Answers on their way, by what they answer. */
export const goingOf = (answers: readonly { msg?: number; d?: number; values?: Values }[]): ReadonlyMap<string, Values> =>
  new Map(answers.map((a) => [a.msg != null ? askTarget(a.msg) : docTarget(a.d ?? 0), a.values ?? {}]))

/** What an ask and a document's forms are answered by, as a target: "m<id>", "d<n>". */
export const askTarget = (id: number) => `m${id}`
export const docTarget = (d: number) => `d${d}`
