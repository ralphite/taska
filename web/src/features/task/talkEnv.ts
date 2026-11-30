// What every part of a task's talk draws with, and what it can do: given by the task page's container.

import type { FileEvents, PlayState } from '../../ui/Files'
import type { InlineWorld } from '../../ui/markdown/inline'
import type { Fill, FormNow } from '../../model/forms'
import type { Message } from '../../model/types'

export interface TalkEnv {
  world: InlineWorld
  /** the time the talk's times are told against */
  now: number
  desk: boolean
  /** voice notes' words are tidied (their original words can be seen) */
  tidy: boolean
  play(src: string): PlayState
  url(fid: string): string
  /** the messages opened whole (Show all) */
  opened: ReadonlySet<number>
  /** the task's latest message from anyone but the organizer: shown whole */
  latest: number | null
  /** an ask's form as it shows now (T910): being answered, answered, or on its way */
  form(x: Message): FormNow
}

export interface TalkEvents extends FileEvents {
  ref(code: string): void
  picture(fid: string, all: string[]): void
  /** a long message opened or closed */
  more(id: number): void
  /** a question of an ask's form answered (only its own state changes) */
  fill(x: Message, id: string, f: Fill): void
}
