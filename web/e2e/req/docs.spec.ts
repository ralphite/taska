// Yadong's requirements on documents (D29, "Documents"; T475, D45): each check is named by the codes of his inputs, so
// a change that breaks one is stopped before it ships with his own words.
// guards: src/features/docs/ src/features/composer/ src/features/task/ src/app/docs/ src/model/docs.ts src/model/boxFoot.ts src/pages/DetailContainer.tsx src/pages/ProjectPageContainer.tsx src/ui/PaneFrame.tsx src/ui/PlaceVoice.tsx src/app/voice/docVoice.ts src/app/RecMeter.tsx
import { expect, test, type Page } from '@playwright/test'
import { LOOP, formOf, isDesk, open, project } from '../seed'
import { blockPick, blockSay, box, boxAux, boxLine, boxMain, choice, commentRail, docBlock, docBlocks, docCard, draftFiles, duo, form, partSay, placeRec, sayCancel, sayCheck, saySend, sendChoices, talk, threadCounts } from '../ui'

// a microphone that hears a tone, so a spoken comment records as it does for him (the phone's, T643)
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } })

/** How many answers wait (T910: a question each), where it is said: the box's line on the desktop, the document's own
 * line on the phone (no box over a document, T643), which has Send answers too. */
const waitSays = async (page: Page, words: string) =>
  isDesk(page) ? expect(boxLine(page)).toContainText(words) : expect(page.getByText(words, { exact: true }).filter({ visible: true }).first()).toBeVisible()

test('r447 r467: the text of a document stays where it is when a comment comes, the comment beside it', async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'on the phone a comment opens under its paragraph')
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan, long enough to fill a line of the page with words.

  Second part of the plan.
`,
  })
  await open(page, p, 'D1')
  const para = docBlock(page, 'First part')
  const before = await para.boundingBox()
  const key = await para.getAttribute('data-key')
  await p.op({ op: 'dc', d: 1, key, quote: '', text: 'Who signs it off?' })
  const count = para.locator(threadCounts(page))
  await expect(count).toBeVisible()
  const after = await para.boundingBox()
  expect(after?.x).toBe(before?.x)
  expect(after?.width).toBe(before?.width)
  // The thread count is beside the paragraph, without shifting or narrowing its text.
  const side = await count.boundingBox()
  const text = await para.locator('p, li').first().boundingBox()
  if (!side || !text) throw new Error('not drawn')
  expect(side.x).toBeGreaterThanOrEqual(text.x + text.width - 1)
})

test('r473 r500: each task of a list has its own two buttons, the voice one first, reached by moving the pointer across', async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'the phone picks a list task with a tap')
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Bakes
  - Apple pie
  - Banana bread
  - Cherry tart
`,
  })
  await open(page, p, 'D1')
  const li = docBlocks(page).locator('li').filter({ hasText: 'Banana bread' })
  await li.hover()
  const say = blockSay(page),
    pick = blockPick(page)
  await expect(say).toHaveCount(1) // only the task under the pointer
  await expect(pick).toHaveCount(1)
  const s = await say.boundingBox(),
    c = await pick.boundingBox(),
    t = await li.boundingBox()
  if (!s || !c || !t) throw new Error('not drawn')
  expect(s.x).toBeLessThan(c.x) // the voice one first
  expect(Math.abs(s.y - c.y)).toBeLessThan(2) // side by side
  // across from the task to the comment button: they stay, and it is this task that is picked
  await page.mouse.move(t.x + t.width - 4, s.y + s.height / 2)
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 12 })
  await pick.click()
  await expect(boxLine(page)).toContainText('Banana bread')
})

