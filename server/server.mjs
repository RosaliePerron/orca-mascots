// Orca Mascots server: Orca plugins POST their agents' moods, dashboards follow them over SSE.
// Node stdlib only:  PORT=8787 TOKEN=secret node server/server.mjs
import { timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHILL_AFTER } from './public/floor.js'

const PORT = Number(process.env.PORT ?? 8787)
const TOKEN = process.env.TOKEN ?? ''
// First-seen order, so colours survive restarts; kept out of the plugin folder so it never changes the plugin.
const SEEN_FILE = process.env.STATE_FILE || join(homedir(), '.orca-mascots-instances.json')
const STALE_MS = 65_000 // plugins report every 20 s
const MAX_BODY = 256 * 1024
const PUBLIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/critter.js': ['critter.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/sky.js': ['sky.js', 'text/javascript'],
  '/floor.js': ['floor.js', 'text/javascript'],
  '/legacy.js': ['legacy.js', 'text/javascript'], // built by the Dockerfile, see legacy/entry.js; absent otherwise
}
// Where the office is: its windows show this city's time of day and weather.
const PLACE = { name: 'Québec', lat: 46.8139, lon: -71.208, tz: 'America/Toronto' }
const WEATHER_URL = `https://api.open-meteo.com/v1/forecast?latitude=${PLACE.lat}&longitude=${PLACE.lon}&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m`
const WEATHER_EVERY = 10 * 60_000
// The mascot mod's vocabulary; anything else is dropped.
const ACTIVITIES = new Set(['working', 'waiting', 'thinking', 'consulting'])
const BLIPS = new Set(['typing', 'happy', 'oops'])

let seen = []
try {
  seen = JSON.parse(readFileSync(SEEN_FILE, 'utf8'))
} catch {}
const instances = new Map()
const streams = new Set()
let weather = null // Open-Meteo's latest; the page lights the room by the sun alone until it comes
let sentState = ''

// Golden-angle hues: every instance gets a colour far from the ones before it, without a palette to run out of.
// Commas, not spaces: Chrome before 65 (TVs) drops `hsl(158 80% 62%)` and draws every dev the same.
export const colorOf = (index) => `hsl(${Math.round((20 + index * 137.508) % 360)}, 80%, 62%)`

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
const mood = (m) => ({
  activity: ACTIVITIES.has(m?.activity) ? m.activity : 'working',
  blip: BLIPS.has(m?.blip) ? m.blip : null,
  seq: Number.isSafeInteger(m?.seq) ? m.seq : 0,
})
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : [])
// A whole percent, or null (an older plugin, or no `orca` CLI on the dev's PATH).
const pct = (v) => (Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null)
// Most of the 5-hour session used first; unknown after every percent, then by name.
export const byUsage = (a, b) => (b.session ?? -1) - (a.session ?? -1) || a.name.localeCompare(b.name)

// Reports come from other machines: rebuild them from known fields only, with every string capped.
export function clean(r) {
  if (typeof r?.instanceId !== 'string' || !/^[\w-]{1,64}$/.test(r.instanceId)) return null
  return {
    id: r.instanceId,
    name: text(r.name, 40).trim() || 'dev',
    session: pct(r.session),
    weekly: pct(r.weekly),
    agents: list(r.agents, 50)
      .map((a) => ({
        key: text(a?.key, 100),
        label: text(a?.label, 100),
        isWorking: a?.isWorking === true,
        ...mood(a),
        helpers: list(a?.helpers, 20)
          .map((h) => ({ id: text(h?.id, 100), isDone: h?.isDone === true, ...mood(h) }))
          .filter((h) => h.id),
      }))
      .filter((a) => a.key),
  }
}

// One dev, one chip: a dev reporting from several Orcas (the plugin on Windows and the bridge in WSL,
// or two machines) shows once, with the first-seen instance's id and colour, every agent and the
// highest usage reported (likely one Claude account seen twice, so not added up). `list` comes in first-seen order.
// ponytail: agent keys are Orca terminal and pane ids, unique enough across one dev's Orcas
export function mergeByName(list) {
  const devs = new Map()
  for (const i of list) {
    const dev = devs.get(i.name)
    if (!dev) {
      devs.set(i.name, { ...i, agents: [...i.agents] })
      continue
    }
    dev.agents.push(...i.agents)
    for (const k of ['session', 'weekly']) if (i[k] !== null) dev[k] = Math.max(dev[k] ?? 0, i[k])
  }
  return [...devs.values()]
}

