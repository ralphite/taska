// T941 (D169): a task's and a document's history, and putting them back, a prototype composed only of the page's own
// parts. The server records every call as a changeset (C15230: the place in the log of its first change):
//   1. a task's ⋯ menu has History: its changesets and its subtasks', newest first, by day: who (you, the organizer,
//      an agent by its icon and session), when, and what changed, in the log's own sentences
//   2. a changeset picked: Revert (what it changed goes back, where nobody changed it since; what was changed since
//      stays and is named) or Back to before (the task and its subtasks as they were before it); each asks once,
//      showing what goes back and what is left as is, and becomes a changeset of its own that can be reverted too
//   3. a document's History is its versions, as the rules' are: one shown with its changes marked, Restore
// The prototype holds what the server would (the task's fields and subtasks, the changesets) and reverts as
// domain/revert.py does: a key goes back only where it is still as the changeset left it; your own Back to before
// brings everything back.
import { Children, cloneElement, isValidElement, useState, type ReactNode } from 'react'
import { ChangedText, BarBtn, RestoreFoot, VersionList, VersionTools, restoreAsk } from '../../features/docs/Rules'
import { DocPaneActs, DocPaneHead, DocPaneNav } from '../../features/docs/DocPane'
import { DocSheetMore } from '../../features/docs/DocSheets'
import { PHONE_DOC_LOOK } from '../../features/docs/DocView'
import { Toast, type ToastView } from '../../features/feedback/Toast'
import { logSentence, type LogSentence } from '../../model/activity'
import { beforeOf, diffChunks, historyRows, ruleWho } from '../../model/rules'
import { dayLabel, timeOf, when } from '../../model/time'
import type { Doc, LogRow, RuleVersion, Status, Task } from '../../model/types'
import { hasIcon } from '../../model/words'
import { Avatar } from '../../ui/bits'
import { Icon } from '../../ui/Icon'
import { LogLine } from '../../ui/Log'
import { PaneFrame } from '../../ui/PaneFrame'
import { Sheet, SheetLayout, type SheetParts } from '../../ui/Sheet'
import { LINK_BTN, MUTED, PRIMARY, SECOND } from '../../ui/tones'
import { act, acts } from '../acts'
import { docAt, envOf } from '../docPage'
import { doc } from '../docFixtures'
import { T, message, modelOf, task } from '../fixtures'
import { pageOf } from '../taskPage'

const now = Date.parse(T)
const iso = (min: number) => new Date(now - min * 60_000).toISOString()
const YESTERDAY = 20 * 60 + 10 // 18:20 the day before

/** The agent session that split the task (a session works on many tasks: its name is never a task's, T711). */
const SESSION = '订单导出'

// ----------------------------------------------------------------------------- the task and its changesets

/** What a revert can bring back, by key: "t950" a task's title (null: it is not there), "t950.status", "t950.pri". */
type World = Record<string, string | null>

export interface Changeset {
  c: number
  by: string
  ses?: string
  t: string
  /** each key it changed: [before, after] */
  set: Record<string, [string | null, string | null]>
  /** the input it was filed from (the organizer's) */
  src?: string
  /** a revert: of which changeset, and how */
  of?: { how: 'revert' | 'back' | 'undo'; c: number }
}

const TITLE0 = '导出订单时丢了当前的筛选'
const KIDS = [951, 952, 953] as const
const KID_PRI: Record<number, string> = { 951: 'P1', 952: 'P2', 953: 'P3' }

/** T950's changesets, oldest first: the organizer filed it from your voice note, you raised it, an agent split it in
 * three and renamed it, then you renamed one of the three. */
