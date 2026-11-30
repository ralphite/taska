// Answering an agent's question by its choices: what is picked (here, or before a reload: kept by their words), and
// sending the answer, which goes out like anything you write (at once on the screen, kept and sent again until
// Taska has it). Answered again: the agent is told which answer this replaces.

import { answerText, formOf, toggled, type Form } from '../../model/askForm'
import { choiceLabels } from '../../model/markdown'
import { closesRow, codeOf, liveN, type ProjectModel } from '../../model/project'
import { answerOf, askRowOf } from '../../model/talk'
import type { Task } from '../../model/types'
import type { TaskViewStore } from '../../stores/taskView'
import type { OutboxStore } from '../../stores/outbox'
import type { InputSender } from '../inputs/inputSender'
import type { Box } from '../inputs/box'
import { replyDraft } from '../../model/draftTarget'

export class Answers {
  private readonly d: { inputs: InputSender; view: TaskViewStore; outbox: OutboxStore; box: Pick<Box, 'send'> }
  constructor(d: Answers['d']) {
    this.d = d
  }

  /** The question being answered on the task: its open question, or one answered being answered again. */
  question(it: Task) {
    const reask = this.d.view.getState().reask
    return reask != null ? it.thread.find((x) => x.id === reask) : it.wait?.kind === 'ask' ? it.wait : null
  }

  labels(it: Task): string[] {
    const q = this.question(it)
    return q ? choiceLabels(q.text) : []
  }

  /** The question as a form: its questions, each answered on its own (T910). */
  form(it: Task): Form {
    const q = this.question(it)
    return q ? formOf(q.text) : []
  }

  picked(it: Task): ReadonlySet<number> {
    const v = this.d.view.getState()
    if (v.choice?.n === it.n) return v.choice.picked
    const kept = v.kept
    const labels = this.labels(it)
    // kept before a reload: back only when the question still has the same choices
    if (kept?.n !== it.n || kept.labels.join('\n') !== labels.join('\n')) return new Set()
    return new Set(kept.picked.filter((i) => i < labels.length))
  }

  /** Choice `i` tapped: it changes only its own question's picks. */
  pick(it: Task, i: number): void {
    this.d.view.getState().pick(it.n, toggled(this.form(it), this.picked(it), i), this.labels(it))
  }

  /** An answer to the task's question still on its way: its words. */
  going(m: ProjectModel, slug: string, n: number) {
    return this.d.outbox.getState().list.filter((o) => o.slug === slug && o.scope === codeOf(m, n) && o.kind === 'answer').at(-1) ?? null
  }

  /** The choices picked on the task's question, as the answer says them, to go with what is in the box (T145);
   * null when none is picked (or its questions in a row answer on their card, T749). */
  picks(m: ProjectModel, slug: string, it: Task): { text: string; done(): void } | null {
    if (askRowOf(it.thread, it.wait?.id)) return null
    const picked = this.picked(it)
    if (!picked.size) return null
    const reask = this.d.view.getState().reask
    const x = reask != null ? it.thread.find((y) => y.id === reask) : undefined
    const was = x ? answerOf(it.thread, x, this.going(m, slug, it.n)?.text ?? null) || [] : []
    const text = answerText(this.form(it), picked) + (was.length ? `\n\nChanged my answer (it was: ${was.join(', ')})` : '')
    return { text, done: () => this.d.view.getState().endAnswer() }
  }

  /** The choices picked on the question of the task `code` (T12), as `picks` gives them; null for none. */
  picksOf(m: ProjectModel | null, slug: string, code: string | null): { text: string; done(): void } | null {
    const it = code && m ? m.byN.get(liveN(m, Number(code.slice(1)))) : undefined
    return it && m ? this.picks(m, slug, it) : null
  }

  /** Send the answer: the choices picked, and what is written in the task's box with them (T145). */
  send(m: ProjectModel, slug: string, it: Task): boolean {
    const answer = this.picks(m, slug, it)
    if (!answer) return false
    const code = codeOf(m, it.n)
    return this.d.box.send(slug, m, code, replyDraft(code), answer)
  }

  /** Your answers to some of the questions in a row (`of`), as one reply; the others keep waiting (T749). */
  sendRow(m: ProjectModel, slug: string, it: Task, of: number[], text: string): void {
    const scope = codeOf(m, it.n)
    const earlier = this.d.outbox.getState().list.filter((o) => o.slug === slug && o.scope === scope)
    // the last of them still open: the task is off your list at once, here and on Home (T914)
    const last = closesRow(it, of, earlier)
    this.d.inputs.push({ slug, text, files: [], scope, quiet: true, kind: 'answer', of, ...(last ? { last } : {}) })
  }
}
