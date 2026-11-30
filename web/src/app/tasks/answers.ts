// Answering forms (T910, D166): an agent's ask, its asks in a row, a document's forms. Each is answered by what it is
// ("m<id>", "d<n>"), a question at a time (model/forms), kept over a reload until it is sent; what is sent says, per
// ask or document, the values of the questions answered (with what the box holds, T145) and goes out like anything
// you write: at once on the screen, kept and sent again until Taska has it.

import { askTarget, docTarget, formNow, formSig, optionsOf, questionsOf, tapped, valuesOf, withFill, type Fill, type FormNow } from '../../model/forms'
import { codeOf, leavesOpen, liveN, type ProjectModel } from '../../model/project'
import { askRowOf } from '../../model/talk'
import type { AnswerRecord, Answered, Doc, Message, Question, Task, Values } from '../../model/types'
import { plural } from '../../model/words'
import { replyDraft, type DraftKey } from '../../model/draftTarget'
import type { FormFillStore } from '../../stores/formFill'
import type { OutboxStore } from '../../stores/outbox'
import type { DocViewStore } from '../../stores/docView'
import type { InputSender } from '../inputs/inputSender'
import type { Box } from '../inputs/box'
import type { Toasts } from '../page/toasts'

export interface AnswersDeps {
  inputs: InputSender
  forms: FormFillStore
  outbox: OutboxStore
  box: Pick<Box, 'send' | 'take'>
  docView: DocViewStore
  toasts: Toasts
  desk(): boolean
}

export class Answers {
  private readonly d: AnswersDeps
  constructor(d: AnswersDeps) {
    this.d = d
  }

  /** What is on its way to the project's asks and documents, the latest for each (by what it answers). */
  going(slug: string): ReadonlyMap<string, Values> {
    const out = new Map<string, Values>()
    for (const o of this.d.outbox.getState().list)
      if (o.slug === slug) for (const a of o.answers ?? []) out.set(a.msg != null ? askTarget(a.msg) : docTarget(a.d ?? 0), a.values ?? {})
    return out
  }

  /** A form as it shows now: being answered, or answered (model/forms formNow). */
  now(slug: string, target: string, qs: Question[], stored: AnswerRecord | undefined): FormNow {
    const f = this.d.forms.getState()
    return formNow(qs, stored, f.drafts[target], f.again.has(target), this.going(slug).get(target) ?? null)
  }

  askNow(slug: string, x: Message): FormNow {
    return this.now(slug, askTarget(x.id), questionsOf(x.form), x.answer)
  }

  docNow(slug: string, d: Doc): FormNow {
    return this.now(slug, docTarget(d.d), questionsOf(d.form), d.answer)
  }

  /** A question's state changed: only its own (its form's others stay as they were). */
  fill(now: FormNow, target: string, id: string, f: Fill): void {
    if (!now.filling) return
    this.d.forms.getState().set(target, { sig: formSig(now.qs), filling: withFill(now.filling, id, f) })
  }

  /** Edit on an answered form: a form to fill again; Cancel: as it was. */
  edit(target: string): void {
    this.d.forms.getState().reopen(target)
  }

  cancel(target: string): void {
    this.d.forms.getState().clear(target)
  }

  /** The ask answered on the task's own card: one opened again, else its open question (not one of a row, T749). */
  question(it: Task): Message | null {
    const again = this.d.forms.getState().again
    const x = it.thread.find((m) => m.kind === 'ask' && again.has(askTarget(m.id)))
    if (x) return x
    return it.wait && !askRowOf(it.thread, it.wait.id) ? (it.thread.find((m) => m.id === it.wait?.id) ?? null) : null
  }

  /** The number keys (1-9): the option with that number among the question's options, in order. */
  pickNumber(slug: string, it: Task, i: number): boolean {
    const x = this.question(it)
    const now = x ? this.askNow(slug, x) : null
    if (!x || !now?.filling) return false
    let k = i
    for (const q of now.qs) {
      const n = optionsOf(q).length
      if (k < n) {
        this.fill(now, askTarget(x.id), q.id, tapped(now.filling[q.id], k))
        return true
      }
      k -= n
    }
    return false
  }

