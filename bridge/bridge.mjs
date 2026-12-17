// For agents an Orca plugin can't see, such as those in a WSL runtime when Orca's desktop app runs on
// Windows: reads them from the `orca` CLI where they run and reports them the way the plugin does.
// Node stdlib only:  SERVER_URL=http://mascots.internal:8787 TOKEN=secret NAME=you node bridge/bridge.mjs
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const POLL = 3000 // ms; each `orca` call takes about half a second
const HEARTBEAT = 20_000 // as the plugin: the server forgets an instance after 3 missed beats
const USAGE_EVERY = 60_000 // as the plugin

// Orca lists an agent after its terminal closes, and in worktrees greyed out in its sidebar (`inactive`)
// or left open for days. The office shows agents in live terminals (pane key `tabId:leafId`) of the
// open worktrees used within the window, idle ones included, and any agent working or waiting on you.
export const livePanes = (terminals) => new Set(terminals.filter((t) => t.connected).map((t) => `${t.tabId}:${t.leafId}`))
export const shownWorktrees = (worktrees, now, windowMs) =>
  new Set(
    worktrees
      .filter((w) => w.status !== 'inactive' && now - (w.lastActivityAt ?? 0) < windowMs)
      .map((w) => w.worktreeId),
  )
export const isShown = (row, shown, live) =>
  (row.kind !== 'terminal' || live.has(row.paneKey)) && (row.state !== 'done' || shown.has(row.worktreeId))

const fresh = (label) => ({ label, isWorking: false, activity: 'working', blip: null, seq: 0, helpers: {} })

// The plugin's applyState, without a turn's outcome: the CLI doesn't give one, so every turn ends happy.
export function applyState(a, state, react) {
  if (state === 'done') {
    if (a.isWorking && react) {
      a.blip = 'happy'
      a.seq++
    }
    a.isWorking = false
    a.activity = 'working'
    return
  }
  a.isWorking = true
  a.activity = state === 'working' ? 'working' : 'waiting'
}

// Folds one `orca agent list` into the agents we follow, by pane: new ones join without reacting,
// closed ones leave. Returns whether anything the dashboard draws changed.
export function reconcile(agents, rows, shareTitles, react = true) {
  const before = JSON.stringify([...agents])
  const seen = new Set()
  for (const r of rows) {
    if (!r.paneKey) continue
    seen.add(r.paneKey)
    const label = (shareTitles && r.title) || r.agent || 'agent'
    const known = agents.get(r.paneKey)
    if (known) known.label = label
    else agents.set(r.paneKey, fresh(label))
    applyState(agents.get(r.paneKey), r.state, react && !!known)
  }
  for (const key of agents.keys()) if (!seen.has(key)) agents.delete(key)
  return JSON.stringify([...agents]) !== before
}

// The plugin's usageOf: % of the Claude plan's 5-hour session and week, nothing else from the account.
const pct = (w) => (Number.isFinite(w?.usedPercent) ? Math.round(w.usedPercent) : null)
export const usageOf = (rateLimits) => ({ session: pct(rateLimits?.claude?.session), weekly: pct(rateLimits?.claude?.weekly) })

export const toReport = (instanceId, name, agents, usage = { session: null, weekly: null }) => ({
  instanceId,
  name,
  ...usage,
  agents: [...agents].map(([key, a]) => ({ key, ...a, helpers: [] })),
})

// Orca's CLI in WSL refuses `orca account list`, so there the usage comes from its Windows orca.exe.
export function usageReader({ orcaJson, orca, distro, locate, say }) {
  let windowsCli = null
  let onWindows = false
  let said = ''
  const note = (line) => {
    line = line.trim().replace(/\s*\n\s*/g, ': ') // execFile's messages end in a newline, stderr after another
    line !== said && say((said = line))
  }
  return async () => {
    try {
      let refused
      if (!onWindows) {
        try {
          const usage = usageOf((await orcaJson(orca, ['account', 'list'])).rateLimits)
          said = ''
          return usage
        } catch (e) {
          if (!distro) throw e
          refused = e
        }
      }
      const cli = (windowsCli ??= await locate())
      if (!cli) throw new Error(`${refused.message.trim()}, and no Windows orca.exe was found: set ORCA_USAGE_CLI to its path`)
      const { rateLimits } = await orcaJson(cli, ['account', 'list'])
      const target = rateLimits?.claudeTarget
      // ponytail: a WSL target without a distro is Windows' default one, taken here as this distro
      onWindows = target?.runtime === 'wsl' && (!target.wslDistro || target.wslDistro === distro)
      if (onWindows) {
        note(`usage: from Windows Orca, ${cli}`)
        return usageOf(rateLimits)
      }
      note(`usage: Windows Orca gives it for ${target?.wslDistro ?? target?.runtime ?? 'no runtime'}, not ${distro}: sending none`)
      return { session: null, weekly: null }
    } catch (e) {
      windowsCli = null
      onWindows = false
      note(`usage failed: ${e.message}`)
    }
  }
}

