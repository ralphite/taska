// T693 (r1116, r1118, r1128): what Yadong decided about the rules document, as the page works it out. Change these only
// on his explicit word, and cite it.
import { describe, expect, test } from 'vitest'
import { diffChunks, foldRuns, historyRows, lineCounts, placeDoc, proposalChunks, proposalTarget, readRulesView, rulesSeg, targetLine, waitingProposals } from './rules'
import { HISTORY, PROPOSAL, rulesDocOf } from '../stories/rulesFixtures'
import { SHARED_PROPOSAL, SHARED_RULES, taskaRules } from '../stories/sharedRulesFixtures'
import { modelOf } from '../stories/fixtures'

describe('a version shows its changes in place, one column (r1128 #8)', () => {
  test('added and removed lines are marked, the rest is as it was', () => {
    const c = diffChunks('## A\n\n- one\n- two', '## A\n\n- one\n- three')
    expect(c).toEqual([
      { mark: '', text: '## A' },
      { mark: '', text: '- one' },
      { mark: 'removed', text: '- two' },
      { mark: 'added', text: '- three' },
    ])
    expect(lineCounts('## A\n\n- one\n- two', '## A\n\n- one\n- three')).toEqual({ add: 1, del: 1 })
  })

  test('the unchanged text between changes folds into one line; nothing changed, or all new: all of it', () => {
    const before = ['## A', '- a', '## B', '- b', '## C', '- c', '## D', '- d'].join('\n')
    const shown = foldRuns(diffChunks(before, before.replace('- d', '- dd')))
    expect(shown.map((s) => s.kind)).toEqual(['fold', 'chunk', 'chunk', 'chunk'])
    expect(foldRuns(diffChunks('', before)).every((s) => s.kind === 'chunk')).toBe(true)
  })
})

describe('the history (r1128 #5)', () => {
  test('newest first, by day, every why kept newest first, the newest is Now', () => {
    const rows = historyRows(rulesDocOf(), Date.parse(HISTORY.at(-1)!.t) + 60_000)
    expect(rows.map((r) => r.v)).toEqual([7, 6, 5, 4, 3, 2, 1])
    expect(rows[0]).toMatchObject({ now: true, who: 'You', day: 'Today', whys: ['Commits in the imperative', 'Name the verbs'] })
    expect(rows.at(-1)).toMatchObject({ who: 'Taska', whys: ['Rules moved into one document'] })
  })
})

describe('the Rules tab (r1128 #9)', () => {
  test('its addresses: the document, the history, a version, against now, a proposal', () => {
    for (const at of ['', 'history', 'v5', 'v5/now', 'p12']) expect(rulesSeg(readRulesView(at))).toBe(at)
  })

  test('only a proposal waiting counts as waiting on you', () => {
    expect(waitingProposals(rulesDocOf()).map((p) => p.id)).toEqual([PROPOSAL.id])
    expect(waitingProposals(rulesDocOf(HISTORY, [{ ...PROPOSAL, state: 'approved' }]))).toEqual([])
  })

  test('a proposal on shared rules is told against their text; its card names them and counts their projects (T896)', () => {
    const d = taskaRules()
    expect(proposalChunks(SHARED_PROPOSAL, d)).toEqual(diffChunks(SHARED_PROPOSAL.was ?? '', SHARED_PROPOSAL.md ?? ''))
    expect(proposalChunks(SHARED_PROPOSAL, d).filter((c) => c.mark)).toEqual([{ mark: 'added', text: '- 每次提交前先跑单元测试，全部通过才提交。' }])
    expect(proposalChunks({ ...SHARED_PROPOSAL, state: 'approved' }, d).some((c) => c.mark)).toBe(false)
    expect(proposalChunks(PROPOSAL, rulesDocOf())).toEqual(diffChunks(rulesDocOf().md, PROPOSAL.md ?? ''))
    // 编程 is put in by taska, shop and home
    expect(proposalTarget(SHARED_PROPOSAL, SHARED_RULES)).toEqual({ name: '编程', uses: 3 })
    expect(targetLine({ name: '编程', uses: 3 })).toBe('Changes shared rules “编程” · 3 projects')
    expect(targetLine({ name: '编程', uses: 1 })).toBe('Changes shared rules “编程” · 1 project')
    // not loaded yet: its name as the server sent it, no count; renamed since: the name now
    expect(targetLine(proposalTarget(SHARED_PROPOSAL, null)!)).toBe('Changes shared rules “编程”')
    const renamed = SHARED_RULES.map((r) => (r.slug === SHARED_PROPOSAL.shared?.slug ? { ...r, name: '写代码' } : r))
    expect(proposalTarget(SHARED_PROPOSAL, renamed)?.name).toBe('写代码')
    expect(proposalTarget(PROPOSAL, SHARED_RULES)).toBeUndefined()
  })

  test('a comment on the rules goes to the rules document, read or on one of its pages', () => {
    const m = { ...modelOf([]), docs: [rulesDocOf()] }
    expect(placeDoc({ tab: 'rules', place: { kind: 'tab' } }, m)).toBe(5)
    expect(placeDoc({ tab: 'rules', place: { kind: 'rules' } }, m)).toBe(5)
    expect(placeDoc({ tab: 'tasks', place: { kind: 'tab' } }, m)).toBe(null)
  })
})
