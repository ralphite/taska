// The page's copies of the server's rules agree with the server on its own cases (refactor 2): tools/rule_cases.py ran
// domain/rules.py and agent_text/work.py on fresh projects (model/ruleCases.gen.ts); the words come from
// domain/vocab.py (model/vocab.gen.ts).

import { describe, expect, it as test } from 'vitest'
import { closed, userWord } from './tasks'
import { queue } from './order'
import { needsYou } from './needStates'
import { NEEDS, QUEUE, USER_WORDS } from './ruleCases.gen'
import { CLOSED, STATUSES } from './vocab.gen'

describe("the server's rules, on the server's cases", () => {
  test('finished: done and won’t do (CLOSED)', () => {
    for (const s of STATUSES) expect(closed(s), s).toBe((CLOSED as readonly string[]).includes(s))
  })

  test('what needs you (needs_you): every status, asked or not, answered or not, archived or not, merged', () => {
    for (const it of NEEDS.tasks) expect(needsYou(it), `${it.n} ${it.title}`).toBe(NEEDS.needs[String(it.n)])
  })

  test("the user's own words (user_word): everyone's messages of every kind", () => {
    for (const c of USER_WORDS) expect(userWord(c), JSON.stringify(c)).toBe(c.user)
  })

  test('the order agents take the work (domain/order.py queue): in progress first, then the tree the list draws', () => {
    for (const c of QUEUE) expect(queue(c.tasks, c.tasks).map((it) => it.n)).toEqual(c.order)
  })

})
