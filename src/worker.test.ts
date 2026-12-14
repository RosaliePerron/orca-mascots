import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const sent: any[] = []
globalThis.fetch = (async (_url: string, init: { body: string }) => {
  sent.push(JSON.parse(init.body))
  return { ok: true, status: 200 }
}) as any
const settle = () => new Promise((r) => setTimeout(r, 250))
const last = () => sent.at(-1).agents[0]

test('turns Orca agent events into mascot moods and reports them', async () => {
  const host = mockHost({
    settings: { serverUrl: 'http://dash', name: 'rosalie', shareTitles: false },
    results: {
      'workspace.list': {
        workspaces: [{ id: 'w1', kind: 'worktree', name: 'main', path: '/a', branch: 'main', hostId: 'local',
          status: { state: 'active', unread: false, terminalCount: 1, lastActivityAt: 1 } }],
        truncated: false,
      },
      'agents.list': { agents: [{ terminalId: 't1', title: 'Fix bug', agent: 'claude', state: 'done', stateStartedAt: 0 }] },
      'agent.listSessions': {
        sessions: [Date.now(), Date.now() - 60_000, Date.now() - 3 * 86_400_000].map((updatedAt, i) => ({
          sessionId: `s${i}`, agent: 'claude', title: 'secret ticket', workspaceId: 'w1', hostId: 'local', branch: null,
          createdAt: null, updatedAt, messageCount: 1, totalTokens: [1000, 500, 9999][i], running: false,
        })),
        truncated: false,
      },
    },
  })
  const worker = await mountWorker(main, { host })
  await settle()
  assert.equal(sent.at(-1).name, 'rosalie')
  // ponytail: assumes the test doesn't run within a minute after midnight
  assert.equal(sent.at(-1).tokens, 1500, "today's sessions only")
  assert.ok(!JSON.stringify(sent).includes('secret ticket'), 'session titles never leave')
  // Seen already idle: no celebration for a turn it didn't watch.
  assert.deepEqual(last(), { key: 't1', label: 'claude', isWorking: false, activity: 'working', blip: null, seq: 0, helpers: [] })

  const status = (state: 'working' | 'blocked' | 'done', outcome?: 'success' | 'interruption') =>
    worker.emit('agent.status.changed', {
      workspaceId: 'w1', paneKey: 'p1', terminalId: 't1', state, receivedAt: 1,
      ...(outcome && { mainAgent: { state, outcome, stateStartedAt: 1 } }),
    })

  await status('working')
  await worker.hooks.fire('agent.tool.before', { agent: 'claude', workspaceId: 'w1', terminalId: 't1', tool: 'Agent', input: {}, callId: 'c1' })
  await settle()
  assert.equal(last().isWorking, true)
  assert.deepEqual(last().helpers, [{ id: 'c1', activity: 'working', blip: null, seq: 0, isDone: false }])

  await worker.hooks.fire('agent.tool.after', { agent: 'claude', workspaceId: 'w1', terminalId: 't1', tool: 'Agent', input: {}, callId: 'c1' })
  await settle()
  assert.deepEqual(last().helpers, [{ id: 'c1', activity: 'working', blip: 'happy', seq: 1, isDone: true }])
  await new Promise((r) => setTimeout(r, 1700))
  assert.deepEqual(last().helpers, [], 'a finished subagent leaves after celebrating')

  await status('blocked')
  await settle()
  assert.equal(last().activity, 'waiting')

  await status('done', 'success')
  await settle()
  assert.deepEqual([last().isWorking, last().blip, last().seq], [false, 'happy', 1])

  await status('working')
  await status('done', 'interruption')
  await settle()
  assert.deepEqual([last().blip, last().seq], ['oops', 2])

  await status('done', 'success')
  await settle()
  assert.equal(last().seq, 2, 'a repeated done does not celebrate again')

  const tool = (when: 'before' | 'after', name: string, callId: string) =>
    worker.hooks.fire(`agent.tool.${when}`, { agent: 'claude', workspaceId: 'w1', terminalId: 't1', tool: name, input: {}, callId })

  await status('working')
  await status('blocked')
  await tool('after', 'Bash', 'c9')
  await settle()
  assert.equal(last().activity, 'waiting', 'a parallel tool ending keeps the permission prompt\'s ?')

  await tool('before', 'Agent', 'c2')
  await status('done', 'interruption')
  await settle()
  assert.deepEqual(last().helpers, [], 'an interrupted turn takes its subagents with it')

  // Orca never sent this agent's last change: once it has held for a heartbeat, catching up corrects it, silently.
  const seq = last().seq
  host.respond('agents.list', { agents: [{ terminalId: 't1', title: 'Fix bug', agent: 'claude', state: 'working', stateStartedAt: 0 }] })
  await worker.emit('agent.status.changed', { workspaceId: 'w1', paneKey: 'p9', terminalId: 't9', state: 'working', receivedAt: 1 })
  await settle()
  assert.deepEqual([last().isWorking, last().seq], [true, seq])

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test("follows Orca's native chats, which have no terminal, by their session", async () => {
  const now = Date.now()
  const host = mockHost({
    settings: { serverUrl: 'http://dash', name: 'rosalie', shareTitles: false },
    results: {
      'workspace.list': {
        workspaces: [{ id: 'w2', kind: 'worktree', name: 'chatty', path: '/b', branch: 'main', hostId: 'local',
          status: { state: 'working', unread: false, terminalCount: 0, lastActivityAt: now } }],
        truncated: false,
      },
      'agents.list': {
        agents: [
          { terminalId: null, title: null, agent: 'claude', state: 'working', stateStartedAt: now, sessionId: 's1' },
          { terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: now - 3_600_000, sessionId: 's2' },
          { terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: now, sessionId: null },
        ],
      },
      'agent.listSessions': { sessions: [], truncated: false },
    },
  })
  const worker = await mountWorker(main, { host })
  await settle()
  assert.deepEqual(sent.at(-1).agents.map((a: any) => [a.key, a.isWorking]), [['chat:s1', true]],
    'a chat idle for an hour, and one without a session, stay off the floor')

  await worker.emit('agent.status.changed', {
    workspaceId: 'w2', paneKey: 'structured-agent-session-x:y', sessionId: 's1', state: 'done', receivedAt: 1,
    mainAgent: { state: 'done', outcome: 'success', stateStartedAt: 1 },
  })
  await settle()
  assert.deepEqual([last().isWorking, last().blip, last().seq], [false, 'happy', 1])

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