test("r524: a document's forms are answered on the page and wait; the box's line says how many, and its Send answers sends them together", async ({
  page,
  request,
}) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Pick the fruit
${formOf('fruit', 'Fruit?', ['Apples', 'Pears', 'Plums'], 'many')}`,
  })
  await open(page, p, 'D1')
  for (const f of ['Apples', 'Plums']) await choice(page, f).click()
  await waitSays(page, '1 answer not sent')
  expect(await p.read('D1')).toContain('answers to its forms: none yet') // waiting on the page, not sent one by one
  await sendChoices(page).click() // T524 (r736): the line's own button, not the box's
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Apples · Plums')
})

test('r420: a sent form is greyed and says Sent (R3-1 #3: one word for an answer), plainly showing what was picked; Edit makes it a form again', async ({
  page,
  request,
}) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Pick the fruit
${formOf('fruit', 'Fruit?', ['Apples', 'Pears'])}`,
  })
  await open(page, p, 'D1')
  await choice(page, 'Apples').click()
  await sendChoices(page).click()
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Apples')
  const sent = form(page, 'Pears')
  await expect(sent).toContainText('Sent')
  await expect(sent.getByRole('button', { name: /Apples|Pears/ })).toHaveCount(0) // not clickable: sent
  const row = (f: string) => sent.locator('[aria-pressed]').filter({ hasText: f })
  await expect(row('Apples')).toHaveAttribute('aria-pressed', 'true')
  await expect(row('Pears')).toHaveAttribute('aria-pressed', 'false')
  // the pick stands out from the rest, all of it quieter than a form waiting to be sent
  const fg = (f: string) => row(f).evaluate((el) => getComputedStyle(el).color)
  const dark = (c: string) => (c.match(/\d+/g) || []).slice(0, 3).reduce((a, x) => a + Number(x), 0)
  expect(dark(await fg('Apples'))).toBeLessThan(dark(await fg('Pears')))
  // Edit: a form again; another pick goes the same way
  await sent.hover()
  await sent.getByRole('button', { name: 'Edit' }).click()
  await choice(page, 'Pears').click()
  await sendChoices(page).click()
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Pears')
})

test("r736 r722: answers wait, the box's mic stays the mic; Send answers is in the line above the box, and the document's top and its card on the task say what is not sent", async ({
  page,
  request,
}) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Pick the fruit
${formOf('fruit', 'Fruit?', ['Apples', 'Pears'], 'many')}`,
  })
  await open(page, p, 'D1')
  if (isDesk(page)) {
    const main = boxMain(page),
      line = boxLine(page)
    const at = async () => (await main.isVisible()) && (await main.boundingBox())
    const before = await at()
    await choice(page, 'Apples').click()
    // the box's round button is still the mic, where it was (T524: reaching for it sent the choices)
    await expect(line).toContainText('1 answer not sent')
    await expect(main).toBeVisible()
    await expect(main).toHaveAccessibleName('Record a voice note')
    await expect(boxAux(page)).toBeHidden() // the mic did not move aside
    if (before) expect(await main.boundingBox()).toEqual(before)
  } else {
    // the phone: no box comes over the document (T643); its own line has Send answers
    await choice(page, 'Apples').click()
    await expect(page.locator('#composer')).toBeHidden()
  }
  // Send answers is a button of its own, in the line that says how many wait (the box's; the phone's document's)
  await expect(sendChoices(page)).toBeVisible()
  await expect(sendChoices(page)).toHaveText('Send answers')
  await expect(page.getByRole('button', { name: 'Send answers', exact: true }).filter({ visible: true })).toHaveCount(1) // one, never two
  // the document says it at its top, over its text
  const doc = docBlocks(page).locator('xpath=..')
  const top = doc.getByText('1 answer not sent', { exact: true })
  await expect(top).toBeVisible()
  const t = await top.boundingBox(),
    first = await docBlocks(page).locator('section[data-key]').first().boundingBox()
  expect(t && first && t.y < first.y).toBe(true)
  expect(await p.read('D1')).toContain('answers to its forms: none yet') // nothing sent yet
  // on the task, the document's card says it too, after a reload
  await open(page, p, 'T4')
  const card = docCard(page, 'Pick the fruit')
  await expect(card).toContainText('1 answer not sent')
  // open it from the card; the line's button sends the choices, and every notice goes
  await card.click()
  await expect(sendChoices(page)).toBeVisible()
  await sendChoices(page).click()
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Apples')
  expect(await p.read('D1')).not.toMatch(/Fruit\? → .*Pears/)
  await expect.poll(() => p.read('T4')).toContain('Answered in D1')
  await expect(sendChoices(page)).toHaveCount(0)
  await expect(page.getByText('1 answer not sent', { exact: true }).filter({ visible: true })).toHaveCount(0)
  await open(page, p, 'T4')
  await expect(docCard(page, 'Pick the fruit')).not.toContainText('not sent')
})

test('r736 #6754: what is written in the box goes with Send answers as their note, and the box is empty after (T524)', async ({
  page,
  request,
}) => {
  // the note is what the box holds; the phone has no box over a document (T643), its choices go without one (r524)
  test.skip(!isDesk(page), 'the phone has no box over a document to write a note in (T643)')
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Pick the fruit
${formOf('fruit', 'Fruit?', ['Apples', 'Pears'], 'many')}`,
  })
  await open(page, p, 'D1')
  await choice(page, 'Pears').click()
  await expect(boxLine(page)).toContainText('1 answer not sent')
  await box(page).fill('Ripe ones only, please')
  await sendChoices(page).click()
  // one reply on the task: the choices, then the note
  await expect.poll(() => p.read('T4')).toMatch(/Answered in D1:[\s\S]*Pears[\s\S]*Ripe ones only, please/)
  await expect(box(page)).toHaveValue('')
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Pears')
})

