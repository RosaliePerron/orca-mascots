// The dashboard: one open-plan office that every connected Orca's agents share. Each agent has a
// desk somewhere on the floor, and is drawn in its Orca's colour. A desk's patch of floor is
// the mod's band above the prompt (register.tsx) seen from the side: the agent's mascot on the right,
// its subagents' mascots beside it toward the middle.
import { ROWS, TICK, draw, hits, initial, modeOf, poke, receive, sprite, step } from './critter.js'
import { EDGE, findSpot, REACH_DOWN } from './floor.js'
import { LABELS, lighting, sunElevation } from './sky.js'

const PW = 4 // CSS px per sim pixel across, and PH down: a sim pixel is a quarter of a terminal
const PH = 8 // cell, which is twice as tall as it is wide
const BAND = ROWS * 2 * PH // one mascot band, headroom included
const FEET = 7 * PH // where a standing mascot's feet are, from the top of its band
const WALL = 150 // the back wall's height; the floor runs from there to the bottom of the room
const FIRST = WALL + 40 // the furthest back a desk's mascot stands
const MIN_H = 560 // the room fills the window down to here at least
const SLOT = 46 // cells of floor a desk takes: the mascot's 32, plus room for a subagent
const MAIN_WIDTH = 32 // cells the main mascot wanders over (register.tsx)
const HELPER_MIN = 12 // the fewest cells a subagent's mascot gets; past that, more go undrawn
const LEAVES = 1000 // ms a mascot gets for its exit before it's dropped (register.tsx's HELPER_LEAVES)
const SAY_MS = 2600
const WALK = 4 // px a wandering mascot covers per tick across the floor (half that front to back)
// What makes the mod's critter component call receive(); anything else (a heartbeat) leaves it be.
const FIELDS = ['seq', 'isWorking', 'activity', 'drafting', 'position', 'isLeaving']

const LINES = {
  happy: ['Shipped it!', 'Done!', 'Nailed it.', 'Ready for review.', 'Another one done.'],
  oops: ['Oops.', 'Hmm, that broke.', 'Interrupted!', 'Well, that failed.'],
  waiting: ['Need your OK!', 'Got a question!', 'Waiting on you…'],
  start: ['On it!', 'Let me look.', 'Starting…'],
  idle: ['Coffee time.', 'Who took my stapler?', 'Inbox zero!', 'Stretch break.', 'Watering the plant.', 'Nice view today.', 'Meeting at 3?', 'Refilling the water.'],
}
const STATUS = { working: 'working', thinking: 'thinking', consulting: 'consulting', waiting: 'needs you', sleep: 'asleep', leaving: 'leaving' }

const DAY = {
  wall: '#f2e4c4', stripe: '#ead8b0', base: '#8a5a32', floor: '#c99a62', plank: '#b8884f', seam: '#a77a45',
  frame: '#fffaf0', sky: '#9fd4ff', cloud: '#ffffff', desk: '#8b5a2b', deskTop: '#a86d36', bezel: '#2b2f3a',
  pot: '#b5562f', leaf: '#3f8f4a', leaf2: '#5fb36a', metal: '#9aa3ad', metal2: '#7d8690', book: ['#c0392b', '#2c6fbb', '#e0a526', '#3f8f4a'],
  chair: '#2c4a8c', water: '#8fd3f4', board: '#fbfbf7', ink: '#2c6fbb', rug: '#2c3e73', rug2: '#3a4f8c',
}
const NIGHT = {
  ...DAY,
  wall: '#3a3247', stripe: '#352d41', base: '#211b2a', floor: '#4a3a30', plank: '#3f3128', seam: '#352920',
  frame: '#6b6280', sky: '#101a3a', cloud: '#e8e6ff', desk: '#4e3420', deskTop: '#5e3f26', pot: '#7d3b21', leaf: '#2c6635', leaf2: '#3f8048',
  metal: '#5d6570', metal2: '#4b525b', chair: '#1f3566', water: '#4c7f99', board: '#c9c7d6', rug: '#1c2546', rug2: '#24305a',
}