// Each running Orca's folder, its terminal daemon's too, which has no CLI.
// The default install folder covers an Orca run as administrator. UTF-8, or accented user folders come back mangled.
const ORCA_FOLDERS = [
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  'Get-Process Orca -ErrorAction SilentlyContinue | Where-Object Path | ForEach-Object { Split-Path $_.Path } | Select-Object -Unique',
  "Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\\orca'",
].join('; ')
// ponytail: the full path, for a WSL with `appendWindowsPath = false`, assumes Windows on C: mounted at /mnt/c
export const POWERSHELL = ['powershell.exe', '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe']

export async function findWindowsCli({ run, exists, override }) {
  if (override) return override
  const ask = (file, args) => run(file, args).then((out) => out.trim(), () => '')
  let folders = ''
  for (const powershell of POWERSHELL) folders ||= await ask(powershell, ['-NoProfile', '-NonInteractive', '-Command', ORCA_FOLDERS])
  for (const folder of folders.split(/\s*\n\s*/)) {
    const path = folder && (await ask('wslpath', ['-u', `${folder}\\resources\\bin\\orca.exe`]))
    if (path && exists(path)) return path
  }
  return null
}

const run = (file, args) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 10_000, maxBuffer: 16 << 20 }, (err, out) => (err ? reject(err) : resolve(out))),
  )
const orcaJson = (orca, args) => run(orca, [...args, '--json']).then((out) => JSON.parse(out).result)

function instanceIdFrom(file) {
  try {
    const { instanceId } = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof instanceId === 'string') return instanceId
  } catch {}
  const instanceId = randomUUID()
  writeFileSync(file, JSON.stringify({ instanceId }))
  return instanceId
}

async function main() {
  const url = String(process.env.SERVER_URL ?? '').trim().replace(/\/+$/, '')
  if (!url) {
    console.error('Set SERVER_URL, e.g. SERVER_URL=http://mascots.internal:8787 TOKEN=secret NAME=you node bridge/bridge.mjs')
    process.exit(1)
  }
  const token = process.env.TOKEN ?? ''
  const name = String(process.env.NAME ?? '').trim() || process.env.USER || 'dev'
  const shareTitles = process.env.SHARE_TITLES === '1'
  const windowMs = Number(process.env.ACTIVE_HOURS ?? 24) * 3_600_000
  const orca = process.env.ORCA_CLI || 'orca'
  const instanceId = instanceIdFrom(process.env.STATE_FILE || join(homedir(), '.orca-mascots-bridge.json'))

  const agents = new Map()
  let usage = { session: null, weekly: null }
  let usageAt = 0
  let first = true
  let sentAt = 0
  let shown = ''
  const say = (line) => line !== shown && console.log((shown = line))
  const readUsage = usageReader({
    orcaJson,
    orca,
    distro: process.env.WSL_DISTRO_NAME,
    locate: () => findWindowsCli({ run, exists: existsSync, override: process.env.ORCA_USAGE_CLI }),
    say,
  })

  const tick = async () => {
    // Off the agents' 3-second path, and a failure keeps the last one: it goes out with the next report.
    if (Date.now() - usageAt > USAGE_EVERY) {
      usageAt = Date.now()
      readUsage().then((read) => read && (usage = read))
    }
    try {
      const [{ agents: all }, { worktrees }, { terminals }] = await Promise.all([
        orcaJson(orca, ['agent', 'list']),
        orcaJson(orca, ['worktree', 'ps', '--limit', '1000']),
        orcaJson(orca, ['terminal', 'list', '--limit', '1000']),
      ])
      const shown = shownWorktrees(worktrees, Date.now(), windowMs)
      const live = livePanes(terminals)
      const rows = all.filter((r) => isShown(r, shown, live))
      const changed = reconcile(agents, rows, shareTitles, !first)
      first = false
      if (!changed && Date.now() - sentAt < HEARTBEAT) return
    } catch (e) {
      return say(`orca failed: ${e.message}`)
    }
    try {
      const res = await fetch(`${url}/api/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
        body: JSON.stringify(toReport(instanceId, name, agents, usage)),
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      sentAt = Date.now()
      say(`Sending ${agents.size} agents to ${url} as ${name}`)
    } catch (e) {
      say(`Can't reach ${url}: ${e.message}`)
    }
  }

  const loop = async () => {
    await tick()
    setTimeout(loop, POLL)
  }
  process.on('SIGTERM', () => process.exit())
  await loop()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) void main()
