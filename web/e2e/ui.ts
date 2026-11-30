// The parts of the page the checks look at, found by what you see where the page says it (roles, names, words).
import { expect, type Locator, type Page } from '@playwright/test'

const shown = (l: Locator) => l.filter({ visible: true })

/** The box you write in. */
export const box = (page: Page) => shown(page.getByRole('textbox', { name: 'Input', exact: true })).first()
/** The line over the box: what it writes to, and that line's own buttons. */
export const boxLine = (page: Page) => page.locator('#composer > div:first-child')
/** The box's round button on the right (Send, or the mic while there is nothing to send). */
export const boxMain = (page: Page) => page.locator('#composer [data-box="main"]').first()
/** The small mic beside your words. */
export const boxAux = (page: Page) => page.locator('#composer [data-box="aux"]').first()

/** A document's text, block by block. */
export const docBlocks = (page: Page) => page.locator('[data-doc-blocks]').filter({ visible: true }).first()
export const docBlock = (page: Page, words: string) => docBlocks(page).locator('section[data-key]').filter({ hasText: words })
/** A block's comment counts: thread chips on the desktop, the block's total on the phone. */
export const THREAD_COUNTS = 'button[data-thread-count], button[aria-label$=" comment"]:not([aria-label="Voice comment"]), button[aria-label$=" comments"]'
export const threadCounts = (page: Page) => shown(page.locator(THREAD_COUNTS))
/** The comments' own column beside a document. */
export const commentRail = (page: Page) => page.locator('aside[aria-label="Comments"]')
/** The buttons by the block under the pointer: speak a comment, and comment. */
export const blockSay = (page: Page) => shown(page.getByRole('button', { name: 'Voice comment', exact: true }))
// a paragraph's own Comment button, not the top bar's Comment toggle (r1095), which carries aria-pressed
export const blockPick = (page: Page) => shown(page.locator('button[aria-label="Comment"]:not([aria-pressed])'))
/** A choice in a document's form, to tick. */
export const choice = (page: Page, words: string) => shown(docBlocks(page).locator('[role="group"] button[aria-pressed]').filter({ hasText: words })).first()
/** A document's form (T910), by words in it: its questions, and its Sent and Edit under the last of them. */
export const form = (page: Page, words: string) => shown(docBlocks(page).locator('[data-doc-form]').filter({ hasText: words })).first()
/** Send answers (a document's forms, T910): the box line's on the desktop, the document's own line on the phone (no box
 * over it, T643). */