// The office's city and weather come from the server. Previews: ?at=2026-12-11T17:30-05:00 sets the
// clock, ?weather=75 (a WMO code, optionally ,cloud%) the weather.
const preview = new URLSearchParams(location.search)
const shift = preview.has('at') ? Date.parse(preview.get('at')) - Date.now() || 0 : 0
const forced = preview.get('weather')?.split(',').map(Number)
let place = { name: 'Québec', lat: 46.8139, lon: -71.208, tz: 'America/Toronto' }
let weather = null
let clockFormat = null

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
const css = (c) => `rgb(${c.join(',')})`
// The room's colours between night (0) and full daylight (1).
const tint = (t) => Object.fromEntries(Object.entries(DAY).map(([k, v]) => [k, typeof v === 'string' ? css(mix(rgb(NIGHT[k]), rgb(v), t)) : v]))
const SKY = { night: rgb('#0e1836'), dusk: rgb('#e98c6e'), day: rgb('#8ec9f5'), greyDay: rgb('#aab4be'), greyNight: rgb('#20242f') }

// What the windows and lights show right now: the sun's height over the city, its weather, its time.
function environment() {
  const now = Date.now() + shift
  const elevation = sunElevation(now, place.lat, place.lon)
  const w = forced ? { code: forced[0], cloud: forced[1] ?? (forced[0] >= 3 ? 100 : forced[0] * 30), temp: weather?.temp, wind: weather?.wind } : weather
  const L = lighting(elevation, w)
  if (clockFormat?.resolvedOptions().timeZone !== place.tz) {
    clockFormat = new Intl.DateTimeFormat('en-CA', { timeZone: place.tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
  }
  const parts = Object.fromEntries(clockFormat.formatToParts(now).map((x) => [x.type, x.value]))
  const hour = Number(parts.hour)
  const minute = Number(parts.minute)
  let sky = elevation < -8 ? SKY.night : elevation < 0 ? mix(SKY.night, SKY.dusk, (elevation + 8) / 8) : elevation < 10 ? mix(SKY.dusk, SKY.day, elevation / 10) : SKY.day
  sky = mix(sky, mix(SKY.greyNight, SKY.greyDay, L.sun), Math.max(L.cloud * 0.8, L.kind === 'clear' ? 0 : 0.85))
  const beat = Math.floor(performance.now() / TICK)
  return {
    L,
    elevation,
    hour,
    minute,
    sky: css(sky),
    wind: w?.wind,
    // ponytail: the sun's path across the windows follows the clock (6 to 18 h), not its true azimuth
    arc: Math.min(1, Math.max(0, ((hour + minute / 60 + (elevation > -3 ? 0 : 12)) % 24 - 6) / 12)), // the moon once the sun's gone
    flash: L.kind === 'storm' && beat % 83 < 2,
    beat,
    label: `${place.name} ${parts.hour}:${parts.minute}${w?.temp != null ? ` · ${Math.round(w.temp)} °C` : ''}${w ? ` · ${LABELS[w.code] ?? ''}` : ''}`,
  }
}

const room = document.getElementById('room')
const canvas = document.getElementById('office')
const ctx = canvas.getContext('2d')
const legend = document.getElementById('legend')
const empty = document.getElementById('empty')
const live = document.getElementById('live')
const skyLabel = document.getElementById('sky')
const devs = new Map() // by instance id
const agents = new Map() // by `${instance id}/${agent key}`
let fw = SLOT * 2 * PW // a desk's patch of floor, in px
let cols = SLOT // and in cells
let placedFor = 0 // the room width the desks were spread over; a new width spreads them again
let arrivals = 0

// register.tsx's crewRoom: subagents share what's left of the row, each up to the main mascot's room.
const crewRoom = (columns, count) => {
  const free = Math.max(0, columns - MAIN_WIDTH)
  const shown = Math.min(count, Math.floor(free / HELPER_MIN))
  return { shown, width: shown ? Math.min(MAIN_WIDTH, Math.floor(free / shown)) : 0 }
}

const el = (tag, cls) => Object.assign(document.createElement(tag), cls ? { className: cls } : {})
const any = (list) => list[Math.floor(Math.random() * list.length)]
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619), 2166136261) >>> 0

function mascot(props) {
  return { sim: initial(props), columns: MAIN_WIDTH, offset: 0, leaveAt: null, say: null, quipAt: 20_000 + Math.random() * 30_000 }
}