export const CHANGES: Changeset[] = [
  { c: 15102, by: 'org', t: iso(YESTERDAY), src: 'r1588', set: { t950: [null, TITLE0], 't950.status': [null, 'open'], 't950.pri': [null, 'P2'] } },
  { c: 15190, by: 'you', t: iso(205), set: { 't950.pri': ['P2', 'P1'] } },
  {
    c: 15230,
    by: 'claude-code',
    ses: SESSION,
    t: iso(18),
    set: {
      t950: [TITLE0, '导出订单：保留筛选和排序'],
      't950.status': ['open', 'doing'],
      t951: [null, '导出时带上当前筛选'],
      t952: [null, 'CSV 文件名写上筛选条件'],
      t953: [null, '导出时保留排序'],
    },
  },
  { c: 15241, by: 'you', t: iso(10), set: { t952: ['CSV 文件名写上筛选条件', '文件名带上筛选条件'] } },
]
/** the changeset an agent made, which the stories revert */
export const SPLIT = 15230

const worldOf = (cs: readonly Changeset[]): World => Object.assign({}, ...cs.map((x) => Object.fromEntries(Object.entries(x.set).map(([k, v]) => [k, v[1]]))))

/** What a revert would do: the keys that go back (to what), and what stays, with who changed it since. */
interface Plan {
  back: Record<string, [string | null, string | null]>
  kept: { key: string; by: string }[]
}

/** Revert changeset `c`: each key it changed goes back where it is still as it left it (domain/revert.changeset). */
function revertPlan(cs: readonly Changeset[], c: number): Plan {
  const w = worldOf(cs)
  const x = cs.find((y) => y.c === c) as Changeset
  const plan: Plan = { back: {}, kept: [] }
  for (const [k, [was, after]] of Object.entries(x.set)) {
    if (w[k] === after) plan.back[k] = [after, was]
    else plan.kept.push({ key: k, by: [...cs].reverse().find((y) => y.c > c && k in y.set)?.by ?? '' })
  }
  return plan
}

/** You bring the task and its subtasks back to before changeset `c`: every key as it was then (to_before, by you). */
function backPlan(cs: readonly Changeset[], c: number): Plan {
  const w = worldOf(cs)
  const then = worldOf(cs.filter((y) => y.c < c))
  const plan: Plan = { back: {}, kept: [] }
  for (const k of Object.keys(w)) if ((then[k] ?? null) !== w[k]) plan.back[k] = [w[k], then[k] ?? null]
  return plan
}

const taskKey = (k: string) => Number(k.slice(1).split('.')[0])
const codes = Object.fromEntries([950, ...KIDS].map((n) => [n, 'T' + n]))

/** A changeset's changes as the log's rows: the task's own first (its title, then its fields), then its subtasks
 * made, renamed, deleted, restored. */
function rowsOf(set: Changeset['set'], base: { seq: number; t: string; who: string; src?: string; restores: boolean }): LogRow[] {
  const at = { t: base.t, who: base.who, codes }
  let seq = base.seq * 10
  const out: LogRow[] = []
  const gone: number[] = []
  const back: number[] = []
  for (const n of [950, ...KIDS]) {
    const title = set['t' + n]
    if (title && title[0] == null) {
      if (base.restores) back.push(n)
      else out.push({ ...at, seq: seq++, kind: 'add', n, pri: n === 950 ? 'P2' : KID_PRI[n], when: 'now', title: title[1] ?? '', ...(base.src ? { src: base.src } : {}) })
      continue
    }
    if (title && title[1] == null) {
      gone.push(n)
      continue
    }
    const fields = [
      ...(title ? [{ field: 'title', was: title[0], now: title[1] }] : []),
      ...(['status', 'pri'] as const).flatMap((f) => (set[`t${n}.${f}`] ? [{ field: f, was: set[`t${n}.${f}`][0], now: set[`t${n}.${f}`][1] }] : [])),
    ]
    for (const f of fields) out.push({ ...at, seq: seq++, kind: 'set', n, set: [f] })
  }
  if (gone.length) out.push({ ...at, seq: seq++, kind: 'idel', ns: gone })
  if (back.length) out.push({ ...at, seq, kind: 'iundel', ns: back })
  return out
}

/** One change's sentence without the task's title after its code (its own history names it once, at the top). */
const plainSentence = (m: ReturnType<typeof modelOf>, r: LogRow): LogSentence => {
  const s = logSentence(m, r)
  return { ...s, who: '', session: '', parts: s.parts.filter((p) => typeof p === 'string' || !('faint' in p)) }
}