  /** Whether answers to these asks of the task leave one of its asks open, with what is on its way to it (T914). */
  private leaves(slug: string, scope: string, it: Task, answers: readonly Answered[]): boolean {
    return leavesOpen(it, answers, this.d.outbox.getState().list.filter((o) => o.slug === slug && o.scope === scope))
  }

  /** What is answered on the task's question, to go with what is in the box (T145); null when nothing is. `partial`:
   * another of its asks still waits. */
  picks(m: ProjectModel, slug: string, it: Task): { answers: Answered[]; partial: boolean; done(): void } | null {
    const x = this.question(it)
    const now = x ? this.askNow(slug, x) : null
    if (!x || !now?.filling) return null
    const values = valuesOf(now.qs, now.filling)
    if (!Object.keys(values).length) return null
    const answers = [{ msg: x.id, values }]
    return { answers, partial: this.leaves(slug, codeOf(m, it.n), it, answers), done: () => this.d.forms.getState().clear(askTarget(x.id)) }
  }

  /** As `picks`, for the task `code` (T12). */
  picksOf(m: ProjectModel | null, slug: string, code: string | null): { answers: Answered[]; partial: boolean; done(): void } | null {
    const it = code && m ? m.byN.get(liveN(m, Number(code.slice(1)))) : undefined
    return it && m ? this.picks(m, slug, it) : null
  }

  /** Send the answer: what is answered on the task's question, and what is written in the task's box with it. */
  send(m: ProjectModel, slug: string, it: Task): boolean {
    const answer = this.picks(m, slug, it)
    if (!answer) return false
    const code = codeOf(m, it.n)
    return this.d.box.send(slug, m, code, replyDraft(code), answer)
  }

  /** Your answers to some of the asks in a row, as one reply; the others keep waiting (T749). */
  sendRow(m: ProjectModel, slug: string, it: Task, answers: Answered[]): void {
    if (!answers.length) return
    const scope = codeOf(m, it.n)
    const partial = this.leaves(slug, scope, it, answers)
    this.d.inputs.push({ slug, text: '', files: [], scope, quiet: true, kind: 'answer', answers, ...(partial ? { partial } : {}) })
    for (const a of answers) if (a.msg != null) this.d.forms.getState().clear(askTarget(a.msg))
  }

  /** "2 answers not sent" while a document's form is filled in and not sent, else ''. */
  docNotSent(slug: string, d: Doc): string {
    const now = this.docNow(slug, d)
    if (!now.filling || !this.d.forms.getState().drafts[docTarget(d.d)]) return ''
    const n = Object.keys(valuesOf(now.qs, now.filling)).length
    return n ? `${plural(n, 'answer')} not sent` : ''
  }

  /** A document's answers go to its task, with what the box holds (`key`: the draft the box writes now) as their note. */
  sendDoc(m: ProjectModel | null, slug: string, dn: number, key: DraftKey): void {
    const doc = m?.docs.find((x) => x.d === dn)
    if (!m || !doc) return
    const now = this.docNow(slug, doc)
    const values = now.filling ? valuesOf(now.qs, now.filling) : {}
    const n = liveN(m, doc.n)
    if (!Object.keys(values).length || !m.byN.has(n)) return
    const { text, files } = this.d.box.take(slug, key)
    this.d.inputs.push({ slug, text, scope: codeOf(m, n), files: files.map(({ key: fk, ...f }) => ({ ...f, key: fk })), kind: 'answer', answers: [{ d: dn, values }] })
    this.d.forms.getState().clear(docTarget(dn))
    if (!this.d.desk()) {
      this.d.toasts.show(`Answers sent to ${codeOf(m, n)}`)
      this.d.docView.getState().setTyping(false)
    }
  }

  /** A document's filled-in answers let go. */
  clearDoc(dn: number): void {
    this.d.forms.getState().clear(docTarget(dn))
  }
}