function setProps(m, props) {
  m.leaveAt = null
  const was = m.sim.props
  if (!FIELDS.some((f) => was[f] !== props[f])) return
  m.sim = receive(m.sim, props)
  const line = props.seq !== was.seq && props.blip ? LINES[props.blip] : props.isWorking && !was.isWorking ? LINES.start : null
  if (line) m.say = { text: any(line), until: m.sim.t + SAY_MS }
}

function leave(m, now) {
  if (m.leaveAt !== null) return
  setProps(m, { ...m.sim.props, isLeaving: true })
  m.leaveAt = now + LEAVES
}

function leaveDesk(a, now) {
  if (a.leaveAt) return
  a.leaveAt = now + LEAVES
  for (const m of [a.main, ...a.helpers.values()]) leave(m, now)
}

const moodOf = (a) => ({ activity: a.activity, blip: a.blip, seq: a.seq, drafting: false })

function apply(list) {
  const now = performance.now()
  const ids = new Set()
  for (const inst of list) {
    ids.add(inst.id)
    let dev = devs.get(inst.id)
    if (!dev) {
      dev = { chip: el('li', 'dev'), rank: el('span', 'rank'), name: document.createTextNode(''), tokens: el('b'), count: el('span') }
      dev.chip.append(dev.rank, dev.name, dev.tokens, dev.count)
      devs.set(inst.id, dev)
    }
    legend.append(dev.chip) // keeps the server's order: most tokens first
    dev.leaveAt = null
    dev.color = inst.color
    dev.chip.style.setProperty('--dev', inst.color)
    dev.rank.textContent = `${ids.size}.`
    dev.name.textContent = inst.name
    dev.tokens.textContent = inst.tokens == null ? '–' : compact.format(inst.tokens)
    dev.count.textContent = `· ${inst.agents.length}`
    dev.chip.title = `${inst.name}: ${inst.tokens == null ? 'tokens unknown (older plugin, or history access not approved)' : `${inst.tokens.toLocaleString('en')} tokens today`}, ${inst.agents.length} agent${inst.agents.length === 1 ? '' : 's'}`

    const keys = new Set()
    for (const a of inst.agents) {
      const id = `${inst.id}/${a.key}`
      keys.add(id)
      const props = { ...moodOf(a), isWorking: a.isWorking, position: 'right', isHelper: false, isLeaving: false }
      let desk = agents.get(id)
      if (!desk) {
        desk = { dev, order: arrivals++, pos: null, main: mascot(props), helpers: new Map(), decor: hash(id), tag: el('div', 'tag'), state: el('span', 'state'), who: el('span', 'who') }
        desk.tag.append(desk.state, desk.who)
        room.append(desk.tag)
        agents.set(id, desk)
      }
      desk.leaveAt = null
      desk.who.textContent = `${inst.name} · ${a.label}`
      desk.tag.style.setProperty('--dev', inst.color)
      setProps(desk.main, props)

      const helperIds = new Set()
      for (const h of a.helpers) {
        helperIds.add(h.id)
        const hp = { ...moodOf(h), isWorking: !h.isDone, position: 'center', isHelper: true, isLeaving: false }
        const m = desk.helpers.get(h.id)
        if (m) setProps(m, hp)
        else desk.helpers.set(h.id, mascot(hp))
      }
      for (const [hid, m] of desk.helpers) if (!helperIds.has(hid)) leave(m, now)
    }
    for (const [id, desk] of agents) if (desk.dev === dev && !keys.has(id)) leaveDesk(desk, now)
  }
  for (const [id, dev] of devs) {
    if (ids.has(id) || dev.leaveAt) continue
    for (const desk of agents.values()) if (desk.dev === dev) leaveDesk(desk, now)
    dev.leaveAt = now + LEAVES
  }
}

// Where each mascot of a desk stands: the mod's band, flush right on the desk's patch; returns the ones drawn.
function layout(desk) {
  const helpers = [...desk.helpers.values()]
  const crew = crewRoom(cols, helpers.length)
  // ponytail: subagents past what the patch has room for go undrawn until others finish (as in the mod)
  const shown = helpers.slice(0, crew.shown)
  desk.main.columns = Math.min(MAIN_WIDTH, cols)
  desk.main.offset = cols - desk.main.columns
  shown.forEach((m, i) => {
    m.columns = crew.width
    m.offset = desk.main.offset - (shown.length - i) * crew.width
  })
  return [...shown, desk.main]
}

