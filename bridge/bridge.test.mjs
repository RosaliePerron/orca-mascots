// node --test bridge/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findWindowsCli, isShown, livePanes, POWERSHELL, reconcile, shownWorktrees, toReport, usageOf, usageReader } from './bridge.mjs'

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

const WIN = '/mnt/c/o/orca.exe'
const HERE = { runtime: 'wsl', wslDistro: 'Ubuntu' }
const limits = (session, weekly, claudeTarget) => ({ rateLimits: { claude: { session: { usedPercent: session }, weekly: { usedPercent: weekly } }, claudeTarget } })
const refused = new Error('Command failed: orca account list --json\n') // as execFile words it
// Each CLI answers in turn, its last answer repeating.
function reader({ answers, located = [WIN], outsideWsl = false }) {
  const next = (list) => (list.length > 1 ? list.shift() : list[0])
  const r = { calls: [], said: [], locates: 0 }
  r.read = usageReader({
    orca: 'orca',
    distro: outsideWsl ? undefined : 'Ubuntu',
    orcaJson: async (cli, args) => {
      r.calls.push(cli)
      assert.deepEqual(args, ['account', 'list'])
      const answer = next(answers[cli])
      if (answer instanceof Error) throw answer
      return answer
    },
    locate: async () => (r.locates++, next(located)),
    say: (line) => r.said.push(line),
  })
  return r
}

test('usage comes from orca where the bridge runs when it gives it', async () => {
  const r = reader({ answers: { orca: [limits(40, 7)] } })
  assert.deepEqual(await r.read(), { session: 40, weekly: 7 })
  assert.equal(r.locates, 0)
  assert.deepEqual(r.said, [])
})

test("in WSL, a refused account list reads the Windows orca.exe, aimed at this distro, then sticks to it", async () => {
  const r = reader({ answers: { orca: [refused], [WIN]: [limits(13, 18, HERE)] } })
  assert.deepEqual(await r.read(), { session: 13, weekly: 18 })
  assert.deepEqual(await r.read(), { session: 13, weekly: 18 })
  assert.deepEqual(r.calls, ['orca', WIN, WIN])
  assert.equal(r.locates, 1)
  assert.equal(r.said.length, 1)
  assert.match(r.said[0], /\/mnt\/c\/o\/orca\.exe/)
})

test('numbers Windows Orca aims at another runtime or distro are not ours, said once', async () => {
  for (const [target, named] of [[{ runtime: 'host' }, 'host'], [{ runtime: 'wsl', wslDistro: 'Debian' }, 'Debian'], [undefined, 'no runtime']]) {
    const r = reader({ answers: { orca: [refused], [WIN]: [limits(13, 18, target)] } })
    assert.deepEqual(await r.read(), { session: null, weekly: null })
    assert.deepEqual(await r.read(), { session: null, weekly: null })
    assert.deepEqual(r.said, [`usage: Windows Orca gives it for ${named}, not Ubuntu: sending none`])
  }
})

test("a WSL target without a distro, which Orca reads in Windows' default one, is taken as this distro", async () => {
  for (const claudeTarget of [{ runtime: 'wsl', wslDistro: null }, { runtime: 'wsl' }]) {
    const r = reader({ answers: { orca: [refused], [WIN]: [limits(13, 18, claudeTarget)] } })
    assert.deepEqual(await r.read(), { session: 13, weekly: 18 })
  }
})

test('outside WSL a failure stays one, said once until usage comes back', async () => {
  const boom = new Error('Command failed: orca account list --json\nboom\n')
  const r = reader({ outsideWsl: true, answers: { orca: [boom, boom, limits(1, 2), boom] } })
  assert.equal(await r.read(), undefined)
  assert.equal(await r.read(), undefined)
  assert.deepEqual(await r.read(), { session: 1, weekly: 2 })
  assert.equal(await r.read(), undefined)
  assert.deepEqual(r.said, Array(2).fill('usage failed: Command failed: orca account list --json: boom'))
  assert.equal(r.locates, 0)
})

test('no Windows orca.exe found: says once how to point at it, and looks again on the next read', async () => {
  const r = reader({ answers: { orca: [refused] }, located: [null] })
  assert.equal(await r.read(), undefined)
  assert.equal(await r.read(), undefined)
  assert.equal(r.locates, 2)
  assert.deepEqual(r.said, ['usage failed: Command failed: orca account list --json, and no Windows orca.exe was found: set ORCA_USAGE_CLI to its path'])
})