export const sendChoices = (page: Page) => shown(page.getByRole('button', { name: 'Send answers', exact: true })).first()
/** A document's card on its task's page. */
export const docCard = (page: Page, title: string) =>
  shown(page.getByRole('button', { name: new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+D\\d+\\s+·') }))
/** The page shows a task and its document in two columns of their own. */
export const duo = (page: Page) => page.locator('[data-duo]')
/** A task's conversation. */
export const talk = (page: Page) => page.locator('[data-task-talk]')

/** The list's rows (each task's row), shown. */
export const rows = (page: Page) => shown(page.locator('#list article[data-n]'))
export const row = (page: Page, words: string) => rows(page).filter({ hasText: words })
/** One of the views over the list (Active, Needs you, Done...), by its name. */
export const view = (page: Page, name: string) => page.locator('#list').getByRole('button', { name: new RegExp('^' + name) }).first()
/** The task (or document) open in its pane: its body, and the words of the line above it. */
export const pane = (page: Page) => shown(page.locator('section > header ~ [data-vc-area]')).last()
export const paneHead = (page: Page) => shown(page.locator('[data-pane-head]')).last()
/** The task's status, the chip on its page that opens the status menu. */
// the page's tooltip moves a title into data-tip the first time the pointer is over it: either names the button
export const statusChip = (page: Page) => shown(pane(page).locator('button:is([title="Status · S"], [data-tip="Status · S"])')).first()
/** The card shown under the pointer. */
export const tip = (page: Page) => page.locator('#tip')
/** The buttons a row shows under the pointer (the desktop), by the row's number. */
export const rowActs = (page: Page, n: string | null) =>
  shown(page.locator(`#list article[data-n="${n}"] [data-row-acts] button`))
/** The views over the list, as their buttons. */
export const views = (page: Page) =>
  page.locator('#list [data-views] button[aria-pressed]')
/** The box's mic (the first one shown, where the box has two). */
export const mic = (page: Page) => shown(page.getByRole('button', { name: 'Record a voice note', exact: true })).first()
/** The recording, while the box records. */
export const recording = (page: Page) => page.getByRole('status', { name: 'Recording', exact: true }).first()
/** One of the project's tabs (Tasks, Inputs, Archive, Rules), by its name. */
export const tab = (page: Page, name: string) =>
  shown(page.getByRole('tab', { name: new RegExp('^' + name) })).first()
/** A voice note's play button: its length is its words. */
export const voiceChip = (page: Page) => shown(page.getByRole('button', { name: /^Play the voice note/ })).first()
/** The files waiting in the box's draft (to look at, or to remove). */
export const draftFiles = (page: Page) =>
  page.locator('#composer').locator('button[aria-label^="Remove "], button[aria-label^="Look at "]')
/** The words of what is at a point of the screen, as its button says them (its name). */
export const buttonAt = (page: Page, at: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'), at)
/** A row's fold arrow (its subtasks shown or hidden), by the row's number. */
export const fold = (page: Page, n: number) => page.locator(`#list article[data-n="${n}"] button[aria-label$=" subtasks"]`)
/** The line under a parent for its subtasks the view hides ("1 more in Later"), by the parent's number. */
export const kidsLine = (page: Page, n: number) => page.locator(`#list [data-kids-of="${n}"]`)
/** A subtask as its parent's page lists it, by its number and title. */
export const subRow = (page: Page, title: string) => pane(page).getByRole('button').filter({ hasText: title })
/** A section's head on the task page (Subtasks, Documents...), by its name. */
export const section = (page: Page, name: string) => pane(page).locator('h2').filter({ hasText: name })
/** The sidebar's links for making Taska, and its foot (Documents, Settings...). */
export const devLinks = (page: Page) => page.locator('[data-dev-links]')
export const sideFoot = (page: Page) => page.locator('[data-side-foot]')
/** The strip at the foot of the page that holds the box. */
export const FOOT = 'footer:has(#composer)'
export const foot = (page: Page) => page.locator(FOOT).first()
/** A task's conversation, as a CSS selector (for code run in the page). */
export const TALK = '[data-task-talk]'

// ---------------------------------------------------------------- a web page document's parts
/** The buttons by the part of a web page under the pointer (or picked): speak a comment, and comment. */
export const partSay = (page: Page) => shown(page.locator('[data-part-say]'))
export const partPick = (page: Page) => shown(page.locator('[data-part-pick]'))
/** The speak button of the part that quotes these words. */
export const partSayFor = (page: Page, quote: string) =>
  shown(page.locator(`[data-part-say][data-quote="${quote}"]`))
/** A part's speak button while it records: ✓ on its recording strip (it stops it: the desktop's words into the box,
 * the phone's posted; T498). */
export const partStop = (page: Page) => shown(page.locator('[data-place-rec] [data-part-say]'))
/** The outline round a part (its comments under the pointer or open, or it picked), by the part's key. */
export const partRing = (page: Page, key?: string) => page.locator(key == null ? '[data-ring]' : `[data-ring="${key}"]`)
/** The comments of a part, open under it. */
export const threadPop = (page: Page) => page.locator('[data-thread-pop]')
/** The counts of comments on a web page's parts, and those on the parts whose key starts so. */
export const PAGE_COUNTS = 'button[data-count]'
export const pageCount = (page: Page, key: string) =>
  shown(page.locator(`button[data-count^="${key}"]`))
/** Comment mode (the desktop): a click on the page picks a part instead of working it. */
export const commentMode = (page: Page) =>
  page.locator('[data-part="pane"] > header').getByRole('button', { name: /^Comment/ })
/** A place's recording strip (T498): ✕ cancels, ✓ stops (the desktop's words into the box, the phone's posted), the
 * desktop's ↑ sends at once (the phone has none, r1062). */
export const placeRec = (page: Page) => shown(page.locator('[data-place-rec]'))
export const sayCancel = (page: Page) => placeRec(page).getByRole('button', { name: 'Cancel', exact: true })
export const sayCheck = (page: Page) => placeRec(page).getByRole('button', { name: /^Stop(:| and post)/ })
export const saySend = (page: Page) => placeRec(page).getByRole('button', { name: 'Stop and send', exact: true })
/** Taska answering a comment slowly: what the page sends with one waits this long first. */
export const slowComments = (page: Page, ms: number) =>
  page.route(/\/api\/commands\b/, async (route) => {
    const o = route.request().postDataJSON() as { commands: { op: string }[] }
    if (o.commands.some((x) => x.op === 'dc')) await new Promise((r) => setTimeout(r, ms))
    await route.continue()
  })

// ---------------------------------------------------------------- documents: comments and the editor
/** A comment on a document, as its card. */
export const commentCard = (page: Page, words: string) => shown(page.locator('[data-dc]').filter({ hasText: words })).first()
/** A finger on a row of the phone (D115 #42): held still for its menu (`dx` 0), or swiped sideways by `dx` px. */
export async function touchRow(page: Page, row: Locator, dx = 0) {
  const box = await row.boundingBox()
  if (!box) throw new Error('the row is not drawn')
  const at = { x: box.x + box.width / 2, y: box.y + Math.min(30, box.height / 2) }
  await row.evaluate(
    async (el, { at, dx }) => {
      const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: at.y })
      const fire = (type: string, x: number, ended = false) =>
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: ended ? [] : [touch(x)], changedTouches: [touch(x)] }))
      fire('touchstart', at.x)
      if (!dx) await new Promise((ok) => setTimeout(ok, 650))
      else for (let i = 1; i <= 6; i++) fire('touchmove', at.x + (dx * i) / 6)
      fire('touchend', at.x + dx, true)
    },
    { at, dx },
  )
}