test('T643 T715 r1169: on the phone a document opens with no box, and nothing at its end to comment on the whole of it', async ({
  page,
  request,
}) => {
  test.skip(isDesk(page), "the desktop's bar has Comment for the whole document (r1095)")
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan.

  Second part of the plan.
`,
  })
  await open(page, p, 'D1')
  await expect(docBlock(page, 'Second part')).toBeVisible()
  // T643 (r955): no box over a document on the phone; T715 (r1169): no hint and no Comment on the whole document
  await expect(page.locator('#composer')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Comment on the whole document' })).toHaveCount(0)
  await expect(page.getByText('Tap, select or circle to comment')).toHaveCount(0)
})

test('T715 r1169: a block picked, its comment buttons float over the page: no words below it move, on the phone and the desktop', async ({
  page,
  request,
}) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan.

  Second part of the plan.

  Third part of the plan.
`,
  })
  await open(page, p, 'D1')
  const below = async () => Promise.all(['Second part', 'Third part'].map(async (w) => (await docBlock(page, w).boundingBox())?.y))
  await expect(docBlock(page, 'Third part')).toBeVisible()
  const before = await below()
  const first = docBlock(page, 'First part')
  // its own buttons (the desktop's bar has a Comment too)
  const pick = first.getByRole('button', { name: 'Comment', exact: true })
  const say = first.getByRole('button', { name: 'Voice comment', exact: true })
  if (isDesk(page)) {
    // pointed at, then its Comment pressed (picked)
    await first.locator('[data-block]').hover()
    await expect(pick).toBeVisible()
    expect(await below()).toEqual(before)
    await pick.click()
  } else await first.locator('[data-block]').click({ position: { x: 10, y: 5 } })
  await expect(say).toBeVisible()
  expect(await below()).toEqual(before)
  // speaking: the strip in their place, still over the page
  await say.click()
  await expect(placeRec(page)).toHaveCount(1)
  expect(await below()).toEqual(before)
  await sayCancel(page).click()
  await expect(placeRec(page)).toHaveCount(0)
  expect(await below()).toEqual(before)
})

