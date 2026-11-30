// Forms in the stories as Taska gives them (T910): the ```form block in the words, with what Taska read of it beside
// them (made here together, so they always agree), and a form answered live as the page keeps it.

import { useState } from 'react'
import { askTarget, formNow, formSig, questionsOf, withFill, type Fill, type FormDraft, type FormNow } from '../model/forms'
import type { FormBlock, Message, Question, Values } from '../model/types'

const fenceCount = (text: string) => text.split('\n').filter((l) => /^\s*```/.test(l)).length / 2

/** Words with form blocks after them, each block a list of questions: the text an agent writes, and its forms. */
export function withForms(words: string, ...blocks: Question[][]): { text: string; form: FormBlock[] } {
  let text = words
  const form: FormBlock[] = []
  for (const questions of blocks) {
    const at = Math.floor(fenceCount(text))
    text += (text ? '\n\n' : '') + '```form\n' + JSON.stringify({ form: questions }) + '\n```'
    form.push({ at, questions })
  }
  return { text, form }
}

export const one = (id: string, ask: string, options: string[]): Question => ({ id, type: 'one', ask, options })
export const many = (id: string, ask: string, options: string[]): Question => ({ id, type: 'many', ask, options })
export const words = (id: string, ask: string): Question => ({ id, type: 'text', ask })

/** An ask's form as Taska has it (answered or not, nothing filled in here). */
export const formOfAsk = (x: Message): FormNow => formNow(questionsOf(x.form), x.answer, undefined, false, null)

/** Forms answered live, as the page keeps them: what is filled in, by what it answers; `start` filled in already;
 * `opened`: an answered ask opened to answer again. */
export function useLiveForms(start: Record<string, FormDraft> = {}, opened?: number, going: Record<string, Values> = {}) {
  const [drafts, setDrafts] = useState<Record<string, FormDraft>>(start)
  const [again, setAgain] = useState<ReadonlySet<string>>(new Set(opened != null ? [askTarget(opened)] : []))
  return {
    form: (x: Message): FormNow => formNow(questionsOf(x.form), x.answer, drafts[askTarget(x.id)], again.has(askTarget(x.id)), going[askTarget(x.id)] ?? null),
    fill: (x: Message, id: string, f: Fill) =>
      setDrafts((d) => {
        const qs = questionsOf(x.form)
        const now = formNow(qs, x.answer, d[askTarget(x.id)], again.has(askTarget(x.id)), null)
        return now.filling ? { ...d, [askTarget(x.id)]: { sig: formSig(qs), filling: withFill(now.filling, id, f) } } : d
      }),
    reask: (_n: number, id: number) => setAgain((a) => new Set([...a, askTarget(id)])),
    cancelReask: (id: number) => {
      setAgain((a) => new Set([...a].filter((t) => t !== askTarget(id))))
      setDrafts(({ [askTarget(id)]: _gone, ...d }) => d)
    },
  }
}