canvas.addEventListener('pointerdown', (e) => {
  // Front rows first: they're drawn over the ones behind.
  const desks = [...agents.values()].filter((d) => d.pos).sort((a, b) => b.pos.feet - a.pos.feet)
  for (const desk of desks) {
    const { feet, x } = desk.pos
    const top = feet - FEET
    if (e.offsetY < top || e.offsetY >= top + BAND || e.offsetX < x || e.offsetX >= x + fw) continue
    const cell = Math.floor((e.offsetX - x - desk.inset) / (2 * PW))
    const m = desk.drawn?.find((m) => cell >= m.offset && cell < m.offset + m.columns)
    if (m && hits(m.sim, m.columns, { x: cell - m.offset })) return void (m.sim = poke(m.sim))
  }
})

const R = (c, color, x, y, w, h) => {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}

// The room: back wall with windows onto the city's sky and whatever hangs on it, furniture against it,
// ceiling lamps, a wooden floor and a rug. `env` is the time of day and weather (see environment()).
function office(c, W, H, p, env) {
  const { L, beat } = env
  R(c, p.wall, 0, 0, W, WALL)
  for (let x = 10; x < W; x += 20) R(c, p.stripe, x, 0, 5, WALL - 10)
  R(c, p.base, 0, WALL - 10, W, 10)
  R(c, p.floor, 0, WALL, W, H - WALL)
  for (let y = WALL + 12, row = 0; y < H; y += 12, row++) {
    R(c, p.plank, 0, y, W, 2)
    for (let x = (row % 2) * 40 + 20; x < W; x += 80) R(c, p.seam, x, y - 10, 2, 10)
  }
  R(c, 'rgba(0,0,0,0.12)', 0, WALL, W, 4) // the wall's shadow on the floor
  if (H - WALL > 120) {
    // a big rug down the middle of the room, under the desks
    const rx = Math.round(W * 0.12)
    R(c, p.rug, rx, WALL + 60, W - 2 * rx, H - WALL - 90)
    R(c, p.rug2, rx + 8, WALL + 68, W - 2 * rx - 16, H - WALL - 106)
    R(c, p.rug, rx + 14, WALL + 74, W - 2 * rx - 28, H - WALL - 118)
  }

  const windows = []
  for (let i = 0, x = 24; x < W - 90; i++, x += 170) {
    const kind = ['window', 'board', 'window', 'shelf', 'window', 'clock', 'window', 'plant', 'window', 'cooler'][i % 10]
    if (kind === 'window') {
      windows.push(x)
    } else if (kind === 'board') {
      R(c, p.metal2, x, 28, 100, 64)
      R(c, p.board, x + 4, 32, 92, 56)
      for (const [lx, ly, lw] of [[10, 42, 40], [10, 54, 60], [10, 66, 30], [56, 66, 28], [10, 78, 50]]) R(c, p.ink, x + lx, ly, lw, 3)
      R(c, '#c0392b', x + 70, 40, 14, 14)
    } else if (kind === 'clock') {
      // showing the city's time
      R(c, p.bezel, x + 30, 32, 34, 34)
      R(c, p.board, x + 34, 36, 26, 26)
      const hand = (turns, length) => {
        for (let r = 0; r <= length; r++) R(c, p.bezel, Math.round(x + 46 + Math.sin(turns * 2 * Math.PI) * r), Math.round(48 - Math.cos(turns * 2 * Math.PI) * r), 2, 2)
      }
      hand(env.minute / 60, 9)
      hand(((env.hour % 12) + env.minute / 60) / 12, 5)
    } else if (kind === 'shelf') {
      R(c, p.desk, x, 30, 70, WALL - 24)
      for (let sy = 36; sy < WALL - 20; sy += 24) {
        R(c, p.deskTop, x + 4, sy + 18, 62, 4)
        for (let b = 0, bx = x + 6; b < 9; b++, bx += 6) R(c, p.book[(b + sy) % 4], bx, sy + (b % 3), 5, 18 - (b % 3))
      }
    } else if (kind === 'plant') {
      const g = WALL - 110 // standing on the floor
      R(c, p.leaf, x + 22, g + 48, 12, 40)
      R(c, p.leaf2, x + 8, g + 58, 16, 16)
      R(c, p.leaf2, x + 32, g + 52, 16, 18)
      R(c, p.leaf, x + 16, g + 40, 22, 14)
      R(c, p.pot, x + 12, g + 86, 32, 30)
    } else {
      const g = WALL - 110 // standing on the floor
      R(c, p.water, x + 18, g + 40, 28, 26)
      R(c, p.frame, x + 22, g + 44, 6, 16)
      R(c, p.metal, x + 14, g + 66, 36, 50)
      R(c, p.metal2, x + 28, g + 74, 8, 6)
    }
  }
  // The sun (or moon) crosses the windows from east to west over the day.
  const lit = windows[Math.min(windows.length - 1, Math.max(0, Math.round(env.arc * (windows.length - 1))))]
  windows.forEach((x, i) => pane(c, x, i, x === lit, p, env))

  // Sunlight through the windows onto the floor, slanting with the sun; warmer when it's low.
  const shaft = 0.16 * L.daylight * (1 - L.cloud) * (L.kind === 'clear' ? 1 : 0.3)
  if (shaft > 0.01) {
    const tint = L.glow > 0.3 ? '255,190,120' : '255,244,214'
    const slant = (0.5 - env.arc) * 1.2
    for (const x of windows) for (let y = WALL; y < WALL + 110; y += 4) R(c, `rgba(${tint},${(shaft * (1 - (y - WALL) / 120)).toFixed(3)})`, x + 5 + (y - WALL) * slant, y, 80, 4)
  }

  // Ceiling lamps between the things on the wall, lit once the daylight is too thin.
  for (let x = 24 + 145; x < W - 20; x += 170) {
    R(c, p.metal2, x, 0, 2, 8)
    R(c, '#2f4f3a', x - 8, 8, 18, 7)
    R(c, L.lamps ? '#ffe9a8' : '#8d8a7a', x - 3, 15, 8, 3)
    if (!L.lamps) continue
    for (let y = 18, w = 16; y < WALL + 40; y += 6, w += 9) R(c, 'rgba(255,214,140,0.045)', x + 1 - w / 2, y, w, 6)
  }
  if (env.flash) R(c, 'rgba(255,255,255,0.12)', 0, 0, W, H)
}