test('T715 r1175 r1176: on the phone a task of a list picked, its buttons sit right at its edge and stay there: over time, after an update, while speaking', async ({
  page,
  request,
}) => {
  test.skip(isDesk(page), "the desktop's buttons go beside the task pointed at (BlockActs)")
  const long = 'A long task whose words wrap onto more lines of the phone, so its edge is not one line below its top. '.repeat(7).trim()
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan.

  - Apples
  - Pears
    - Green pears
    - Red pears
  - ${long}
  - Plums
  - Cherries

  Last part of the plan.
`,
  })
  await open(page, p, 'D1')
  const list = docBlock(page, 'Apples')
  await expect(list).toBeVisible()
  const words = async () => Promise.all(['First part', 'Apples', 'Last part'].map(async (w) => (await docBlock(page, w).boundingBox())?.y))
  // the buttons' edge against the edge of the task lit amber (under it, or over it when the screen has no room)
  const gap = () =>
    page.evaluate(() => {
      const row = document.querySelector('[data-place-row]')?.getBoundingClientRect()
      const lit = document.querySelector('[data-doc-blocks] li[data-q]')?.getBoundingClientRect()
      if (!row || !lit) return null
      return Math.round(document.querySelector('[data-place-row]')?.hasAttribute('data-over') ? lit.top - row.bottom : row.top - lit.bottom)
    })
  const from = async () => page.evaluate(() => Math.round((document.querySelector('[data-place-row]')?.getBoundingClientRect().top ?? 0) - (document.querySelector('[data-doc-blocks] li[data-q]')?.getBoundingClientRect().top ?? 0)))
  for (const task of ['Pears', 'Red pears', 'A long task', 'Cherries']) {
    const li = list.locator('li').filter({ hasText: task }).last()
    const before = await words()
    // at the right end of its first line: its own words, not a nested task's
    const b = await li.boundingBox()
    await page.touchscreen.tap(b!.x + b!.width - 8, b!.y + 8)
    // the task tapped is the one lit, its buttons at its edge at once, and the words did not move
    await expect(li).toHaveAttribute('data-q', '')
    expect(await gap(), task).toBe(6)
    const at = await from()
    expect(await words()).toEqual(before)
    // a while later and after an update arrives, still there (T715 r1176: "after a while they jump")
    await page.waitForTimeout(1500)
    await p.doAs('D1 reply ¶1 An agent note')
    await expect(threadCounts(page).first()).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await gap(), task).toBe(6)
    expect(await from(), task).toBe(at)
    await page.touchscreen.tap(b!.x + b!.width - 8, b!.y + 8)
    await expect(page.locator('[data-place-row]')).toHaveCount(0)
  }
  // speaking: the strip where the buttons were, by the same task
  const plums = list.locator('li').filter({ hasText: 'Plums' })
  const b = await plums.boundingBox()
  await page.touchscreen.tap(b!.x + b!.width - 8, b!.y + 8)
  await list.getByRole('button', { name: 'Voice comment', exact: true }).click()
  await expect(placeRec(page)).toHaveCount(1)
  expect(await gap()).toBe(6)
  await sayCancel(page).click()
})

test("r292 r298: any comment on a document can be deleted, yours and an agent's", async ({ page, request }) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan.

  Second part of the plan.
D1 reply ¶3 An agent note to delete
`,
  })
  await open(page, p, 'D1')
  const para = docBlock(page, 'First part')
  await p.op({ op: 'dc', d: 1, key: await para.getAttribute('data-key'), quote: '', text: 'My note in the wrong place' })
  await expect.poll(async () => p.read('D1')).toContain('My note in the wrong place')
  // Both paragraphs show their comment count after the page hears of the new comment.
  await expect
    .poll(async () => {
      const ns = await threadCounts(page).allInnerTexts()
      return ns.reduce((a, t) => a + (Number(t.match(/\d+/)?.[0]) || 0), 0)
    })
    .toBe(2)
  for (const [paragraph, words] of [
    ['First part', 'My note in the wrong place'],
    ['Second part', 'An agent note to delete'],
  ]) {
    const block = docBlock(page, paragraph)
    const card = block.locator('[data-dc]').filter({ hasText: words })
    if (!(await card.isVisible())) await block.locator(threadCounts(page)).click()
    await expect(card).toBeVisible()
    await card.scrollIntoViewIfNeeded()
    if (isDesk(page)) {
      await card.hover()
      await card.getByRole('button', { name: 'Delete', exact: true }).click()
    } else {
      // D115 #4: the phone's comment has one ⋯, its menu (the sheet over the document's) holds Delete
      await card.getByRole('button', { name: 'Comment actions', exact: true }).click()
      await page.locator('[role="dialog"]').filter({ visible: true }).last().getByRole('button', { name: 'Delete', exact: true }).click()
    }
    await expect.poll(async () => p.read('D1')).not.toContain(words)
  }
})