/** A document's Edit pressed (its editor opens): in the pane's bar on the desktop, in the ⋯ by its sheet's close
 * button on the phone (D115 #41; not a card's Edit). */
export async function docEdit(page: Page) {
  const edit = shown(page.locator('header:has([data-pane-head])').getByRole('button', { name: 'Edit', exact: true })).first()
  const more = shown(page.locator('[role="dialog"]').getByRole('button', { name: /^More for D\d+$/ })).first()
  await expect(edit.or(more).first()).toBeVisible()
  if (await edit.isVisible()) return edit.click()
  await more.click()
  await shown(page.locator('[role="dialog"]').getByRole('button', { name: 'Edit', exact: true })).last().click()
}
/** The editor's mic, and the line that says what it does. */
export const docMic = (page: Page) => page.getByRole('button', { name: /^(Speak|Stop \d)/ }).first()
export const docHint = (page: Page) => page.getByText(/^Listening/).first()

// ---------------------------------------------------------------- what waits on you
/** The one action on a row that waits on you (answer, approve, accept), and which it is. */
export const needActs = (page: Page) => page.locator('#list [data-need]')
export const needAct = (page: Page, v: string) => page.locator(`#list [data-need="${v}"]`)
export const needKind = (l: Locator) => l.evaluateAll((els) => els.map((e) => e.getAttribute('data-need')))
/** The sheet over the page, for menus and dialogs. */
export const sheetBody = (page: Page) => page.locator('[role="dialog"]').filter({ visible: true }).first()
/** A task's priority, the chip on its page that opens its short list. */
export const priChip = (page: Page) => shown(pane(page).locator('button:is([title="Priority · P"], [data-tip="Priority · P"])')).first()
/** Taska says it runs other code than this page, as after a deploy: its answers name a newer page. */
export const NEWS = /\/api\/(view|changes)\b/
export const newer = (json: Record<string, unknown>) => ({ ...json, server: { ...(json.server as object), page: 'index-newer.js' } })
/** The box's file picker. */
export const fileInput = (page: Page) => page.locator('#composer input[type="file"]').first()
/** Taska refusing a comment, as it refuses a change that cannot go in. */
export const refuseComments = (page: Page, why: string) =>
  page.route(/\/api\/commands\b/, async (route) => {
    const o = route.request().postDataJSON() as { commands: { op: string }[] }
    if (!o.commands.some((x) => x.op === 'dc')) return route.continue()
    return route.fulfill({ status: 400, json: { ok: false, results: [why] } })
  })