// When each agent last stopped working (restSince, null while it works) and when its stretch of work
// began (busySince): a stretch carries on through pauses shorter than a chill-room break. Waiting on
// its dev is a pause. Stamped here, not on the page, so opening the page doesn't restart the clocks;
// the page picks rooms from them (floor.js's roomFor).
// ponytail: server clock vs the viewer's; a server restart starts every clock over
export function stamp(agents, before, now) {
  const was = new Map(before?.map((a) => [a.key, a]))
  for (const a of agents) {
    const p = was.get(a.key)
    if (a.isWorking && a.activity !== 'waiting') {
      a.restSince = null
      a.busySince = p?.busySince != null && (p.restSince == null || now - p.restSince < CHILL_AFTER) ? p.busySince : now
    } else {
      a.restSince = p?.restSince ?? now
      a.busySince = p?.busySince ?? null
    }
  }
  return agents
}

const state = () =>
  JSON.stringify({
    place: PLACE,
    weather,
    instances: mergeByName([...instances.values()].sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)))
      .sort(byUsage)
      .map(({ seenAt, ...i }) => i),
  })

async function refreshWeather() {
  try {
    const res = await fetch(WEATHER_URL, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const c = (await res.json()).current
    weather = { code: c.weather_code, cloud: c.cloud_cover, temp: c.temperature_2m, wind: c.wind_speed_10m }
    broadcast()
  } catch (e) {
    console.warn(`weather: ${e.message}; keeping the last one`)
  }
}

function broadcast() {
  const now = state()
  if (now === sentState) return
  sentState = now
  for (const res of streams) res.write(`data: ${now}\n\n`)
}

const authorized = (req) => {
  if (!TOKEN) return true
  const got = Buffer.from(req.headers.authorization ?? '')
  const want = Buffer.from(`Bearer ${TOKEN}`)
  return got.length === want.length && timingSafeEqual(got, want)
}

async function report(req, res) {
  if (!authorized(req)) return res.writeHead(401).end()
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) return res.writeHead(413).end()
    chunks.push(chunk)
  }
  let r
  try {
    r = clean(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } catch {}
  if (!r) return res.writeHead(400).end()
  if (!seen.includes(r.id)) {
    seen.push(r.id)
    try {
      writeFileSync(SEEN_FILE, JSON.stringify(seen))
    } catch (e) {
      console.warn(`can't save ${SEEN_FILE}: ${e.message}`)
    }
  }
  stamp(r.agents, instances.get(r.id)?.agents, Date.now())
  instances.set(r.id, { ...r, color: colorOf(seen.indexOf(r.id)), seenAt: Date.now() })
  broadcast()
  res.writeHead(204).end()
}

function stream(req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
  res.write(`data: ${state()}\n\n`)
  streams.add(res)
  req.on('close', () => streams.delete(res))
}

const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname
  if (req.method === 'POST' && path === '/api/report') return void report(req, res).catch(() => res.destroy())
  if (req.method === 'GET' && path === '/api/stream') return stream(req, res)
  const file = req.method === 'GET' && PUBLIC[path]
  const at = file && new URL(`./public/${file[0]}`, import.meta.url)
  if (!at || !existsSync(at)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': file[1] }).end(readFileSync(at))
})

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  setInterval(() => {
    for (const [id, i] of instances) if (Date.now() - i.seenAt > STALE_MS) instances.delete(id)
    broadcast()
  }, 5000)
  setInterval(() => {
    for (const res of streams) res.write(': ping\n\n')
  }, 25_000)
  void refreshWeather()
  setInterval(refreshWeather, WEATHER_EVERY)
  process.on('SIGTERM', () => process.exit()) // ponytail: as PID 1 in Docker, Node ignores SIGTERM otherwise; state is saved synchronously, nothing to flush
  server.listen(PORT, () => console.log(`Orca Mascots on http://localhost:${PORT}${TOKEN ? '' : ' (no TOKEN: anyone can report)'}`))
}