// One window: the sky, sun or moon and stars, clouds drifting with the wind, and what's falling.
function pane(c, x, i, lit, p, env) {
  const { L, beat } = env
  const px = x + 5
  const py = 19
  const pw = 80
  const ph = 86
  R(c, p.frame, x, 14, 90, 96)
  R(c, env.sky, px, py, pw, ph)
  c.save()
  c.beginPath()
  c.rect(px, py, pw, ph)
  c.clip()
  const clearish = L.kind === 'clear' && L.cloud < 0.75
  if (L.sun < 0.1 && clearish) {
    for (let k = 0; k < 7; k++) {
      const h = hash(`star${i}${k}`)
      if ((beat + h) % 37 !== 0) R(c, '#e8e6ff', px + (h % pw), py + ((h >> 8) % ph), 2, 2)
    }
  }
  if (lit && clearish) {
    const up = Math.max(0, Math.min(1, env.elevation / 35))
    if (env.elevation > -3) {
      R(c, L.glow > 0.4 ? '#ffb36b' : '#ffe27a', px + 46, py + ph - 18 - up * (ph - 30), 12, 12)
    } else if (L.sun < 0.15) {
      R(c, '#f4f1de', px + 50, py + 10, 10, 10)
      R(c, env.sky, px + 55, py + 8, 7, 8) // a crescent
    }
  }
  const clouds = Math.round(L.cloud * 4) + (L.kind === 'clear' ? 0 : 2)
  const grey = L.kind === 'clear' ? (L.sun > 0.5 ? '#ffffff' : L.sun > 0.15 ? '#e8c6c0' : '#5a6078') : L.sun > 0.4 ? '#c9ced6' : '#3d4356'
  const drift = 1 + (env.wind ?? 8) / 15
  for (let k = 0; k < clouds; k++) {
    const cx = px - 30 + ((Math.floor((beat * drift) / 6) + k * 41 + i * 23) % (pw + 40))
    const cy = py + 4 + ((k * 17 + i * 5) % 44)
    R(c, grey, cx, cy + 4, 28, 8)
    R(c, grey, cx + 6, cy, 14, 6)
  }
  const falling = { drizzle: 12, rain: 26, storm: 40 }[L.kind]
  if (falling) {
    for (let k = 0; k < falling; k++) {
      const h = hash(`drop${i}${k}`)
      const y = (h % ph) + beat * 6
      R(c, '#9fb6cc', px + ((h >> 8) + (y >> 1)) % pw, py + (y % ph), 1, 5)
    }
  }
  if (L.kind === 'snow') {
    for (let k = 0; k < 30; k++) {
      const h = hash(`flake${i}${k}`)
      const y = (h % ph) + Math.floor(beat / 2)
      R(c, '#ffffff', px + (((h >> 8) % pw) + Math.round(Math.sin((beat + h) / 7) * 3) + pw) % pw, py + (y % ph), 2, 2)
    }
  }
  if (L.kind === 'fog') R(c, 'rgba(225,228,232,0.6)', px, py, pw, ph)
  if (env.flash) R(c, 'rgba(255,255,255,0.75)', px, py, pw, ph)
  c.restore()
  R(c, p.frame, x + 43, py, 4, ph)
  R(c, p.frame, px, py + ph / 2 - 2, pw, 4)
  // snow piled on the sill outside
  if (L.kind === 'snow') R(c, '#f4f8ff', px, py + ph - 3, pw, 3)
}

