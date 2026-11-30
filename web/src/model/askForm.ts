// T910 (r1528): an agent's question read as a form. Its choices come in groups, each group one question: what it asks
// (the words just before it), whether it takes one pick or any number, and its options. Picking, sending the answer,
// showing what was answered and bringing picks back after a reload all go through this one shape, so a pick in one
// question never changes another (two "( )" questions in one message each keep their own pick).
// A pick is the choice's number among all the choices of the text (as markdown's `base` counts them). Pure.

import { blocks, type MdBlock } from './markdown'

export interface FormQuestion {
  /** what it asks: the words just before its choices ('' when there are none) */
  prompt: string
  /** any number of picks ("- [ ]"); else one or none ("- ( )") */
  multi: boolean
  options: readonly string[]
  /** its first option's number among all the choices of the text */
  base: number
}

export type Form = readonly FormQuestion[]

const plain = (s: string) =>
  s
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The words a block ends with, as a question's prompt. */
function lastWords(b: MdBlock): string {
  if (b.kind === 'para' || b.kind === 'heading' || b.kind === 'quote') return plain(b.text.split('\n').filter((l) => l.trim()).at(-1) ?? '')
  if (b.kind === 'list') return plain(b.list.tasks.at(-1)?.text ?? '')
  return ''
}

/** A question's form: its choice groups in order. */
export function formOf(text: string): Form {
  const out: FormQuestion[] = []
  let before: MdBlock | null = null
  for (const b of blocks(text, true)) {
    if (b.kind === 'choices') out.push({ prompt: before ? lastWords(before) : '', multi: b.multi, options: b.labels.map((l) => l.trim()), base: b.base })
    before = b.kind === 'choices' ? null : b
  }
  return out
}

/** The question the pick number `i` belongs to (-1: none). */
export const questionOf = (form: Form, i: number) => form.findIndex((q) => i >= q.base && i < q.base + q.options.length)

/** The picks after option `i` is tapped: in a one-pick question it replaces that question's pick (tapped again, it is
 * unpicked, T835); in an any-pick question it is ticked or unticked. Other questions keep theirs. */
export function toggled(form: Form, picked: ReadonlySet<number>, i: number): Set<number> {
  const at = questionOf(form, i)
  const next = new Set(picked)
  if (at < 0) return next
  const q = form[at]
  const was = next.has(i)
  if (!q.multi) for (let k = q.base; k < q.base + q.options.length; k++) next.delete(k)
  if (was) next.delete(i)
  else next.add(i)
  return next
}

/** Each question's picked options, in order. */
export const picksBy = (form: Form, picked: ReadonlySet<number>): string[][] => form.map((q) => q.options.filter((_, k) => picked.has(q.base + k)))

/** The picked options' words, in order. */
export const pickedWords = (form: Form, picked: ReadonlySet<number>) => picksBy(form, picked).flat()

/** Whether every question has a pick. */
export const complete = (form: Form, picked: ReadonlySet<number>) => picksBy(form, picked).every((p) => p.length > 0)

/** The answer as it is sent: one question, a "✓ option" line each; several, a line each answered question,
 * "- <question> → ✓ option ✓ option" (a question without words is "Question 2"). */
export function answerText(form: Form, picked: ReadonlySet<number>): string {
  const by = picksBy(form, picked)
  if (form.length <= 1) return (by[0] ?? []).map((l) => '✓ ' + l).join('\n')
  return form.flatMap((q, k) => (by[k].length ? [`- ${q.prompt || `Question ${k + 1}`} → ${by[k].map((l) => '✓ ' + l).join(' ')}`] : [])).join('\n')
}

/** The picks an answer names, read back against the form: lines "- <question> → ✓ a ✓ b" by their question (its
 * words, else the line's turn), and plain "✓ option" lines each to the first question that has that option and room
 * for it. */
export function pickedOf(form: Form, answer: string): Set<number> {
  const out = new Set<number>()
  const put = (at: number, words: string) => {
    const q = form[at]
    const k = q?.options.indexOf(words.trim()) ?? -1
    if (q && k >= 0) for (const i of toggled(form, out, q.base + k)) out.add(i)
  }
  const lines = answer.split('\n')
  const named = lines.filter((l) => /^\s*- .* → ✓/.test(l))
  named.forEach((l, turn) => {
    const said = l.slice(l.lastIndexOf(' → ') + 3)
    const asked = plain(l.replace(/^\s*- /, '').slice(0, l.replace(/^\s*- /, '').lastIndexOf(' → ')))
    const byWords = form.findIndex((q, k) => (q.prompt || `Question ${k + 1}`) === asked)
    const at = byWords >= 0 ? byWords : turn
    for (const w of said.split('✓').map((x) => x.trim()).filter(Boolean)) put(at, w)
  })
  for (const l of lines) {
    const w = l.match(/^\s*✓\s*(.+)$/)?.[1]?.trim()
    if (!w) continue
    const at = form.findIndex((q) => {
      const k = q.options.indexOf(w)
      return k >= 0 && !out.has(q.base + k) && (q.multi || !q.options.some((_, j) => out.has(q.base + j)))
    })
    if (at >= 0) put(at, w)
  }
  return out
}