test("r691 #6505: a document open on the desktop is a column of its own beside its task's conversation, which holds its comments, once the pane is wide enough for two columns (T505, T557)", async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'the phone shows a document in a sheet')
  await page.setViewportSize({ width: 1920, height: 900 }) // r783: four columns only where a task would have them too
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan, long enough to fill a line of the page with words.

  Second part of the plan.
`,
  })
  await open(page, p, 'D1')
  const para = docBlock(page, 'First part')
  const key = await para.getAttribute('data-key')
  await p.op({ op: 'dc', d: 1, key, quote: '', text: 'Who signs it off?' })
  await expect(duo(page)).toHaveCount(1)
  const conversation = talk(page)
  await expect(conversation).toContainText('Who signs it off?') // the comment is in the conversation
  const t = await para.boundingBox(),
    c = await conversation.boundingBox(),
    composer = await page.locator('#composer').boundingBox()
  if (!t || !c || !composer) throw new Error('not drawn')
  expect(c.x).toBeGreaterThanOrEqual(t.x + t.width) // the conversation on the right of the text, never over it
  expect(composer.x).toBeGreaterThanOrEqual(c.x - 1) // the box under the conversation
  await expect(commentRail(page)).toHaveCount(0) // no fifth column of comments
})

test('r783: at 1440 wide a document on the desktop is one column, the document alone: the four columns come only where a task would have two in its pane too (T557)', async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'the phone shows a document in a sheet')
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan, long enough to fill a line of the page with words.

  Second part of the plan.
`,
  })
  await open(page, p, 'D1')
  await expect(docBlocks(page)).toContainText('First part')
  await expect(duo(page)).toHaveCount(0)
  await expect(talk(page)).toHaveCount(0)
  // wide enough, it is beside its conversation; narrow again, alone again
  await page.setViewportSize({ width: 1920, height: 900 })
  await expect(duo(page)).toHaveCount(1)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(duo(page)).toHaveCount(0)
})

