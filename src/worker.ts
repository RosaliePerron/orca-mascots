// Follows this Orca's agents and sends each one's mood to the Orca Mascots server, which draws them.
// The mood is the Claude mascot mod's (mascot/types): an activity, a short reaction (blip) whose seq
// bump tells the mascot it just happened, and whether a turn is running. Subagents are helpers.
import type { OrcaWorkerApi } from 'orca/worker'

type Activity = 'working' | 'waiting'
type Blip = 'happy' | 'oops'
type State = 'working' | 'blocked' | 'waiting' | 'done'
type Helper = { activity: Activity; blip: Blip | null; seq: number; isDone: boolean }
type Agent = {
  label: string
  isWorking: boolean
  activity: Activity
  blip: Blip | null
  seq: number
  helpers: Record<string, Helper>
}

const HEARTBEAT = 20_000 // the server forgets an instance after 3 missed beats
const PUSH_AFTER = 150 // ms; a burst of tool calls goes out as one report
const HELPER_REACTS = 1600 // ms a finished subagent's mascot celebrates before it leaves (as in the mod)
const SUBAGENT_TOOLS = new Set(['Agent', 'Task'])
const BAD_ENDS = new Set(['failure', 'cancellation', 'interruption'])
const TOKENS_EVERY = 60_000 // listSessions scans session history, so slower than the heartbeat
const CHAT_IDLE = 30 * 60_000 // Orca lists every chat a workspace ever had; idle longer than this, it leaves (as the bridge)

const agents = new Map<string, Agent>() // by terminal id, or `chat:<session id>` for Orca's native chats
let pushTimer: ReturnType<typeof setTimeout> | undefined
let beat: ReturnType<typeof setInterval> | undefined
let tokenBeat: ReturnType<typeof setInterval> | undefined
let tokens: number | null = null // used today, from Orca's Agent Session History; null until read
let shownStatus = ''

const fresh = (label: string): Agent => ({ label, isWorking: false, activity: 'working', blip: null, seq: 0, helpers: {} })

// Orca's native chats have no terminal: they go by their agent session instead.
export const keyOf = (a: { terminalId?: string | null; sessionId?: string | null }) =>
  a.terminalId || (a.sessionId ? `chat:${a.sessionId}` : undefined)

// A terminal agent shows until its pane closes; a chat never closes, so only while it's busy or recent.
export function isShown(a: { terminalId?: string | null; state: State; stateStartedAt?: number }, now: number) {
  return !!a.terminalId || a.state !== 'done' || now - (a.stateStartedAt ?? 0) < CHAT_IDLE
}