test('a Windows orca.exe that fails is dropped: the next read tries both again', async () => {
  const r = reader({ answers: { orca: [refused], [WIN]: [limits(13, 18, HERE), new Error('gone'), limits(14, 18, HERE)] } })
  assert.deepEqual(await r.read(), { session: 13, weekly: 18 })
  assert.equal(await r.read(), undefined)
  assert.deepEqual(await r.read(), { session: 14, weekly: 18 })
  assert.deepEqual(r.calls, ['orca', WIN, WIN, 'orca', WIN])
  assert.equal(r.locates, 2)
  assert.deepEqual(r.said, [`usage: from Windows Orca, ${WIN}`, 'usage failed: gone', `usage: from Windows Orca, ${WIN}`])
})

test("numbers for another runtime don't stick to Windows: the next read asks orca here again, without looking for orca.exe again", async () => {
  const r = reader({ answers: { orca: [refused, limits(40, 7)], [WIN]: [limits(13, 18, { runtime: 'host' })] } })
  assert.deepEqual(await r.read(), { session: null, weekly: null })
  assert.deepEqual(await r.read(), { session: 40, weekly: 7 })
  assert.deepEqual(r.calls, ['orca', WIN, 'orca'])
  assert.equal(r.locates, 1)
})

test('once Windows Orca aims its usage away from this distro, the bridge sends none and asks orca here again', async () => {
  const r = reader({ answers: { orca: [refused], [WIN]: [limits(13, 18, HERE), limits(13, 18, { runtime: 'host' })] } })
  assert.deepEqual(await r.read(), { session: 13, weekly: 18 })
  assert.deepEqual(await r.read(), { session: null, weekly: null })
  assert.deepEqual(await r.read(), { session: null, weekly: null })
  assert.deepEqual(r.calls, ['orca', WIN, WIN, 'orca', WIN])
  assert.equal(r.locates, 1)
  assert.deepEqual(r.said, [`usage: from Windows Orca, ${WIN}`, 'usage: Windows Orca gives it for host, not Ubuntu: sending none'])
})

function windows(folders, { onPath = true } = {}) {
  const r = { calls: [], command: '' }
  r.run = async (file, args) => {
    if (POWERSHELL.includes(file)) {
      r.calls.push(file)
      r.command = args.at(-1)
      if (file === 'powershell.exe' && !onPath) throw new Error('spawn powershell.exe ENOENT')
      if (folders instanceof Error) throw folders
      return folders.map((f) => `${f}\r\n`).join('')
    }
    assert.equal(file, 'wslpath')
    r.calls.push(args[1])
    return `/mnt/${args[1][0].toLowerCase()}/${args[1].slice(3).replaceAll('\\', '/')}\n`
  }
  return r
}
const RUNNING = 'D:\\Apps\\Orca'
const INSTALLED = 'C:\\Users\\Hélène\\AppData\\Local\\Programs\\orca'

test('ORCA_USAGE_CLI is used as is, without looking for Orca', async () => {
  const w = windows([RUNNING])
  assert.equal(await findWindowsCli({ run: w.run, exists: () => false, override: '/x/orca.exe' }), '/x/orca.exe')
  assert.deepEqual(w.calls, [])
})

test("Orca's Windows CLI is the one in the running Orca's folder, else in its default install folder, accents and all", async () => {
  const running = windows([RUNNING, INSTALLED])
  const beside = '/mnt/d/Apps/Orca/resources/bin/orca.exe'
  assert.equal(await findWindowsCli({ run: running.run, exists: (p) => p === beside }), beside)
  assert.deepEqual(running.calls, ['powershell.exe', 'D:\\Apps\\Orca\\resources\\bin\\orca.exe'])
  assert.match(running.command, /OutputEncoding = \[Text\.Encoding\]::UTF8/)

  const installed = windows([RUNNING, INSTALLED])
  const there = '/mnt/c/Users/Hélène/AppData/Local/Programs/orca/resources/bin/orca.exe'
  assert.equal(await findWindowsCli({ run: installed.run, exists: (p) => p === there }), there)
  assert.equal(installed.calls.at(-1), 'C:\\Users\\Hélène\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe')
})

test('no PowerShell, or no orca.exe where it points, gives null', async () => {
  const none = windows(new Error('powershell.exe: not found'))
  assert.equal(await findWindowsCli({ run: none.run, exists: () => true }), null)
  assert.deepEqual(none.calls, POWERSHELL)
  assert.equal(await findWindowsCli({ run: windows([RUNNING, INSTALLED]).run, exists: () => false }), null)
})

test("with Windows left off WSL's PATH, PowerShell runs by its full path", async () => {
  const w = windows([INSTALLED], { onPath: false })
  const there = '/mnt/c/Users/Hélène/AppData/Local/Programs/orca/resources/bin/orca.exe'
  assert.equal(await findWindowsCli({ run: w.run, exists: (p) => p === there }), there)
  assert.deepEqual(w.calls.slice(0, 2), POWERSHELL)
})