const THREAD = [
  message({ id: 1, by: 'you', kind: 'say', text: '导出订单的时候筛选丢了：筛了“未发货”，导出来还是全部订单。', t: iso(YESTERDAY + 1) }),
  message({ id: 2, ses: SESSION, text: '拆成三步：T951 导出时带上当前筛选，T952 CSV 文件名写上筛选条件，T953 导出时保留排序。先做 T951。', t: iso(18) }),
]

/** The task and its subtasks as the world has them. */
function tasksOf(w: World, t1: string): { it: Task; kids: Task[] } {
  const it = task({ n: 950, title: w.t950 ?? TITLE0, status: (w['t950.status'] ?? 'open') as Status, pri: (w['t950.pri'] ?? 'P2') as Task['pri'], by: 'org', t0: iso(YESTERDAY), t1, thread: THREAD, talked: true })
  const kids = KIDS.filter((n) => w['t' + n]).map((n) => task({ n, parent: 950, title: w['t' + n] as string, pri: KID_PRI[n] as Task['pri'], by: 'claude-code', t0: iso(18), t1: iso(n === 952 ? 10 : 18) }))
  return { it, kids }
}

const logOn = acts('History', ['task', 'input'] as const)

/** The menu's row and the phone's tile for History, after What agents see (as TaskMenu would draw them). */
function withHistory(parts: SheetParts, desk: boolean, open: () => void): SheetParts {
  const row = desk ? (
    <button key="history" onClick={open} className="flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
      <Icon n="history" c="size-[18px] text-zinc-500 dark:text-zinc-400" />
      <span className="min-w-0 flex-1 truncate">History</span>
    </button>
  ) : (
    <button
      key="history"
      onClick={open}
      className="flex h-19 flex-col items-center justify-center gap-1.5 rounded-2xl bg-zinc-100 px-1 text-[13px] leading-tight font-medium text-zinc-800 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
    >
      <Icon n="history" c="size-5.5 text-zinc-600 dark:text-zinc-300" />
      <span className="text-center">History</span>
    </button>
  )
  return { ...parts, body: after(parts.body, 'agent', row) }
}

/** `node` with `add` put after its descendant keyed `key`. */
function after(node: ReactNode, key: string, add: ReactNode): ReactNode {
  if (!isValidElement<{ children?: ReactNode }>(node)) return node
  const kids = Children.toArray(node.props.children)
  const i = kids.findIndex((k) => isValidElement(k) && k.key === '.$' + key)
  return cloneElement(node, {}, ...(i >= 0 ? [...kids.slice(0, i + 1), add, ...kids.slice(i + 1)] : kids.map((k) => after(k, key, add))))
}

export interface TaskStart {
  screen?: 'task' | 'history'
  /** the changeset picked, its Revert and Back to before showing */
  picked?: number | null
  asking?: { how: 'revert' | 'back'; c: number } | null
  /** changesets done before the story starts (a revert already made) */
  done?: { how: 'revert' | 'back'; c: number }[]
}

/** What a revert made says over the page: Undo takes it back (a changeset of its own too). */
const toastOf = (how: 'revert' | 'back' | 'undo', at: string, c: number): ToastView & { c: number } => ({
  text: how === 'back' ? `Back to before ${at}` : how === 'undo' ? 'Undone' : 'Reverted',
  error: false,
  sticky: true,
  action: how === 'undo' ? null : { label: 'Undo' },
  c,
})

/** A revert made: the changeset it is, after the others. */
function made(cs: readonly Changeset[], how: 'revert' | 'back' | 'undo', c: number): Changeset {
  const p = how === 'back' ? backPlan(cs, c) : revertPlan(cs, c)
  const last = cs.at(-1) as Changeset
  return { c: last.c + 21, by: 'you', t: new Date(Math.max(Date.parse(last.t) + 60_000, now)).toISOString(), set: p.back, of: { how, c } }
}