test('r824 r837 r849 (T584): selecting words in a document changes nothing in the box; only its Comment makes them what the box comments on', async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'the desktop selects words with the pointer')
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  First part of the plan, long enough to fill a line of the page with words.
`,
  })
  await open(page, p, 'D1')
  const para = docBlock(page, 'First part')
  await expect(para).toBeVisible()
  const before = (await boxLine(page).count()) ? await boxLine(page).innerText() : ''
  // select a few words with the pointer, as a person does
  const r = await para.boundingBox()
  if (!r) throw new Error('not drawn')
  await page.mouse.move(r.x + 2, r.y + 12)
  await page.mouse.down()
  await page.mouse.move(r.x + 120, r.y + 12, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => String(getSelection()).trim().length)).toBeGreaterThan(2)
  const after = (await boxLine(page).count()) ? await boxLine(page).innerText() : ''
  expect(after, 'selecting words leaves the box as it was').toBe(before)
  expect(after).not.toContain('Comment on D1')
  // Comment on the bar over the words: now the box comments on them
  await page.getByLabel('On the selected text').getByRole('button', { name: 'Comment', exact: true }).click()
  await expect(boxLine(page)).toContainText('Comment on D1')
  await expect(boxLine(page)).toContainText('First part')
})

test('D83 #4 (r767 r774): a form answered and then a paragraph picked: the box says both, and Send answers still sends the answers', async ({
  page,
  request,
}) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc Pick the fruit
  Which fruit for the pie?

${formOf('fruit', 'Fruit?', ['Apples', 'Pears'], 'many')}`,
  })
  await open(page, p, 'D1')
  await choice(page, 'Apples').click()
  // a paragraph picked to comment on: on the desktop its Comment, on the phone a tap
  const para = docBlock(page, 'Which fruit')
  if (isDesk(page)) {
    await para.hover()
    await blockPick(page).click()
  } else await para.click()
  if (isDesk(page)) {
    const composer = page.locator('#composer')
    await expect(composer).toContainText('Comment on D1')
    await expect(composer).toContainText('1 answer not sent')
    await composer.getByRole('button', { name: 'Send answers' }).click()
    await expect.poll(() => p.read('D1')).toContain('Fruit? → Apples')
    await expect(composer).toContainText('Comment on D1') // the paragraph is still what a comment goes to
    return
  }
  // the phone (no box, T643): the paragraph's voice button floats, the document's line has Send answers
  await expect(partSay(page)).toHaveCount(1)
  await waitSays(page, '1 answer not sent')
  await sendChoices(page).click()
  await expect.poll(() => p.read('D1')).toContain('Fruit? → Apples')
  await expect(partSay(page)).toHaveCount(1) // the paragraph is still what a comment goes to
})

// ---------------------------------------------------------------- T498: Voice on a place, its recording strip

const TWO = `${LOOP.then}T4 doc The plan
  First part of the plan.

  Second part of the plan.
`

test('T498 r1047: on the desktop Voice beside a paragraph becomes its recording strip: ✕ cancels, ✓ puts the words in the box at this place, ↑ sends at once', async ({
  page,
  request,
}) => {
  test.skip(!isDesk(page), 'the phone sends with ✓ (below)')
  const p = await project(request, { ...LOOP, then: TWO })
  await page.context().grantPermissions(['microphone'])
  await open(page, p, 'D1')
  const first = docBlock(page, 'First part'),
    second = docBlock(page, 'Second part')
  const speak = async (para: typeof first) => {
    await para.hover()
    await para.locator(blockSay(page)).click()
    await expect(placeRec(page)).toHaveCount(1)
    // the box below stays as it was: the strip is at the place
    await expect(page.locator('#composer [role="status"]').filter({ visible: true })).toHaveCount(0)
    await expect(placeRec(page)).toContainText(/0:0[1-9]/, { timeout: 15000 })
  }
  // ✕: nothing sent, the buttons are back
  await speak(first)
  await sayCancel(page).click()
  await expect(placeRec(page)).toHaveCount(0)
  await expect(page.getByText('Recording discarded')).toBeVisible()
  await expect(threadCounts(page)).toHaveCount(0)
  // ↑: sent at once, its count on the paragraph, the box empty
  await speak(first)
  await saySend(page).click()
  await expect(placeRec(page)).toHaveCount(0)
  await expect(first.locator('[data-thread-count]')).toHaveCount(1, { timeout: 2500 })
  await expect(box(page)).toHaveValue('')
  // ✓: the voice note goes into the box below, which comments on this paragraph; it waits beside it, not sent
  await speak(second)
  await sayCheck(page).click()
  await expect(placeRec(page)).toHaveCount(0)
  // the box holds its quote line and the voice note, and says a comment on D1 waits there
  await expect(box(page)).toHaveValue(/Second part/)
  await expect(boxLine(page)).toContainText('1 comment on D1 not sent')
  await expect(draftFiles(page)).toHaveCount(1)
  await expect(second.locator('[data-thread-count]')).toHaveCount(1)
})

