// For agents an Orca plugin can't see, such as those in a WSL runtime when Orca's desktop app runs on
// Windows: reads them from the `orca` CLI where they run and reports them the way the plugin does.
// Node stdlib only:  SERVER_URL=http://mascots.internal:8787 TOKEN=secret NAME=you node bridge/bridge.mjs
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const POLL = 3000 // ms; `orca agent list` takes about half a second
const HEARTBEAT = 20_000 // as the plugin: the server forgets an instance after 3 missed beats

// Orca keeps a pane's agent listed until the pane closes, days later for a forgotten worktree.
export const isActive = (row, now, idleMs) => row.state !== 'done' || now - (row.updatedAt ?? 0) < idleMs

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
    const label = shareTitles ? `${r.workspace} · ${r.title ?? r.agent ?? 'agent'}` : (r.agent ?? 'agent')
    const known = agents.get(r.paneKey)
    if (known) known.label = label
    else agents.set(r.paneKey, fresh(label))
    applyState(agents.get(r.paneKey), r.state, react && !!known)
  }
  for (const key of agents.keys()) if (!seen.has(key)) agents.delete(key)
  return JSON.stringify([...agents]) !== before
}

export const toReport = (instanceId, name, agents) => ({
  instanceId,
  name,
  tokens: null, // ponytail: the CLI gives no token counts; the plugin's own instance still sends them
  agents: [...agents].map(([key, a]) => ({ key, ...a, helpers: [] })),
})

const listAgents = (orca) =>
  new Promise((resolve, reject) =>
    execFile(orca, ['agent', 'list', '--json'], { timeout: 10_000, maxBuffer: 16 << 20 }, (err, out) => {
      if (err) return reject(err)
      try {
        resolve(JSON.parse(out).result.agents)
      } catch (e) {
        reject(e)
      }
    }),
  )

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
  const idleMs = Number(process.env.IDLE_MINUTES ?? 30) * 60_000
  const orca = process.env.ORCA_CLI || 'orca'
  const instanceId = instanceIdFrom(process.env.STATE_FILE || join(homedir(), '.orca-mascots-bridge.json'))

  const agents = new Map()
  let first = true
  let sentAt = 0
  let shown = ''
  const say = (line) => line !== shown && console.log((shown = line))

  const tick = async () => {
    try {
      const rows = (await listAgents(orca)).filter((r) => isActive(r, Date.now(), idleMs))
      const changed = reconcile(agents, rows, shareTitles, !first)
      first = false
      if (!changed && Date.now() - sentAt < HEARTBEAT) return
    } catch (e) {
      return say(`orca agent list failed: ${e.message}`)
    }
    try {
      const res = await fetch(`${url}/api/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
        body: JSON.stringify(toReport(instanceId, name, agents)),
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
