// The README's intro videos and screenshots (r1317, r1318), made from the Demos on a static Storybook build: the real
// page in the Demos' frames, answered by their recordings (record them first: scripts/record-demo.mjs). Headless
// Chromium records each Demo played by its Play; ffmpeg (FFMPEG, default /opt/homebrew/bin/ffmpeg) puts the parts
// together with title and end cards and a caption over each Demo.
//
//   node scripts/record-intro.mjs <storybook-static-dir> [wide] [phone] [shots] [--work dir]
//
// wide:  docs/media/taska-intro.mp4 (1920x1080) and taska-intro.gif: each Demo's phone and desktop side by side
// phone: docs/media/taska-intro-phone.mp4 (1080x1920) and taska-intro-phone.gif: each Demo's phone frame alone
// shots: docs/screenshots/{list,review,question,desktop}{,-dark}.png from the Demo's page (Demo/Frames)
// With none of the three, all of them. --work keeps the recordings and stills in that folder (else a temporary one).

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT, WEB, browser, serveStorybook, storyUrl } from './demo-run.mjs'

const args = process.argv.slice(2)
const dir = args[0]
if (!dir) {
  console.log('usage: node scripts/record-intro.mjs <storybook-static-dir> [wide] [phone] [shots] [--work dir]')
  process.exit(2)
}
const parts = ['wide', 'phone', 'shots'].filter((p) => args.includes(p))
const doing = (p) => !parts.length || parts.includes(p)
const work = args.includes('--work') ? args[args.indexOf('--work') + 1] : mkdtempSync(join(tmpdir(), 'taska-intro-'))
mkdirSync(work, { recursive: true })
const MEDIA = join(ROOT, 'docs', 'media')
const SHOTS = join(ROOT, 'docs', 'screenshots')
const FF = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg'
const FPS = 30
const ICON = 'data:image/png;base64,' + readFileSync(join(WEB, 'public', 'icon-512.png')).toString('base64')
const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif"
const MONO = "'SF Mono', Menlo, Monaco, monospace"
const INSTALL = 'curl -fsSL https://github.com/ralphite/taska/releases/latest/download/install.sh | sh'
const AGENTS = 'ui-list-pane-top-bar-agent-pill-agents--manager-with-workers'

// the Demos in the order the videos tell them: name, story, caption (wide, phone), speed (wide, phone)
const DEMOS = [
  ['sayIt', 'demo-say-it-it-becomes-a-task--phone-and-desktop', 'Say it. Taska turns it into a task.', 'Say it.<br>Taska turns it into a task.', 1, 1.15],
  ['answer', 'demo-answer-an-agent-accept-its-work--phone-and-desktop', 'Only what needs you: answer or accept in one tap.', 'Only what needs you.<br>Answer or accept in one tap.', 1, 1.15],
  ['reply', 'demo-reply-to-an-agent--phone-and-desktop', 'Reply on the task. The agent answers there.', 'Reply on the task.<br>The agent answers there.', 1.25, 1.5],
  ['rules', 'demo-approve-a-change-to-the-rules--phone-and-desktop', 'Agents propose rule changes. You approve.', 'Agents propose rule changes.<br>You approve.', 1, 1.15],
  ['rows', 'demo-handle-rows-in-the-list--phone-and-desktop', 'Later, won’t do, done. Every quick action can be undone.', 'Later, won’t do, done.<br>Every action can be undone.', 1, 1.15],
]
const AGENTS_CAPTION = ['Every agent session, what it is on, and the way back to it.', 'Every agent session,<br>and the way back to it.']

const ff = (a) => execFileSync(FF, ['-v', 'error', '-y', ...a], { stdio: 'inherit' })
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))
const fades = (d, fade) => `fade=t=in:st=0:d=${fade}:color=white,fade=t=out:st=${(d - fade).toFixed(3)}:d=${fade}:color=white`
const page = (w, h, body) =>
  `<html><body style="margin:0;width:${w}px;height:${h}px;background:#fff;font-family:${FONT};color:#18181b;display:flex;align-items:center;justify-content:center;text-align:center">${body}</body></html>`

