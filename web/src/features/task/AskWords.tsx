// An agent's ask as its card shows it (T910): its words, with each of its forms drawn in its place as you answer it,
// as you answered it, or as it went. Props only.

import { Form } from '../../ui/Form'
import { Rich } from '../../ui/Markdown'
import type { FormNow } from '../../model/forms'
import type { Message } from '../../model/types'
import type { TalkEnv, TalkEvents } from './talkEnv'

export function AskWords({ x, env, on, cls, now = env.form(x), keys = false }: {
  x: Message
  env: TalkEnv
  on: TalkEvents
  cls: string
  /** the form as it shows (env.form(x) unless the card holds its own) */
  now?: FormNow
  /** the desktop's number keys pick its options */
  keys?: boolean
}) {
  const forms = x.form?.length
    ? {
        blocks: x.form,
        draw: (b: (typeof x.form)[number], from: number) => (
          <Form questions={b.questions} filling={now.filling} done={now.done} world={env.world} onFill={now.filling ? (id, f) => on.fill(x, id, f) : undefined} keyFrom={keys && env.desk ? from : null} />
        ),
      }
    : null
  return <Rich text={x.text} world={env.world} cls={cls} forms={forms} onRef={on.ref} onPicture={on.picture} />
}