// A desk with its chair and a monitor that shows what its agent is up to.
function desk(c, x, feet, mode, beat, p, v) {
  R(c, p.chair, x - 30, feet - 50, 20, 22)
  R(c, p.chair, x - 32, feet - 30, 26, 5)
  R(c, p.metal2, x - 21, feet - 25, 4, 18)
  R(c, p.deskTop, x, feet - 32, 110, 7)
  R(c, p.desk, x + 4, feet - 25, 6, 18)
  R(c, p.desk, x + 100, feet - 25, 6, 18)
  R(c, p.desk, x + 70, feet - 25, 34, 12)
  R(c, 'rgba(0,0,0,0.15)', x - 4, feet - 8, 116, 3)
  R(c, p.bezel, x + 28, feet - 64, 50, 30)
  R(c, p.bezel, x + 48, feet - 34, 10, 2)
  const sx = x + 32
  const sy = feet - 60
  const screen = (color) => R(c, color, sx, sy, 42, 22)
  if (mode === 'sleep') return screen('#15171c')
  if (mode === 'waiting') {
    screen(beat % 10 < 5 ? '#e0a526' : '#b5841d')
    R(c, '#2b2f3a', sx + 19, sy + 4, 4, 9)
    return R(c, '#2b2f3a', sx + 19, sy + 15, 4, 3)
  }
  if (mode === 'oops') return screen('#c0392b')
  if (mode === 'happy') {
    screen('#2e8b57')
    R(c, '#d9ffe4', sx + 13, sy + 11, 5, 4)
    return R(c, '#d9ffe4', sx + 17, sy + 7, 11, 4)
  }
  if (['working', 'thinking', 'consulting', 'typing', 'watching'].includes(mode)) {
    screen('#14212e')
    for (let i = 0; i < 4; i++) {
      const w = 6 + ((hash(`${v}${(beat >> 1) + i}`) >> 3) % 26)
      R(c, i % 2 ? '#79c0ff' : '#7ee787', sx + 3 + (i % 2) * 4, sy + 3 + i * 5, w, 2)
    }
    return
  }
  // idle: a screensaver dot drifting about
  screen('#1c3a5e')
  R(c, '#9fd4ff', sx + 3 + ((beat >> 1) % 34), sy + 4 + ((beat >> 2) % 12), 4, 4)
}

function bubble(c, W, text, cx, top) {
  c.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
  const w = Math.ceil(c.measureText(text).width) + 12
  const x = Math.max(2, Math.min(W - w - 2, cx - w / 2))
  const y = Math.max(2, top - 24)
  R(c, '#2b2b2b', x - 1, y - 1, w + 2, 20)
  R(c, '#fffdf5', x, y, w, 18)
  R(c, '#2b2b2b', cx - 3, y + 19, 6, 2)
  R(c, '#fffdf5', cx - 2, y + 18, 4, 2)
  R(c, '#2b2b2b', cx - 1, y + 21, 2, 3)
  c.fillStyle = '#1d1d1d'
  c.textBaseline = 'middle'
  c.fillText(text, x + 6, y + 9.5)
}