/** Plays one Demo with Play pressed in each of `layouts`, recording the window; -> the video and when what happened
 * (seconds from the start of the video). `arrange` changes the page before Play (the phone video's framing). */
async function play(b, sb, story, name, { width, height, layouts, arrange }) {
  const raw = join(work, `raw-${name}`)
  rmSync(raw, { recursive: true, force: true })
  const ctx = await b.newContext({ viewport: { width, height }, recordVideo: { dir: raw, size: { width, height } } })
  const p = await ctx.newPage()
  const t0 = Date.now()
  const at = () => (Date.now() - t0) / 1000
  p.on('pageerror', (e) => console.log(`  ${name}: page error: ${e.message}`))
  await p.goto(storyUrl(sb, story, '&globals=theme:light'))
  const shell = (l) => p.locator(`[data-tour][data-demo="${l}"]`)
  for (const l of layouts) await shell(l).getByRole('button', { name: 'Play' }).waitFor({ timeout: 30000 })
  await p.waitForTimeout(2500) // the pages settle
  if (arrange) await p.evaluate(arrange, { width, height })
  await p.addStyleTag({ content: '[data-tour] button { opacity: 0 !important; }' }) // the Demo's own Play, Start again, Next
  await p.waitForTimeout(800)
  const log = { play: at() }
  for (const l of layouts) await shell(l).getByRole('button', { name: 'Play' }).evaluate((e) => e.click())
  for (;;) {
    for (const l of layouts) if (!log[l] && (await shell(l).getAttribute('data-done'))) log[l] = at()
    if (layouts.every((l) => log[l])) break
    if (at() > 150) throw new Error(`${name}: not at its end after 150 s`)
    await p.waitForTimeout(100)
  }
  await p.waitForTimeout(2500)
  const video = p.video()
  await ctx.close()
  const file = join(work, `${name}.webm`)
  renameSync(await video.path(), file)
  rmSync(raw, { recursive: true, force: true })
  console.log(`${name}: played, ${JSON.stringify(log)}`)
  return { file, log }
}

/** The phone's frame alone, scaled so its screen fills the height under the caption (a transform: drawn sharp). */
function phoneOnly({ width: W, height: H }) {
  const TOP = 230
  const BOTTOM = 30
  const sh = document.querySelector('[data-tour][data-demo="phone"]')
  const desk = document.querySelector('[data-tour][data-demo="desk"]')
  if (desk) desk.style.display = 'none'
  const box = sh.querySelector('iframe').parentElement // the screen with its border
  const r = sh.getBoundingClientRect()
  const s0 = box.getBoundingClientRect()
  const scale = (H - TOP - BOTTOM) / s0.height
  Object.assign(sh.style, { width: r.width + 'px', position: 'fixed', left: '0px', top: '0px', transformOrigin: '0 0' })
  sh.style.transform = `translate(${(W - s0.width * scale) / 2 - (s0.left - r.left) * scale}px, ${TOP - (s0.top - r.top) * scale}px) scale(${scale})`
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'
  document.body.style.background = '#fff'
}

/** HTML drawn to a PNG of that size. */
async function still(b, html, w, h, out) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage()
  await p.setContent(html)
  const wide = await p.evaluate(() => Math.max(...[...document.querySelectorAll('div')].map((d) => d.scrollWidth)))
  if (wide > w - 40) console.log(`  ${out}: its words are too wide (${wide})`)
  await p.screenshot({ path: out })
  await p.context().close()
}

/** One segment of the video, joined in order at the end; -> its length. */
function concat(segments, out) {
  const list = join(work, `${out.split('/').pop()}.txt`)
  writeFileSync(list, segments.map((s) => `file '${s}'\n`).join(''))
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out])
}

