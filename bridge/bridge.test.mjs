// node --test bridge/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isShown, livePanes, reconcile, shownWorktrees, toReport, usageOf } from './bridge.mjs'

const row = (paneKey, state, extra = {}) => ({ paneKey, state, agent: 'claude', workspace: 'main', title: 'fix login', ...extra })

test('a turn that ends celebrates once; agents found mid-turn or already done do not', () => {
  const agents = new Map()
  reconcile(agents, [row('p1', 'working'), row('p2', 'done')], false, false)
  assert.deepEqual(agents.get('p1'), { label: 'claude', isWorking: true, activity: 'working', blip: null, seq: 0, helpers: {} })
  assert.equal(agents.get('p2').isWorking, false)

  reconcile(agents, [row('p1', 'done'), row('p2', 'done')], false)
  assert.deepEqual(agents.get('p1'), { label: 'claude', isWorking: false, activity: 'working', blip: 'happy', seq: 1, helpers: {} })
  assert.equal(agents.get('p2').seq, 0)

  assert.equal(reconcile(agents, [row('p1', 'done'), row('p2', 'done')], false), false)
  assert.equal(agents.get('p1').seq, 1)
})

test('blocked and waiting are waiting on you; new agents join without reacting', () => {
  const agents = new Map()
  reconcile(agents, [row('p1', 'blocked')], false)
  assert.equal(agents.get('p1').activity, 'waiting')
  reconcile(agents, [row('p1', 'waiting'), row('p3', 'done')], false)
  assert.equal(agents.get('p1').activity, 'waiting')
  assert.equal(agents.get('p3').seq, 0)
})

test('closed panes leave, panes without a key are skipped, titles only when shared', () => {
  const agents = new Map()
  reconcile(agents, [row('p1', 'done'), row(undefined, 'working')], true)
  assert.deepEqual([...agents.keys()], ['p1'])
  assert.equal(agents.get('p1').label, 'fix login')
  reconcile(agents, [row('p1', 'done', { title: null })], true)
  assert.equal(agents.get('p1').label, 'claude')
  assert.equal(reconcile(agents, [], true), true)
  assert.equal(agents.size, 0)
})

test('idle agents show from open worktrees used within the window; greyed-out or stale ones do not', () => {
  const now = 1_000_000_000
  const window = 24 * 3_600_000
  const shown = shownWorktrees(
    [
      { worktreeId: 'open-recent', status: 'active', lastActivityAt: now - window + 1 },
      { worktreeId: 'open-stale', status: 'active', lastActivityAt: now - window },
      { worktreeId: 'greyed', status: 'inactive', lastActivityAt: now },
      { worktreeId: 'never', status: 'working' },
    ],
    now,
    window,
  )
  assert.deepEqual([...shown], ['open-recent'])
  const live = new Set(['p'])
  assert.equal(isShown(row('p', 'done', { worktreeId: 'open-recent' }), shown, live), true)
  assert.equal(isShown(row('p', 'done', { worktreeId: 'open-stale' }), shown, live), false)
  assert.equal(isShown(row('p', 'done', { worktreeId: 'greyed' }), shown, live), false)
  assert.equal(isShown(row('p', 'working', { worktreeId: 'greyed' }), shown, live), true)
  assert.equal(isShown(row('p', 'blocked', { worktreeId: 'open-stale' }), shown, live), true)
})

test('an agent whose terminal closed leaves, even in an open worktree; chats have no terminal to check', () => {
  const live = livePanes([
    { tabId: 't1', leafId: 'l1', connected: true },
    { tabId: 't2', leafId: 'l2', connected: false },
  ])
  assert.deepEqual([...live], ['t1:l1'])
  const shown = new Set(['wt'])
  assert.equal(isShown(row('t1:l1', 'done', { kind: 'terminal', worktreeId: 'wt' }), shown, live), true)
  assert.equal(isShown(row('t2:l2', 'done', { kind: 'terminal', worktreeId: 'wt' }), shown, live), false)
  assert.equal(isShown(row('old:pane', 'working', { kind: 'terminal', worktreeId: 'wt' }), shown, live), false)
  assert.equal(isShown(row('structured-x', 'done', { kind: 'chat', worktreeId: 'wt' }), shown, live), true)
})

test('the report has the plugin shape, without subagents; usage keeps only the two percents', () => {
  const agents = new Map()
  reconcile(agents, [row('p1', 'working')], false)
  assert.equal(toReport('id-1', 'Ana', agents).session, null)
  const rateLimits = { claude: { session: { usedPercent: 21, resetsAt: 1 }, weekly: { usedPercent: 3 }, planType: 'team' }, codex: { session: null } }
  assert.deepEqual(toReport('id-1', 'Ana', agents, usageOf(rateLimits)), {
    instanceId: 'id-1',
    name: 'Ana',
    session: 21,
    weekly: 3,
    agents: [{ key: 'p1', label: 'claude', isWorking: true, activity: 'working', blip: null, seq: 0, helpers: [] }],
  })
})