function paint(W, H, env) {
  const palette = tint(env.L.daylight)
  const dpr = devicePixelRatio || 1
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    canvas.style.width = `${W}px`
    canvas.style.height = `${H}px`
  }
  const c = ctx
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  office(c, W, H, palette, env)

  // Back to front, so whatever is nearer the viewer (a desk, or a mascot out wandering) stands over
  // what's behind it.
  const bubbles = []
  const say = (m, cx, top) => m.say && m.sim.t < m.say.until && bubbles.push([m.say.text, cx, top + 2 * PH])
  const atDesk = (d) => {
    const { x, feet } = d.pos
    // at the mascot's home spot, so it stands in front of its own desk
    desk(c, x + fw - 150, feet, modeOf(d.main.sim), Math.floor(d.main.sim.t / TICK), palette, d.decor)
    const x0 = x + d.inset
    const top = feet - FEET
    c.save()
    c.beginPath()
    c.rect(0, top, W, BAND)
    c.clip()
    c.fillStyle = d.dev.color
    for (const m of d.drawn) {
      if (m === d.main && d.wander) continue // it's out wandering
      const ox = x0 + m.offset * 2 * PW
      const { px, mark } = draw(m.sim, m.columns)
      px.forEach((line, y) => line.forEach((lit, x) => lit && c.fillRect(ox + x * PW, top + y * PH, PW, PH)))
      if (mark) {
        c.font = `bold ${2 * PH - 2}px ui-monospace, monospace`
        c.textBaseline = 'top'
        c.fillText(mark.char, ox + mark.cell * 2 * PW, top + 1)
      }
      say(m, ox + ((Number.isFinite(m.sim.x) ? m.sim.x : m.columns * 2 - 20) + 8) * PW, top)
    }
    c.restore()
  }
  // The critter's own sprite, walking (legs striding, eyes ahead) or, stopped, doing its waiting bounce.
  const walker = (d) => {
    const w = d.wander
    const beat = Math.floor(d.main.sim.t / TICK)
    const pose = {
      eyes: w.moving ? (w.dir < 0 ? 'left' : 'right') : beat % 40 === 0 ? 'shut' : 'front',
      stride: w.moving ? Math.floor(beat / 2) : 0,
      tucked: false,
      squashed: false,
      arms: { left: 2, right: 2 },
    }
    const top = w.feet - FEET // its band, as at a desk
    const y0 = top + 2 * PH + (!w.moving && beat % 12 < 2 ? PH : 0)
    c.fillStyle = d.dev.color
    sprite(pose).forEach((row, dy) => [...row].forEach((p, dx) => p === '#' && c.fillRect(w.x + dx * PW, y0 + dy * PH, PW, PH)))
    if (modeOf(d.main.sim) === 'waiting') {
      c.font = `bold ${2 * PH - 2}px ui-monospace, monospace`
      c.textBaseline = 'top'
      c.fillText('?', w.x - 2 * PW, top + 1)
    }
    say(d.main, w.x + 8 * PW, top)
  }
  const desks = [...agents.values()].filter((d) => d.pos)
  const scene = [...desks.map((d) => [d.pos.feet, () => atDesk(d)]), ...desks.filter((d) => d.wander).map((d) => [d.wander.feet + 0.5, () => walker(d)])]
  for (const [, paintIt] of scene.sort((a, b) => a[0] - b[0])) paintIt()
  for (const [text, cx, top] of bubbles) bubble(c, W, text, cx, top)
}

// Where the agent's mascot stands at its desk: the left of its sprite, in room px.
const homeX = (d) => d.pos.x + d.inset + (d.main.offset * 2 + (Number.isFinite(d.main.sim.x) ? d.main.sim.x : d.main.columns * 2 - 20)) * PW