/** A GIF of part of a segment: from..to seconds, at `speed`, `fps`, `width` wide. */
function gif(segment, out, { from, to, speed, fps, width }) {
  ff(['-i', segment, '-vf', `trim=start=${from}:end=${to},setpts=(PTS-STARTPTS)/${speed},fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, '-loop', '0', out])
}

const titleCard = (w, h, tall) =>
  tall
    ? page(w, h, `<div><img src="${ICON}" style="width:240px;height:240px;border-radius:54px"><div style="margin-top:44px;font-size:160px;font-weight:700;letter-spacing:-4px">Taska</div><div style="margin-top:36px;font-size:64px;font-weight:500;line-height:1.25;color:#3f3f46">One task list for you<br>and your coding agents.</div></div>`)
    : page(w, h, `<div><div style="display:flex;align-items:center;justify-content:center;gap:36px"><img src="${ICON}" style="width:150px;height:150px;border-radius:34px"><div style="font-size:150px;font-weight:700;letter-spacing:-4px">Taska</div></div><div style="margin-top:48px;font-size:58px;font-weight:500;color:#3f3f46">One task list for you and your coding agents.</div></div>`)
const endCard = (w, h, tall) =>
  tall
    ? page(w, h, `<div><img src="${ICON}" style="width:200px;height:200px;border-radius:46px"><div style="margin-top:36px;font-size:140px;font-weight:700;letter-spacing:-4px">Taska</div><div style="margin-top:32px;font-size:56px;font-weight:500;line-height:1.3;color:#3f3f46">Work with your agents<br>at the level of tasks,<br>not chat transcripts.</div><div style="margin:80px auto 0;width:900px;padding:32px 36px;box-sizing:border-box;border-radius:28px;background:#f4f4f5;font-family:${MONO};font-size:30px;line-height:1.5;text-align:left;word-break:break-all">${INSTALL}</div><div style="margin-top:56px;font-size:52px;color:#2563eb;font-weight:500">github.com/ralphite/taska</div></div>`)
    : page(w, h, `<div><div style="display:flex;align-items:center;justify-content:center;gap:30px"><img src="${ICON}" style="width:120px;height:120px;border-radius:28px"><div style="font-size:120px;font-weight:700;letter-spacing:-3px">Taska</div></div><div style="margin-top:40px;font-size:52px;font-weight:500;color:#3f3f46">Say what you want. Your agents do it. You decide.</div><div style="margin:64px auto 0;display:inline-block;padding:26px 40px;border-radius:20px;background:#f4f4f5;font-family:${MONO};font-size:27px">${INSTALL}</div><div style="margin-top:36px;font-size:40px;color:#2563eb;font-weight:500">github.com/ralphite/taska</div></div>`)
const band = (w, h, text, size) => page(w, h, `<div style="font-size:${size}px;font-weight:650;line-height:1.2;letter-spacing:-0.5px">${text}</div>`)

/** A card (w x h) shown for d seconds. */
const card = (png, d, out, fade) => ff(['-loop', '1', '-i', png, '-vf', `${fades(d, fade)},format=yuv420p`, '-t', String(d), '-r', String(FPS), '-c:v', 'libx264', '-crf', '18', out])

// 16:9: each Demo's two frames (the window's 1760x1000, its frames at 8..1745 x 8..958) under a 130 px caption
async function wide(b, sb) {
  const W = 1920
  const H = 1080
  const FADE = 0.35
  const segs = []
  const s = (n) => join(work, `w-${n}.mp4`)
  await still(b, titleCard(W, H), W, H, join(work, 'w-title.png'))
  card(join(work, 'w-title.png'), 3.5, s('00-title'), FADE)
  segs.push(s('00-title'))
  for (const [i, [name, story, caption, , speed]] of DEMOS.entries()) {
    const cap = join(work, `w-cap-${name}.png`)
    await still(b, band(W, 130, caption, 56), W, 130, cap)
    const { file, log } = await play(b, sb, story, `w-${name}`, { width: 1760, height: 1000, layouts: ['phone', 'desk'] })
    const start = log.play + 0.15
    const end = Math.max(log.phone, log.desk) + 1.8
    const d = (end - start) / speed
    ff(['-i', file, '-loop', '1', '-i', cap, '-filter_complex',
      `[0:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=(PTS-STARTPTS)/${speed},crop=1737:950:8:8,fps=${FPS}[c];color=white:s=${W}x${H}:r=${FPS}:d=${d.toFixed(3)}[bg];[bg][c]overlay=91:130:shortest=1[a];[a][1:v]overlay=0:0,${fades(d, FADE)},format=yuv420p[v]`,
      '-map', '[v]', '-t', d.toFixed(3), '-c:v', 'libx264', '-crf', '18', '-an', s(`${i + 1}-${name}`)])
    segs.push(s(`${i + 1}-${name}`))
  }
  // the Agents dialog, as its story draws it, under its caption
  const p = await (await b.newContext({ viewport: { width: 1800, height: 1000 } })).newPage()
  await p.goto(storyUrl(sb, AGENTS, '&globals=theme:light'))
  await p.waitForTimeout(4000)
  await p.screenshot({ path: join(work, 'w-agents.png'), clip: { x: 14, y: 16, width: 1636, height: 888 } })
  await p.context().close()
  await still(b, band(W, 130, AGENTS_CAPTION[0], 56), W, 130, join(work, 'w-cap-agents.png'))
  ff(['-loop', '1', '-i', join(work, 'w-agents.png'), '-loop', '1', '-i', join(work, 'w-cap-agents.png'), '-filter_complex',
    `color=white:s=${W}x${H}:d=5.5:r=${FPS}[bg];[0:v]scale=-1:'min(950,ih)'[s];[bg][s]overlay=(W-w)/2:130+(950-h)/2[a];[a][1:v]overlay=0:0,${fades(5.5, FADE)},format=yuv420p[v]`,
    '-map', '[v]', '-t', '5.5', '-r', String(FPS), '-c:v', 'libx264', '-crf', '18', '-an', s('6-agents')])
  segs.push(s('6-agents'))
  await still(b, endCard(W, H), W, H, join(work, 'w-end.png'))
  card(join(work, 'w-end.png'), 5, s('7-end'), FADE)
  segs.push(s('7-end'))
  concat(segs, join(MEDIA, 'taska-intro.mp4'))
  gif(s('2-answer'), join(MEDIA, 'taska-intro.gif'), { from: 0.35, to: 13, speed: 1.15, fps: 15, width: 800 })
}

// 9:16: each Demo's phone frame alone, about twice its size, under a two-line 230 px caption
async function phone(b, sb) {
  const W = 1080
  const H = 1920
  const FADE = 0.3
  const segs = []
  const s = (n) => join(work, `p-${n}.mp4`)
  await still(b, titleCard(W, H, true), W, H, join(work, 'p-title.png'))
  card(join(work, 'p-title.png'), 3, s('00-title'), FADE)
  segs.push(s('00-title'))
  for (const [i, [name, story, , caption, , speed]] of DEMOS.entries()) {
    const cap = join(work, `p-cap-${name}.png`)
    await still(b, band(W, 230, caption, 62), W, 230, cap)
    const { file, log } = await play(b, sb, story, `p-${name}`, { width: W, height: H, layouts: ['phone'], arrange: phoneOnly })
    const start = log.play + 0.2
    const end = log.phone + 1.5
    const d = (end - start) / speed
    ff(['-i', file, '-loop', '1', '-i', cap, '-filter_complex',
      `[0:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=(PTS-STARTPTS)/${speed},fps=${FPS}[c];[c][1:v]overlay=0:0,${fades(d, FADE)},format=yuv420p[v]`,
      '-map', '[v]', '-t', d.toFixed(3), '-c:v', 'libx264', '-crf', '18', s(`${i + 1}-${name}`)])
    segs.push(s(`${i + 1}-${name}`))
  }
  // the Agents dialog on the phone: a session's page (a manager and its workers), drawn at 3x
  const p = await (await b.newContext({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 3 })).newPage()
  await p.goto(storyUrl(sb, AGENTS, '&globals=theme:light'))
  await p.waitForTimeout(4000)
  const box = await p.evaluate(() => {
    const el = [...document.querySelectorAll('[data-layout="phone"]')][0]
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  })
  await p.screenshot({ path: join(work, 'p-agents.png'), clip: box })
  await p.context().close()
  await still(b, band(W, 230, AGENTS_CAPTION[1], 62), W, 230, join(work, 'p-cap-agents.png'))
  ff(['-loop', '1', '-i', join(work, 'p-agents.png'), '-loop', '1', '-i', join(work, 'p-cap-agents.png'), '-filter_complex',
    `color=white:s=${W}x${H}:d=4.5:r=${FPS}[bg];[0:v]scale=-1:1656:flags=lanczos,pad=iw+4:ih+4:2:2:color=0xd4d4d8[s];[bg][s]overlay=(W-w)/2:230[a];[a][1:v]overlay=0:0,${fades(4.5, FADE)},format=yuv420p[v]`,
    '-map', '[v]', '-t', '4.5', '-r', String(FPS), '-c:v', 'libx264', '-crf', '18', s('6-agents')])
  segs.push(s('6-agents'))
  await still(b, endCard(W, H, true), W, H, join(work, 'p-end.png'))
  card(join(work, 'p-end.png'), 4.5, s('7-end'), FADE)
  segs.push(s('7-end'))
  concat(segs, join(MEDIA, 'taska-intro-phone.mp4'))
  gif(s('2-answer'), join(MEDIA, 'taska-intro-phone.gif'), { from: 0.3, to: 10.3, speed: 1, fps: 12, width: 480 })
}

// the README's screenshots: the Demo's real page alone (Demo/Frames), light and dark, at 2x
async function shots(b, sb) {
  const frame = (layout, theme) => `${sb}/iframe.html?id=demo-frames--page&viewMode=story&demo=answerAndAccept&layout=${layout}&globals=theme:${theme}`
  const open = async (p, n) => p.locator(`[data-n="${n}"] p`).first().click()
  for (const theme of ['light', 'dark']) {
    const sfx = theme === 'dark' ? '-dark' : ''
    const phone = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, colorScheme: theme })
    const p = await phone.newPage()
    await p.goto(frame('phone', theme))
    await p.getByRole('button', { name: /^Needs you/ }).first().waitFor({ timeout: 30000 })
    await p.waitForTimeout(2500)
    await p.screenshot({ path: join(SHOTS, `list${sfx}.png`) }) // the list: what needs you on top
    await open(p, 3) // T03, the finished work
    await p.getByRole('button', { name: 'Accept' }).last().waitFor({ timeout: 15000 })
    await p.waitForTimeout(1500)
    await p.screenshot({ path: join(SHOTS, `review${sfx}.png`) })
    await p.getByRole('button', { name: 'Back' }).first().click()
    await p.waitForTimeout(1200)
    await open(p, 7) // T07, an agent's question
    await p.waitForTimeout(2500)
    await p.screenshot({ path: join(SHOTS, `question${sfx}.png`) })
    await phone.close()
    const desk = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme })
    const d = await desk.newPage()
    await d.goto(frame('desk', theme))
    await d.getByRole('button', { name: /^Needs you/ }).first().waitFor({ timeout: 30000 })
    await d.waitForTimeout(2000)
    await open(d, 3)
    await d.mouse.move(1100, 160) // off the list, so no row shows its pointer look
    await d.waitForTimeout(2500)
    await d.screenshot({ path: join(SHOTS, `desktop${sfx}.png`) })
    await desk.close()
    console.log(`screenshots, ${theme}: taken`)
  }
}

const sb = await serveStorybook(dir)
const b = await browser()
try {
  if (doing('wide')) await wide(b, sb.url)
  if (doing('phone')) await phone(b, sb.url)
  if (doing('shots')) await shots(b, sb.url)
} finally {
  await b.close()
  sb.stop()
  if (!args.includes('--work')) rmSync(work, { recursive: true, force: true })
  await sleep(0)
}