test('T498 r1047 r1062: on the phone the row under a paragraph picked speaks (✕ and ✓, which sends: no box over a document) or opens the box to write', async ({
  page,
  request,
}) => {
  test.skip(isDesk(page), 'the desktop puts the words in the box with ✓ (above)')
  const p = await project(request, { ...LOOP, then: TWO })
  await page.context().grantPermissions(['microphone'])
  await open(page, p, 'D1')
  await docBlock(page, 'First part').click()
  await partSay(page).click()
  await expect(placeRec(page)).toContainText(/0:0[1-9]/, { timeout: 15000 })
  await expect(page.locator('#composer')).toBeHidden()
  // r1062: only ✕ and ✓; ✓ sends it
  await expect(saySend(page)).toHaveCount(0)
  await sayCheck(page).click()
  await expect(placeRec(page)).toHaveCount(0)
  await expect(threadCounts(page)).toHaveCount(1, { timeout: 2500 })
  await expect(page.locator('#composer')).toBeHidden()
  // Comment under the place picked: the box comes to write about it, and goes once it is sent
  await docBlock(page, 'Second part').click()
  await docBlocks(page).getByRole('button', { name: 'Comment', exact: true }).filter({ visible: true }).click()
  await expect(box(page)).toBeVisible()
  await expect(boxLine(page)).toContainText('Comment on D1')
  await box(page).fill('Which part comes first?')
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('#composer')).toBeHidden()
  await expect.poll(() => p.read('D1')).toContain('Which part comes first?')
})

test("D115 #41: on the phone a document's Copy, Move, Mark an area, Edit and Delete are in the ⋯ by its close button, not over its words", async ({
  page,
  request,
}) => {
  test.skip(isDesk(page), "the phone's document sheet")
  const p = await project(request, { ...LOOP, then: `${LOOP.then}T4 doc The plan\n  First part of the plan.\n` })
  await open(page, p, 'D1')
  const sheet = page.locator('[role="dialog"]').filter({ visible: true })
  await expect(sheet.first()).toContainText('First part of the plan.')
  await expect(sheet.first().getByRole('button', { name: 'Copy', exact: true })).toHaveCount(0)
  await sheet.first().getByRole('button', { name: 'More for D1', exact: true }).click()
  const menu = sheet.last()
  await expect(menu.getByRole('button', { name: 'Mark an area', exact: true })).toBeVisible()
  expect(await menu.getByRole('button').allInnerTexts()).toEqual(expect.arrayContaining(['Copy', 'Move', 'Mark an area', 'Edit', 'Delete']))
  await menu.getByRole('button', { name: 'Delete', exact: true }).click()
  await menu.getByRole('button', { name: 'Delete?', exact: true }).click()
  await expect(page.getByText('Deleted D1').first()).toBeVisible()
  await expect(page.getByText('First part of the plan.')).toHaveCount(0)
})

// T839 (r1441 r1443): a document's diagram or table is seen on the whole window from its button (on the phone always
// shown, on the desktop when pointed at); a table reads as a table there, on the phone too; Esc closes it and leaves
// the document as it was.
test('T839: a table opens on the whole window and Esc closes it, the document still open', async ({ page, request }) => {
  const p = await project(request, {
    ...LOOP,
    then: `${LOOP.then}T4 doc The plan
  Who does what:

  | Step | Who | Where | When |
  |---|---|---|---|
  | Say it | You | Input box | Any time |
`,
  })
  await open(page, p, 'D1')
  const button = page.getByRole('button', { name: 'Full screen: Table' }).filter({ visible: true }).first()
  if (isDesk(page)) await docBlock(page, 'Say it').hover()
  await button.click()
  const full = page.getByRole('dialog', { name: 'Table' })
  await expect(full.getByRole('columnheader', { name: 'When' })).toBeAttached()
  const rect = await full.boundingBox()
  expect(rect?.width).toBe(page.viewportSize()?.width)
  await page.keyboard.press('Escape')
  await expect(full).toHaveCount(0)
  await expect(docBlock(page, 'Say it')).toBeVisible()
})