// Orca's status, as the mod's mood: blocked (a permission prompt) and waiting (a question) are the
// mascot's "waiting on you"; done ends the turn, happily unless it failed or was cut short.
// `react` is false when catching up on a state we missed, so nothing celebrates late.
export function applyState(a: Agent, state: State, outcome: string | undefined, react: boolean) {
  if (state === 'done') {
    if (a.isWorking && react) {
      a.blip = BAD_ENDS.has(outcome ?? '') ? 'oops' : 'happy'
      a.seq++
    }
    a.isWorking = false
    a.activity = 'working'
    // A turn cut short mid-subagent never reports the Agent call ending; its helpers go with the turn.
    a.helpers = {}
    return
  }
  a.isWorking = true
  a.activity = state === 'working' ? 'working' : 'waiting'
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  const call = orca.host.call.bind(orca.host) as (m: string, p?: unknown) => Promise<any>

  const settings = async () => {
    const s = await orca.settings.get()
    const env = (globalThis as any).process?.env ?? {}
    return {
      url: String(s.serverUrl ?? '').trim().replace(/\/+$/, ''),
      token: String(s.token ?? ''),
      name: String(s.name ?? '').trim() || env.USER || env.USERNAME || 'dev',
      shareTitles: s.shareTitles === true,
    }
  }

  let instanceId = (await orca.storage.get('instanceId')) as string | null
  if (!instanceId) {
    instanceId = crypto.randomUUID()
    await orca.storage.set('instanceId', instanceId)
  }

  const status = (tone: 'success' | 'warning' | 'danger', text: string, tooltip: string) => {
    const key = tone + text + tooltip
    if (key === shownStatus) return
    shownStatus = key
    call('statusBar.update', { id: 'mascots', tone, text, tooltip }).catch(() => undefined)
  }

  const push = async () => {
    const s = await settings()
    if (!s.url) return status('warning', 'Mascots: off', 'Set the dashboard server URL in Settings > Orca Mascots')
    const report = {
      instanceId,
      name: s.name,
      tokens,
      agents: [...agents].map(([key, a]) => ({
        key,
        label: a.label,
        isWorking: a.isWorking,
        activity: a.activity,
        blip: a.blip,
        seq: a.seq,
        helpers: Object.entries(a.helpers).map(([id, h]) => ({ id, ...h })),
      })),
    }
    try {
      const res = await fetch(`${s.url}/api/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(s.token && { authorization: `Bearer ${s.token}` }) },
        body: JSON.stringify(report),
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      status('success', `Mascots: ${agents.size}`, `Sending to ${s.url} as ${s.name}`)
    } catch (e) {
      status('danger', 'Mascots: offline', `Can't reach ${s.url}: ${(e as Error).message}`)
    }
  }
  const changed = () => {
    clearTimeout(pushTimer)
    pushTimer = setTimeout(() => void push(), PUSH_AFTER)
  }

  // Catches up with Orca: adds agents we haven't seen and drops closed ones. A known agent's state is
  // corrected only once it has held for a heartbeat (a missed or terminal-less event), never sooner,
  // so it can't eat a reaction whose event is still on its way; corrections never react.
  const reconcile = async () => {
    const { shareTitles } = await settings()
    const { workspaces } = await call('workspace.list', { includeStatus: true })
    // A workspace with a chat in it can have no terminal: also keep the busy and recently active ones.
    const now = Date.now()
    const open = workspaces.filter(
      (w: any) =>
        !w.status || w.status.terminalCount > 0 || w.status.state !== 'inactive' || now - w.status.lastActivityAt < CHAT_IDLE,
    )
    const rows = await Promise.all(
      open.map((w: any) =>
        call('agents.list', { workspaceId: w.id }).then(
          (r) => r.agents.map((a: any) => ({ a, w })),
          () => [],
        ),
      ),
    )
    const seen = new Set<string>()
    for (const { a, w } of rows.flat()) {
      const key = keyOf(a) // ponytail: a chat Orca recorded no session for (old ones) is skipped
      if (!key || !isShown(a, now)) continue
      seen.add(key)
      const label = shareTitles ? `${w.name} · ${a.title ?? a.agent ?? 'agent'}` : (a.agent ?? 'agent')
      const known = agents.get(key)
      if (known) {
        known.label = label
        if (now - (a.stateStartedAt ?? 0) > HEARTBEAT) applyState(known, a.state, undefined, false)
        continue
      }
      const added = fresh(label)
      applyState(added, a.state, undefined, false)
      agents.set(key, added)
    }
    for (const key of agents.keys()) if (!seen.has(key)) agents.delete(key)
  }
  // Only the sum leaves this computer, never a session's title or id.
  // ponytail: a session active today counts whole, its earlier days too; the 200 newest only (Orca's cap)
  const countTokens = async () => {
    try {
      const since = new Date().setHours(0, 0, 0, 0)
      const { sessions } = await call('agent.listSessions', { limit: 200 })
      tokens = sessions.reduce((n: number, x: any) => (x.updatedAt >= since ? n + x.totalTokens : n), 0)
    } catch (e) {
      orca.log(`tokens: ${(e as Error).message}`) // e.g. an Orca without host API 1.9: keeps the last count
    }
  }
  const recount = () => countTokens().then(changed)

  const catchUp = () => reconcile().catch((e) => orca.log(`reconcile: ${e?.message ?? e}`)).then(changed)

  orca.events.on('agent.status.changed', (p) => {
    const key = keyOf(p)
    if (!key) return // ponytail: panes Orca names neither a terminal nor a session for are skipped
    const a = agents.get(key)
    if (!a) return void catchUp() // a new agent: reconcile names it
    applyState(a, p.state, p.mainAgent?.outcome, true)
    changed()
  })

  // These sit in the path of every tool call (Claude Code waits on them): state only, no I/O, no await.
  // Status events own isWorking and activity; the hooks only add AskUserQuestion and the subagents.
  // Orca runs neither for its native chats, so a chat shows no subagents.
  orca.hooks.on('agent.tool.before', (e) => {
    const a = e.terminalId ? agents.get(e.terminalId) : undefined
    if (!a) return
    if (e.tool === 'AskUserQuestion') a.activity = 'waiting'
    if (SUBAGENT_TOOLS.has(e.tool)) {
      a.helpers[e.callId ?? `h${Date.now()}`] = { activity: 'working', blip: null, seq: 0, isDone: false }
    }
    changed()
  })
  orca.hooks.on('agent.tool.after', (e) => {
    const a = e.terminalId ? agents.get(e.terminalId) : undefined
    if (!a) return
    if (e.tool === 'AskUserQuestion') a.activity = 'working'
    if (SUBAGENT_TOOLS.has(e.tool)) {
      // ponytail: without a callId, the oldest running subagent is taken to be the one that ended
      const id = e.callId && a.helpers[e.callId] ? e.callId : Object.keys(a.helpers).find((k) => !a.helpers[k]!.isDone)
      const h = id ? a.helpers[id] : undefined
      if (id && h) {
        Object.assign(h, { isDone: true, blip: 'happy', seq: h.seq + 1 })
        setTimeout(() => {
          delete a.helpers[id]
          changed()
        }, HELPER_REACTS)
      }
    }
    changed()
  })

  orca.settings.onDidChange(() => void catchUp())
  status('warning', 'Mascots', 'Connecting…')
  await catchUp()
  beat = setInterval(() => void catchUp(), HEARTBEAT)
  void recount()
  tokenBeat = setInterval(() => void recount(), TOKENS_EVERY)
}

export function deactivate() {
  clearInterval(beat)
  clearInterval(tokenBeat)
  tokens = null
  clearTimeout(pushTimer)
  agents.clear()
  shownStatus = ''
}