/** The desktop search's rows (T479): what it found, Recent, Actions. */
export const searchRows = (page: Page) => page.locator('[data-part="search"] button[aria-selected]')
/** A task's menu (the button that opens it), and one of its choices by its words. */
export const taskMenu = (page: Page) => shown(page.getByRole('button', { name: 'Task actions', exact: true })).first()
export const menuChoice = (page: Page, words: RegExp) => sheetBody(page).getByRole('button', { name: words })
/** The toast's Undo. */
export const undo = (page: Page) => shown(page.getByRole('button', { name: /^Undo/ })).first()

// ---------------------------------------------------------------- Safari's engine on the phone (T786)
/** The microphone in WebKit, which has no fake device as Chromium has (`--use-fake-device-for-media-stream`): a
 * steady tone, played into what the page records for as long as it records. Before the page opens. */
export const fakeMic = (page: Page) =>
  page.addInitScript(() => {
    if (!window.MediaDevices) return
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
      configurable: true,
      value: async () => {
        const ac = new AudioContext()
        await ac.resume().catch(() => {})
        const tone = ac.createOscillator()
        tone.frequency.value = 440
        const out = ac.createMediaStreamDestination()
        tone.connect(out)
        tone.start()
        for (const t of out.stream.getTracks()) {
          const stop = t.stop.bind(t)
          t.stop = () => {
            stop()
            void ac.close().catch(() => {})
          }
        }
        return out.stream
      },
    })
  })

/** A finger scrolling what is under (x, y) by `dy` px (less than 0: up, to read what came before). Chromium makes a
 * real touch scroll; WebKit cannot, so the finger's touches go to the page as a phone sends them while what scrolls
 * there moves under it, a step a frame. */
export async function fingerScroll(page: Page, dy: number, at = { x: 196, y: 300 }) {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.synthesizeScrollGesture', { ...at, yDistance: -dy, speed: 1500, gestureSourceType: 'touch' })
    await cdp.detach()
    return
  }
  await page.evaluate(
    async ({ dy, at }) => {
      const el = document.elementFromPoint(at.x, at.y)
      let sc = el instanceof HTMLElement ? el : null
      while (sc && !(/auto|scroll/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight)) sc = sc.parentElement
      if (!el || !sc) throw new Error('nothing scrolls there')
      const s = sc
      const fire = (type: string, y: number) => {
        const e = new Event(type, { bubbles: true, cancelable: true, composed: true })
        const t = { identifier: 1, target: el, clientX: at.x, clientY: y, pageX: at.x, pageY: y }
        const now = type === 'touchend' ? [] : [t]
        Object.defineProperties(e, { touches: { value: now }, targetTouches: { value: now }, changedTouches: { value: [t] } })
        el.dispatchEvent(e)
      }
      const frame = () => new Promise((ok) => requestAnimationFrame(ok))
      const steps = 12
      fire('touchstart', at.y)
      for (let i = 1; i <= steps; i++) {
        await frame()
        fire('touchmove', at.y - (dy * i) / steps) // the finger goes down to scroll up
        s.scrollTop += dy / steps
      }
      fire('touchend', at.y - dy)
    },
    { dy, at },
  )
}
