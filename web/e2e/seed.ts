// Each check gets a project of its own, filled through the agent interface and changed as you would from the page.
// The checks find things by what you see: roles, names and words.
import type { APIRequestContext, Page } from '@playwright/test'

let n = 0
let id = 0
export interface Project {
  name: string
  /** its title, as the page shows it */
  title: string
  url: string
  /** Send agent commands (the /do grammar), as Claude Code. */
  doAs: (commands: string) => Promise<string>
  /** Read a plain-text view, e.g. 'T1', 'inbox', 'D1'. */
  read: (path: string) => Promise<string>
  /** A change from the page, as you make it (input, set, dc...): -> whether Taska took it, and its answer lines. */
  op: (command: Record<string, unknown>) => Promise<{ ok: boolean; res: string[] }>
}
export interface Seed {
  /** What the agent writes first (new tasks start as proposals). */
  agent?: string
  /** The tasks the user approves, by code. */
  approve?: string[]
  /** What the agent writes after that. */
  then?: string
}
/** A change sent through the page's command endpoint. */
export async function pageOp(request: APIRequestContext, base: string, command: Record<string, unknown>) {
  const r = await request.post(`${base}api/commands`, { data: { id: `e2e-${process.pid}-${Date.now().toString(36)}-${++id}`, commands: [command] } })
  const d = (await r.json()) as { ok: boolean; results?: string[] }
  return { ok: d.ok, res: d.results || [] }
}
export async function project(request: APIRequestContext, seed: Seed = {}): Promise<Project> {
  const title = `e2e ${Date.now().toString(36)} ${++n}`
  const r = await request.post('/api/projects', { data: { title } })
  const d = (await r.json()) as { ok: boolean; name: string; error?: string }
  if (!d.ok) throw new Error('project not made: ' + d.error)
  const base = `/p/${encodeURIComponent(d.name)}/`
  const p: Project = {
    name: d.name,
    title,
    url: base,
    doAs: async (c) =>
      (await request.post(`${base}do?by=claude-code`, { data: c, headers: { 'Content-Type': 'text/plain' } })).text(),
    read: async (path) => (await request.get(base + path)).text(),
    op: (command) => pageOp(request, base, command),
  }
  const agent = async (c?: string) => {
    if (!c) return
    const out = await p.doAs(c)
    if (/^err/m.test(out)) throw new Error('seed: ' + out)
  }
  await agent(seed.agent)
  for (const ref of seed.approve || []) if (!(await p.op({ op: 'set', ref, f: { status: 'open' } })).ok) throw new Error('approve ' + ref)
  await agent(seed.then)
  return p
}
// A project with one task in each place: a question, work to accept, a proposal, the queue, later.
export const LOOP: Seed = {
  agent: `new P1 now Pick the export format
new #bug P0 now Export ignores the filter
new P2 now Dark mode for the reports
new P2 now Write the user docs
new P3 later Clean up old branches
`,
  approve: ['T1', 'T2', 'T4', 'T5'],
  then: `T1 ask Which format should the export use?
  \`\`\`form
  {"form": [{"id": "format", "type": "one", "ask": "Format?", "options": ["CSV", "JSON"]}]}
  \`\`\`
T2 done Fixed: the export now uses the active filter
`,
}
/** A form (T910) indented under the command above it, as an agent writes it: one question of `type`. */
export const formOf = (id: string, ask: string, options: string[], type: 'one' | 'many' = 'one') =>
  `  \`\`\`form\n  ${JSON.stringify({ form: [{ id, type, ask, options }] })}\n  \`\`\`\n`

/** Your answer to task n's latest open ask, as the page sends it: its values by question (T910). */
export async function answerAsk(p: Project, n: number, values: Record<string, unknown>, text = '') {
  const id = Number([...(await p.read(`T${n}`)).matchAll(/^#(\d+) .* ask \(open\)/gm)].at(-1)?.[1])
  const r = await p.op({ op: 'input', text, scope: n, kind: 'answer', answers: [{ msg: id, values }] })
  if (!r.ok) throw new Error(r.res.join('\n'))
}

export const isDesk = (page: Page) => (page.viewportSize()?.width || 0) >= 1024
/** The page at a path of the project, once its list, box, settings or side page is drawn. */
export async function open(page: Page, p: Project, path = '') {
  await page.goto(p.url + path)
  await drawn(page)
}
export async function drawn(page: Page) {
  // a document on the phone has no box over it (T643): its words say it is drawn, a web page's frame (T432) its own
  await page.locator('#list article[data-n], #list [data-zone], #composer textarea, [data-part="settings"], [data-part="help"], [data-part="tasks"] h2, [data-doc-blocks] section, iframe[srcdoc]').filter({ visible: true }).first().waitFor()
}
/** The page done moving: no transition or animation running (but those that never end, a pulse), and two frames drawn
 * since (what a fixed pause after a resize or a click waited for). */
export async function settled(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity),
  )
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
}
/** What this browser keeps in localStorage under a key, as JSON (null: nothing). */
export const kept = (page: Page, key: string) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null') as unknown, key)