// An agent waiting on its dev gets up and wanders the office, stopping here and there, then walks
// back to its desk once it's no longer waiting (and only then picks up its desk animations again).
function wander(d, W, H) {
  const waiting = modeOf(d.main.sim) === 'waiting' && !d.leaveAt
  if (!d.wander && !waiting) return
  const t = d.main.sim.t
  const w = (d.wander ??= { x: homeX(d), feet: d.pos.feet, tx: homeX(d), tfeet: d.pos.feet, restUntil: 0, dir: -1, moving: false })
  if (d.leaveAt) return void (d.wander = null) // it leaves from its desk
  if (!waiting) {
    w.tx = homeX(d)
    w.tfeet = d.pos.feet
  } else if (!w.moving && t >= w.restUntil) {
    w.tx = Math.round(8 + Math.random() * Math.max(0, W - 80))
    w.tfeet = Math.round(FIRST + Math.random() * Math.max(0, H - REACH_DOWN - 16 - FIRST))
    w.restUntil = Infinity // until it gets there
  }
  const dx = w.tx - w.x
  const dy = w.tfeet - w.feet
  w.moving = dx !== 0 || dy !== 0
  if (!w.moving) {
    if (!waiting) d.wander = null // back at its desk
    return
  }
  if (dx) w.dir = Math.sign(dx)
  w.x += Math.sign(dx) * Math.min(Math.abs(dx), WALK)
  w.feet += Math.sign(dy) * Math.min(Math.abs(dy), WALK / 2)
  if (w.x === w.tx && w.feet === w.tfeet) w.restUntil = t + 1500 + Math.random() * 3500
}

function tick() {
  const now = performance.now()
  for (const [id, d] of agents) {
    if (d.leaveAt && now >= d.leaveAt) {
      agents.delete(id)
      d.tag.remove()
    }
  }
  for (const [id, dev] of devs) {
    if (dev.leaveAt && now >= dev.leaveAt) {
      devs.delete(id)
      dev.chip.remove()
    }
  }

  const W = room.clientWidth
  fw = Math.min(SLOT * 2 * PW, W)
  cols = Math.floor(fw / (2 * PW))
  const tall = Math.max(MIN_H, Math.floor(innerHeight - room.offsetTop - 24))
  if (W !== placedFor) {
    placedFor = W
    for (const d of agents.values()) d.pos = null
  }
  // Desks keep their spot; a newcomer takes one clear of all of them (floor.js).
  const placed = [...agents.values()].filter((d) => d.pos).map((d) => d.pos)
  for (const d of [...agents.values()].filter((d) => !d.pos).sort((a, b) => a.order - b.order)) {
    d.pos = findSpot(d.decor, placed, { W, fw, top: FIRST, bottom: tall })
    placed.push(d.pos)
  }
  const H = Math.max(tall, ...placed.map((p) => p.feet + REACH_DOWN + EDGE))

  for (const d of agents.values()) {
    d.inset = fw - cols * 2 * PW
    d.drawn = layout(d)
    for (const m of [d.main, ...d.helpers.values()]) {
      m.sim = step(m.sim, m.columns)
      const mode = modeOf(m.sim)
      if (mode === 'waiting' && !(m.say?.until > m.sim.t)) m.say = { text: any(LINES.waiting), until: m.sim.t + 4000 }
      if (mode === 'idle' && m.sim.t >= m.quipAt) {
        m.say = { text: any(LINES.idle), until: m.sim.t + SAY_MS }
        m.quipAt = m.sim.t + 25_000 + Math.random() * 35_000
      }
    }
    wander(d, W, H)
    const { feet, x } = d.pos
    const left = `${Math.max(4, x + fw - 246)}px` // under the desk and its mascot
    const top = `${feet + 6}px`
    if (d.tag.style.left !== left) d.tag.style.left = left
    if (d.tag.style.top !== top) d.tag.style.top = top
    const status = STATUS[modeOf(d.main.sim)] ?? 'idle'
    if (d.state.textContent !== status) {
      d.state.textContent = status
      d.state.dataset.state = status.replace(' ', '-')
    }
  }
  const env = environment()
  if (skyLabel.textContent !== env.label) skyLabel.textContent = env.label
  paint(W, H, env)
  empty.hidden = agents.size > 0
}
setInterval(tick, TICK)

const events = new EventSource('api/stream')
events.onopen = () => {
  live.textContent = 'live'
  live.dataset.state = 'live'
}
events.onerror = () => {
  live.textContent = 'reconnecting…'
  live.dataset.state = 'down'
}
events.onmessage = (e) => {
  const state = JSON.parse(e.data)
  place = state.place ?? place
  weather = state.weather
  apply(state.instances)
}
