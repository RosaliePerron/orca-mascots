// node --test bridge/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isShown, reconcile, shownWorktrees, toReport } from './bridge.mjs'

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
  const window = 48 * 3_600_000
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
  assert.equal(isShown(row('p', 'done', { worktreeId: 'open-recent' }), shown), true)
  assert.equal(isShown(row('p', 'done', { worktreeId: 'open-stale' }), shown), false)
  assert.equal(isShown(row('p', 'done', { worktreeId: 'greyed' }), shown), false)
  assert.equal(isShown(row('p', 'working', { worktreeId: 'greyed' }), shown), true)
  assert.equal(isShown(row('p', 'blocked', { worktreeId: 'open-stale' }), shown), true)
})

test('the report has the plugin shape, without tokens or subagents', () => {
  const agents = new Map()
  reconcile(agents, [row('p1', 'working')], false)
  assert.deepEqual(toReport('id-1', 'Ana', agents), {
    instanceId: 'id-1',
    name: 'Ana',
    tokens: null,
    agents: [{ key: 'p1', label: 'claude', isWorking: true, activity: 'working', blip: null, seq: 0, helpers: [] }],
  })
})
