// The diagram check (T893): draws every Mermaid diagram of a project's documents and task texts as the phone shows
// it (393 wide, in WebKit, Safari's engine, with the page's own Mermaid settings) and lists each one that does not
// draw, is shrunk to words too small to read, or has words running out of their box. Reads the data only.
//
//   node tools/check_diagrams.mjs [--data <root>] [--project <slug>] [--engine webkit|chromium] [--shots <dir>]
//
//   --data     the data root (default ~/.taska); opened read-only
//   --project  one project (default: every project under the root)
//   --shots    keep a picture of each diagram found there
// Exits 1 when it finds one.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { mermaidConfig } from '../web/src/app/page/mermaidConfig.ts'
import { MIN_SCALE } from '../web/src/ui/markdown/mermaid.ts'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const WEB = path.join(ROOT, 'web')
const require = createRequire(path.join(WEB, 'package.json'))
const pw = require('playwright')
const args = process.argv.slice(2)
const opt = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const DATA = opt('--data', path.join(os.homedir(), '.taska'))
const ENGINE = opt('--engine', 'webkit')
const SHOTS = opt('--shots')
const SMALLEST_PX = 10 // words smaller than this on the phone are not read
const SLACK_PX = 4 // words past their box by less than this: measuring differences between engines

/** Every Mermaid block of a project: in its documents (their latest words) and its tasks' bodies and messages. */
function blocksOf(slug) {
  const file = path.join(DATA, slug, 'taska.db')
  if (!fs.existsSync(file)) return []
  const db = new DatabaseSync(file, { readOnly: true })
  const out = []
  const scan = (where, text) => {
    let i = 0
    for (const m of (text || '').matchAll(/^```mermaid[ \t]*\n([\s\S]*?)^```/gm)) out.push({ slug, where: `${where} diagram ${++i}`, src: m[1] })
  }
  try {
    for (const { data } of db.prepare('select data from docs').all()) {
      const d = JSON.parse(data)
      if (!d.deleted) scan(`D${d.d} ${d.title || ''}`.trim(), d.md)
    }
    for (const { data } of db.prepare('select data from tasks').all()) {
      const t = JSON.parse(data)
      scan(`T${t.n} body`, t.body)
      for (const m of t.thread || []) scan(`T${t.n} message ${m.id}`, m.text)
    }
  } finally {
    db.close()
  }
  return out
}

// the page's diagram block as the phone shows it: page and block padding, centred while it fits, never shrunk past
// MIN_SCALE (ui/Markdown.tsx, ui/markdown/mermaid.ts readableSvg)
const PAGE = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:16px;font-family:-apple-system,system-ui,sans-serif}
.box{display:flex;justify-content:safe center;overflow:auto;padding:16px;background:#fafafa;border-radius:8px}
.box>svg{height:auto;max-width:100%;flex-shrink:0}</style><div id=root></div>
<script type=module>
import mermaid from '/mermaid/mermaid.esm.min.mjs'
window.draw = async (src, config, minScale, id) => {
  mermaid.initialize(config)
  const root = document.getElementById('root')
  root.innerHTML = '<div class="box"></div>'
  const box = root.firstChild
  try {
    box.innerHTML = (await mermaid.render(id, src)).svg
  } catch (e) {
    return { error: String((e && e.message) || e).split('\\n').slice(0, 3).join(' ') }
  }
  const svg = box.querySelector('svg')
  const vb = svg.viewBox.baseVal
  if (vb && vb.width) Object.assign(svg.style, { minWidth: vb.width * minScale + 'px', minHeight: vb.height * minScale + 'px' })
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const scale = vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1
  const sizes = [...svg.querySelectorAll('text, foreignObject div, foreignObject span')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((x) => x > 0)
  const out = []
  // a label wider or taller than its box (flowcharts), a text past the box drawn under it (a sequence diagram's note)
  for (const fo of svg.querySelectorAll('foreignObject')) {
    const w = +fo.getAttribute('width'), h = +fo.getAttribute('height'), inner = fo.firstElementChild
    if (inner && w && (inner.scrollWidth > w + 2 * ${SLACK_PX} || inner.scrollHeight > h + 2 * ${SLACK_PX})) out.push(inner.textContent.trim())
  }
  for (const t of svg.querySelectorAll('text')) {
    const rect = t.parentElement && [...t.parentElement.children].find((c) => c.tagName === 'rect')
    if (!rect || !t.textContent.trim()) continue
    const tb = t.getBBox(), rb = rect.getBBox()
    if (rb.width > 20 && (tb.x < rb.x - ${SLACK_PX} || tb.x + tb.width > rb.x + rb.width + ${SLACK_PX})) out.push(t.textContent.trim())
  }
  return { px: (sizes.length ? Math.min(...sizes) : 16) * scale, out, width: Math.round(vb.width * scale) }
}
window.ready = true
</script>`

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/mermaid/')) {
    const dist = path.join(WEB, 'node_modules/mermaid/dist')
    const file = path.join(dist, path.normalize(req.url.split('?')[0].slice('/mermaid/'.length)).replace(/^(\.\.[/\\])+/, ''))
    return fs.readFile(file, (e, d) => (e ? res.writeHead(404).end() : res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(d)))
  }
  res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const browser = await pw[ENGINE].launch()
try {
  const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })).newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.waitForFunction(() => window.ready)
  const slugs = opt('--project') ? [opt('--project')] : fs.readdirSync(DATA).filter((s) => fs.existsSync(path.join(DATA, s, 'taska.db')))
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
  let all = 0, found = 0
  for (const slug of slugs) {
    for (const b of blocksOf(slug)) {
      all++
      const r = await page.evaluate(([src, config, min, id]) => window.draw(src, config, min, id), [b.src, mermaidConfig('neutral'), MIN_SCALE, `d${all}`])
      const why = r.error
        ? [`does not draw: ${r.error}`]
        : [r.px < SMALLEST_PX && `words ${r.px.toFixed(1)}px on the phone`, ...r.out.map((t) => `words out of their box: "${t.slice(0, 50)}"`)].filter(Boolean)
      if (!why.length) continue
      found++
      console.log(`${slug} ${b.where}\n  ${why.join('\n  ')}`)
      if (SHOTS) await page.locator('#root').screenshot({ path: path.join(SHOTS, `${slug}-${found}.png`) })
    }
  }
  console.log(`${all} diagrams, ${found} with a problem (${ENGINE}, 393 wide)`)
  process.exitCode = found ? 1 : 0
} finally {
  await browser.close()
  server.close()
}