/** The task page with History in its menu; History open; a changeset reverted, or the task brought back. */
export function TaskProto({ desk, start = {} }: { desk: boolean; start?: TaskStart }) {
  const [cs, setCs] = useState<Changeset[]>(() => (start.done ?? []).reduce((all, d) => [...all, made(all, d.how, d.c)], CHANGES))
  const [screen, setScreen] = useState(start.screen ?? 'history')
  const [picked, setPicked] = useState<number | null>(start.picked ?? null)
  const [asking, setAsking] = useState(start.asking ?? null)
  const [toast, setToast] = useState<(ToastView & { c: number }) | null>(() => {
    const d = start.done?.at(-1)
    return d ? toastOf(d.how, when((CHANGES.find((x) => x.c === d.c) as Changeset).t, now), (cs.at(-1) as Changeset).c) : null
  })
  const w = worldOf(cs)
  const { it, kids } = tasksOf(w, (cs.at(-1) as Changeset).t)
  const m = modelOf([it, ...kids])
  const timeOfC = (c: number) => when((cs.find((x) => x.c === c) as Changeset).t, now)
  const run = (how: 'revert' | 'back' | 'undo', c: number) => {
    const x = made(cs, how, c)
    setCs([...cs, x])
    setAsking(null)
    setPicked(null)
    setToast(toastOf(how, timeOfC(c), x.c))
  }
  const shown = [...cs].reverse()
  const list = (
    <div className="py-1">
      {shown.map((x, i) => {
        const day = dayLabel(x.t, now)
        const rows = rowsOf(x.set, { seq: x.c, t: x.t, who: x.by, src: x.src, restores: !!x.of })
        // the organizer's filing made the task: nothing before it to go back to
        const first = x.c === CHANGES[0].c
        const on = picked === x.c
        return (
          <div key={x.c}>
            {i === 0 || dayLabel(shown[i - 1].t, now) !== day ? <div className={`px-4 pt-4 pb-1 text-[11px] font-semibold tracking-wider uppercase ${MUTED}`}>{day}</div> : null}
            <div
              data-c={x.c}
              onClick={first ? undefined : () => setPicked(on ? null : x.c)}
              aria-current={on || undefined}
              className={`flex w-full items-start gap-2.5 px-4 py-2.5 text-left text-sm aria-current:bg-zinc-100 dark:aria-current:bg-zinc-800 ${first ? '' : 'cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800/70'}`}
            >
              <span className="mt-0.5">
                <Avatar by={x.by === 'you' ? 'Y' : x.by} named />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  {hasIcon(x.by) ? null : <b className="truncate font-semibold">{ruleWho(x.by)}</b>}
                  {x.ses ? <span className="truncate text-zinc-500 dark:text-zinc-400">{x.ses}</span> : null}
                  <span className={`shrink-0 text-xs ${MUTED}`}>{timeOf(x.t)}</span>
                  <span className={`ml-auto shrink-0 font-mono text-[11px] ${MUTED}`}>C{x.c}</span>
                </span>
                {x.of ? <span className={`block ${MUTED}`}>{x.of.how === 'undo' ? 'Undo of' : x.of.how === 'back' ? 'Back to before' : 'Revert of'} {timeOfC(x.of.c)}</span> : null}
                {rows.map((r) => {
                  const s = plainSentence(m, r)
                  return (
                    <span key={s.key} className="block break-words text-zinc-700 dark:text-zinc-300">
                      <LogLine s={s} on={logOn} />
                    </span>
                  )
                })}
                {on ? (
                  <span className="-ml-2 flex gap-1 pt-1" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => setAsking({ how: 'revert', c: x.c })} className={LINK_BTN}>
                      <Icon n="undo" c="size-4" />
                      Revert
                    </button>
                    <button onClick={() => setAsking({ how: 'back', c: x.c })} className={LINK_BTN}>
                      <Icon n="history" c="size-4" />
                      Back to before
                    </button>
                  </span>
                ) : null}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
  const plan = asking ? (asking.how === 'back' ? backPlan(cs, asking.c) : revertPlan(cs, asking.c)) : null
  const lab = (t: string) => <div className={`pb-1 text-xs font-semibold ${MUTED}`}>{t}</div>
  const ask: SheetParts | null =
    asking && plan
      ? {
          title: asking.how === 'back' ? 'Back to before this change?' : 'Revert this change?',
          body: (
            <div className="flex flex-col gap-4 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
              <div>
                {lab('Goes back')}
                {rowsOf(plan.back, { seq: 0, t: T, who: 'you', restores: true }).map((r) => {
                  const s = plainSentence(m, r)
                  return (
                    <span key={s.key} className="block break-words">
                      <LogLine s={s} on={logOn} />
                    </span>
                  )
                })}
              </div>
              {plan.kept.length ? (
                <div>
                  {lab('Left as is')}
                  {plan.kept.map((k) => (
                    <span key={k.key} className="block">
                      <LogLine s={{ key: k.key, who: '', session: '', time: '', parts: [{ n: taskKey(k.key), code: 'T' + taskKey(k.key) }, `: ${k.by === 'you' ? 'you' : ruleWho(k.by)} changed it since`] }} on={logOn} />
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ),
          foot: (
            <div className="flex justify-end gap-2 px-4 pt-1 pb-4">
              <button onClick={() => setAsking(null)} className={SECOND}>
                Cancel
              </button>
              <button onClick={() => run(asking.how, asking.c)} className={PRIMARY}>
                {asking.how === 'back' ? 'Go back' : 'Revert'}
              </button>
            </div>
          ),
        }
      : null
  const toastNode = <Toast toast={toast} place="bottom-6 left-1/2 w-max -translate-x-1/2" onAction={() => toast && run('undo', toast.c)} onClose={() => setToast(null)} />
  const head = (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden text-sm">
      <Icon n="history" c="size-[18px] shrink-0 text-zinc-500 dark:text-zinc-400" />
      <span className="shrink-0 font-semibold">History</span>
    </span>
  )
  const back = () => (setScreen('task'), setPicked(null))
  const page = (
    <div key={JSON.stringify(w)} className="flex h-full flex-col">
      {pageOf(it, desk, { others: kids, menuWrap: (parts, close) => withHistory(parts, desk, () => (close(), setScreen('history'))) })}
    </div>
  )
  const askSheet = (
    <Sheet open={!!ask} look={{}} desk={desk} onClose={() => setAsking(null)}>
      {ask ? <SheetLayout {...ask} /> : null}
    </Sheet>
  )
  if (desk)
    return (
      <>
        {screen === 'task' ? (
          page
        ) : (
          <div className="flex h-full flex-col">
            <PaneFrame place="" desk lead={<DocPaneNav to="T950" onBack={back} />} head={head} onBack={back}>
              <div className="mx-auto w-full max-w-[40rem] px-4 pt-4 pb-12">{list}</div>
            </PaneFrame>
          </div>
        )}
        {askSheet}
        {toastNode}
      </>
    )
  return (
    <>
      {page}
      <Sheet open={screen === 'history'} look={PHONE_DOC_LOOK} desk={false} onClose={back}>
        <SheetLayout head="History" body={<div className="-mx-4">{list}</div>} />
      </Sheet>
      {askSheet}
      {toastNode}
    </>
  )
}

// ----------------------------------------------------------------------------- a document's versions

const V1 = `# 导出筛选：做法

导出时读列表当前的筛选，而不是全部订单。

## 步骤

- 导出按钮把当前筛选一起发给服务端
- 服务端按同样的条件查订单
- 文件名带上筛选条件`

const V2 = `# 导出筛选：做法

导出时读列表当前的筛选，而不是全部订单。没有筛选时，导出和现在一样。

## 步骤

- 导出按钮把当前筛选一起发给服务端
- 服务端按同样的条件查订单
- 排序也要保留
- 文件名带上筛选条件`

const V3 = `# 导出筛选：做法

导出时读列表当前的筛选，而不是全部订单。没有筛选时，导出和现在一样。

## 步骤

- 前端直接导出列表里已经加载的行
- 文件名带上筛选条件

## 风险

- 列表只加载了前 200 行时，导出也只有 200 行`

const ver = (v: number, by: string, ago: number, md: string, more: Partial<RuleVersion> = {}): RuleVersion => ({ v, by, t0: iso(ago + 2), t: iso(ago), md, whys: [], srcs: [], seq: 15000 + v * 40, ...more })

/** D31's versions: the agent's plan, your two lines, the agent's rewrite that dropped them. */
export const VERSIONS: RuleVersion[] = [ver(1, 'claude-code', YESTERDAY - 20, V1), ver(2, 'you', 200, V2), ver(3, 'claude-code', 18, V3)]

const docOf = (h: RuleVersion[]): Doc => {
  const md = (h.at(-1) as RuleVersion).md
  const blocks: Doc['blocks'] = md.split(/\n{2,}/).map((t, i) => ({ key: 'b' + i, kind: /^#/.test(t) ? 'heading' : /^- /.test(t) ? 'list' : 'para', text: t, comments: [] }))
  return doc({ d: 31, n: 950, title: '导出筛选：做法', md, blocks, detached: [], whole: [], resolved: {}, t0: iso(YESTERDAY - 20), t1: (h.at(-1) as RuleVersion).t, by: 'claude-code', versions: h.length, history: h })
}

export interface DocStart {
  screen?: 'doc' | 'history' | 'version'
  /** the version shown */
  v?: number
  asking?: boolean
  /** a version restored before the story starts */
  restored?: number
}

const docActs = acts('Document pane', ['inspect', 'whole', 'full', 'copy', 'edit', 'move', 'remove'] as const)
const sheetActs = acts('Document sheet', ['more', 'done'] as const)

/** The document read with History in its bar; its versions (the phone: a page of them); one version with its changes
 * marked, the versions beside it (the desktop); Restore asks once, becomes the next version, Undo in the toast. */
export function DocProto({ desk, start = {} }: { desk: boolean; start?: DocStart }) {
  const restore = (h: RuleVersion[], v: number, why = `Restored v${v}`): RuleVersion[] => [...h, ver(h.length + 1, 'you', 0, (h.find((x) => x.v === v) as RuleVersion).md, { whys: [why], restored: v, t: new Date(now + (h.length - VERSIONS.length) * 60_000).toISOString() })]
  const [h, setH] = useState<RuleVersion[]>(start.restored ? restore(VERSIONS, start.restored) : VERSIONS)
  const [screen, setScreen] = useState(start.screen ?? (desk ? 'version' : 'history'))
  const [v, setV] = useState(start.v ?? (h.at(-1) as RuleVersion).v)
  const [marks, setMarks] = useState(true)
  const [vsNow, setVsNow] = useState(false)
  const [asking, setAsking] = useState(!!start.asking)
  const [toast, setToast] = useState<ToastView | null>(start.restored ? { text: `Restored v${start.restored}`, error: false, sticky: true, action: { label: 'Undo' } } : null)
  const d = docOf(h)
  const env = envOf(modelOf([]), desk)
  const x = h.find((y) => y.v === v) as RuleVersion
  const current = v === (h.at(-1) as RuleVersion).v
  const rows = historyRows(d, now)
  const chunks = marks || vsNow ? diffChunks(vsNow ? x.md : beforeOf(d, x.v), vsNow ? d.md : x.md) : [{ mark: '' as const, text: x.md }]
  const pick = (n: number) => (setV(n), setVsNow(false), setScreen('version'))
  const doRestore = () => {
    const next = restore(h, v)
    setH(next)
    setV((next.at(-1) as RuleVersion).v)
    setAsking(false)
    setToast({ text: `Restored v${v}`, error: false, sticky: true, action: { label: 'Undo' } })
  }
  const undo = () => {
    const prev = h.at(-2) as RuleVersion
    const next = restore(h, prev.v, 'Undo')
    setH(next)
    setV((next.at(-1) as RuleVersion).v)
    setToast({ text: 'Undone', error: false, sticky: true, action: null })
  }
  const sub = `v${x.v} · ${ruleWho(x.by)} · ${when(x.t, now)}`
  const text = <ChangedText key={`${v}${vsNow}${marks}`} chunks={chunks} world={env.world} />
  const tools = <VersionTools marks={marks} now={vsNow} current={current} desk={desk} on={{ marks: () => setMarks(!marks), now: () => setVsNow(!vsNow), restore: () => setAsking(true) }} />
  const history = <BarBtn icon="history" label="History" onClick={() => setScreen(desk ? 'version' : 'history')} />
  const head = (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden text-sm">
      <Icon n="history" c="size-[18px] shrink-0 text-zinc-500 dark:text-zinc-400" />
      <span className="shrink-0 font-semibold">History</span>
      <span className={`truncate ${MUTED}`}>{sub}</span>
    </span>
  )
  const toBack = () => (screen === 'version' && !desk ? setScreen('history') : setScreen('doc'))
  const askSheet = (
    <Sheet open={asking} look={{}} desk={desk} onClose={() => setAsking(false)}>
      {asking ? <SheetLayout {...restoreAsk(v, h.length + 1, { cancel: () => setAsking(false), restore: doRestore })} /> : null}
    </Sheet>
  )
  const toastNode = <Toast toast={toast} place="bottom-6 left-1/2 w-max -translate-x-1/2" onAction={undo} onClose={() => setToast(null)} />
  const read = docAt(d, desk, { viewOnly: true, task: { n: 950, title: TITLE0 } })
  if (desk)
    return (
      <div className="flex h-full flex-col">
        {screen === 'doc' ? (
          <PaneFrame
            place=""
            desk
            head={<DocPaneHead d={d} editing={false} />}
            acts={
              <>
                {history}
                <DocPaneActs web={false} inspect={false} whole={false} deleting={false} on={docActs} />
              </>
            }
            lead={<DocPaneNav to="T950" onBack={act('Document pane: back to its task')} />}
            onBack={act('Document pane: back to its task')}
          >
            <div key={h.length} className="w-full px-8 pt-8 pb-12">
              {read}
            </div>
          </PaneFrame>
        ) : (
          <PaneFrame place="" desk split lead={<DocPaneNav to="D31" onBack={() => setScreen('doc')} />} head={head} acts={tools} onBack={() => setScreen('doc')}>
            <div className="flex h-full">
              <div className="min-w-0 flex-1 overflow-y-auto px-8 pt-8 pb-12">{text}</div>
              <div className="w-80 shrink-0 overflow-y-auto border-l border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                <VersionList rows={rows} picked={v} on={{ pick }} />
              </div>
            </div>
          </PaneFrame>
        )}
        {askSheet}
        {toastNode}
      </div>
    )
  return (
    <>
      <Sheet open look={PHONE_DOC_LOOK} desk={false} onClose={act('Document sheet: close')}>
        <SheetLayout
          title="D31"
          extra={
            <>
              {history}
              <DocSheetMore code="D31" circle={false} on={sheetActs} />
            </>
          }
          body={<div key={h.length}>{read}</div>}
        />
      </Sheet>
      <Sheet open={screen === 'history'} look={PHONE_DOC_LOOK} desk={false} onClose={() => setScreen('doc')}>
        <SheetLayout head="History" body={<div className="-mx-4">{<VersionList rows={rows} picked={null} on={{ pick }} />}</div>} />
      </Sheet>
      <Sheet open={screen === 'version'} look={PHONE_DOC_LOOK} desk={false} onClose={toBack}>
        <SheetLayout
          head={head}
          body={
            <>
              <div className="-mx-4 -mt-2 mb-4 flex gap-1 overflow-x-auto border-b border-zinc-100 px-2 py-1 dark:border-zinc-800/70">{tools}</div>
              {text}
            </>
          }
          foot={current ? null : <RestoreFoot v={v} onRestore={() => setAsking(true)} />}
        />
      </Sheet>
      {askSheet}
      {toastNode}
    </>
  )
}
