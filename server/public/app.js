// The dashboard: one open-plan office that every connected Orca's agents share. Each agent has a
// desk somewhere on the floor, and is drawn in its Orca's colour. A desk's patch of floor is
// the mod's band above the prompt (register.tsx) seen from the side: the agent's mascot on the right,
// its subagents' mascots beside it toward the middle.
import { ROWS, TICK, draw, hits, initial, modeOf, poke, receive, sprite, step } from './critter.js'
import { EDGE, LABEL, packPods, REACH_DOWN, REACH_UP, roomFor, slot } from './floor.js'
import { LABELS, lighting, skinOf, sunElevation } from './sky.js'

const PW = 4 // CSS px per sim pixel across, and PH down: a sim pixel is a quarter of a terminal
const PH = 8 // cell, which is twice as tall as it is wide
const BAND = ROWS * 2 * PH // one mascot band, headroom included
const FEET = 7 * PH // where a standing mascot's feet are, from the top of its band
const WALL = 150 // the back wall's height; the floor runs from there to the bottom of the room
const FIRST = WALL + 40 // the furthest back a desk's mascot stands
const MIN_H = 400 // the room fills the window down to here at least
const SLOT = 46 // cells of floor a desk takes: the mascot's 32, plus room for a subagent
const DESK_W = SLOT * 2 * PW // that patch of floor, in px
const MAIN_WIDTH = 32 // cells the main mascot wanders over (register.tsx)
const HELPER_MIN = 12 // the fewest cells a subagent's mascot gets; past that, more go undrawn
const LEAVES = 1000 // ms a mascot gets for its exit before it's dropped (register.tsx's HELPER_LEAVES)
const SAY_MS = 2600
const WALK = 8 // px a wandering mascot covers per tick across the floor (half that front to back)
const ROOMS_MIN = 300 // the rooms' column on the right, at least (a third of a narrow window)
const WALL_UP = 44 // a room's back wall, from its foot up: low, like a partition
const ROOM_COLS = 12 // cells a mascot gets in a room: room to fidget, not to stroll
const SEAT = 96 // px between seats in a row: a ROOM_COLS band each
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
  chillWall: '#cfe0c8', carpet: '#5f8f7a', carpet2: '#6c9c86', couch: '#c0603a', couch2: '#d9774f',
  warWall: '#3a404e', tile: '#4a505c', tile2: '#434853', table: '#2d5fa8', table2: '#1f4580',
}
const NIGHT = {
  ...DAY,
  wall: '#3a3247', stripe: '#352d41', base: '#211b2a', floor: '#4a3a30', plank: '#3f3128', seam: '#352920',
  frame: '#6b6280', sky: '#101a3a', cloud: '#e8e6ff', desk: '#4e3420', deskTop: '#5e3f26', pot: '#7d3b21', leaf: '#2c6635', leaf2: '#3f8048',
  metal: '#5d6570', metal2: '#4b525b', chair: '#1f3566', water: '#4c7f99', board: '#c9c7d6', rug: '#1c2546', rug2: '#24305a',
  chillWall: '#4a5648', carpet: '#2f4a3f', carpet2: '#365446', couch: '#6e3522', couch2: '#7f412b',
  warWall: '#22262f', tile: '#2a2e36', tile2: '#26292f', table: '#16294d', table2: '#101e3a',
}

// Seasonal skins (sky.js's skinOf picks one by the date in the office's city): wall and rug colours by
// day and by night, a garland along the top of the wall, something on every desk, and the windows.
const SKINS = {
  holidays: {
    day: { rug: '#8c2a2a', rug2: '#a33a36' }, night: { rug: '#3f1515', rug2: '#4d1c1b' },
    garland: 'bulb', colors: ['#ff4d4d', '#ffd84d', '#4dff88', '#4db8ff'], desk: 'hat', frost: true, tree: true,
  },
  winter: {
    day: { wall: '#dde7ef', stripe: '#cfdce8', rug: '#4a6f96', rug2: '#5a80a8' }, night: { wall: '#2f3347', stripe: '#2b2f41', rug: '#1e2c44', rug2: '#253652' },
    garland: 'flake', colors: ['#5d9bd1', '#8fc0e6', '#ffffff'], desk: 'mug', frost: true,
  },
  spring: {
    day: { wall: '#e8f0d8', stripe: '#dde8c8', rug: '#6a8f5a', rug2: '#7da06a' }, night: { wall: '#343c34', stripe: '#30382f', rug: '#253a22', rug2: '#2d4529' },
    garland: 'blossom', colors: ['#f7a8c8', '#ffffff', '#e57ba6'], desk: 'tulip', sill: ['#f7a8c8', '#ffd84d', '#e57ba6'],
  },
  summer: {
    day: { wall: '#fbe8c0', stripe: '#f6dca8', rug: '#2a8a8f', rug2: '#36a0a3' }, night: { wall: '#3d3346', stripe: '#382e41', rug: '#14393c', rug2: '#1a4649' },
    garland: 'flag', colors: ['#e74c3c', '#f4d03f', '#2c6fbb', '#3f8f4a'], desk: 'lemonade', sill: ['#e74c3c', '#ff7a6b', '#ffffff'],
  },
  autumn: {
    day: { wall: '#f2dcc0', stripe: '#ead0ae', rug: '#8a4a22', rug2: '#a05a2a' }, night: { wall: '#3d3040', stripe: '#382b3a', rug: '#3a1f10', rug2: '#472714' },
    garland: 'leaf', colors: ['#e67e22', '#c0392b', '#f4d03f', '#d35400'], desk: 'pumpkin', leaves: true,
  },
}

// The office's city and weather come from the server. Previews: ?at=2026-12-11T17:30-05:00 sets the
// clock, ?weather=75 (a WMO code, optionally ,cloud%) the weather, ?skin=autumn the skin.
const preview = new URLSearchParams(location.search)
const shift = preview.has('at') ? Date.parse(preview.get('at')) - Date.now() || 0 : 0
const forced = preview.get('weather')?.split(',').map(Number)
const forcedSkin = Object.keys(SKINS).includes(preview.get('skin')) ? preview.get('skin') : null
let place = { name: 'Québec', lat: 46.8139, lon: -71.208, tz: 'America/Toronto' }
let weather = null
let clockFormat = null

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
const css = (c) => `rgb(${c.join(',')})`
// The room's colours between night (0) and full daylight (1), in its skin.
const tint = (t, skin) => {
  const night = { ...NIGHT, ...skin.night }
  return Object.fromEntries(Object.entries({ ...DAY, ...skin.day }).map(([k, v]) => [k, typeof v === 'string' ? css(mix(rgb(night[k]), rgb(v), t)) : v]))
}
const SKY = { night: rgb('#0e1836'), dusk: rgb('#e98c6e'), day: rgb('#8ec9f5'), greyDay: rgb('#aab4be'), greyNight: rgb('#20242f') }

// What the windows and lights show right now: the sun's height over the city, its weather, its time.
function environment() {
  const now = Date.now() + shift
  const elevation = sunElevation(now, place.lat, place.lon)
  const w = forced ? { code: forced[0], cloud: forced[1] ?? (forced[0] >= 3 ? 100 : forced[0] * 30), temp: weather?.temp, wind: weather?.wind } : weather
  const L = lighting(elevation, w)
  if (clockFormat?.resolvedOptions().timeZone !== place.tz) {
    clockFormat = new Intl.DateTimeFormat('en-CA', { timeZone: place.tz, month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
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
    skin: SKINS[forcedSkin ?? skinOf(Number(parts.month), Number(parts.day))],
    dim: 0.4 + 0.6 * L.daylight, // the skin's decorations fade into the dark with the room (all but lights)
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
let fw = DESK_W // a desk's patch of floor, in px
let cols = SLOT // and in cells
let placedFor = '' // the room size and teams the pods were laid out for; a change lays them out again
let pods = new Map() // by dev: where its desks huddle (floor.js)
let fit = 1 // below 1 when the agents need more desks than the window has room for: the office zooms out
let zoom = 1 // what the office is drawn at: `fit`, or less if its floor grew anyway
let arrivals = 0

// register.tsx's crewRoom: subagents share what's left of the row, each up to the main mascot's room.
const crewRoom = (columns, count) => {
  const free = Math.max(0, columns - MAIN_WIDTH)
  const shown = Math.min(count, Math.floor(free / HELPER_MIN))
  return { shown, width: shown ? Math.min(MAIN_WIDTH, Math.floor(free / shown)) : 0 }
}

const el = (tag, cls) => Object.assign(document.createElement(tag), cls ? { className: cls } : {})
const any = (list) => list[Math.floor(Math.random() * list.length)]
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
      dev = { order: arrivals++, room: 0, chip: el('li', 'dev'), rank: el('span', 'rank'), name: document.createTextNode(''), usage: el('b'), count: el('span') }
      dev.chip.append(dev.rank, dev.name, dev.usage, dev.count)
      devs.set(inst.id, dev)
    }
    legend.append(dev.chip) // keeps the server's order: most usage first
    dev.leaveAt = null
    dev.color = inst.color
    dev.chip.style.setProperty('--dev', inst.color)
    dev.rank.textContent = `${ids.size}.`
    dev.name.textContent = inst.name
    dev.label = inst.name
    dev.usage.textContent = inst.session == null ? '–' : `${inst.session}%`
    dev.count.textContent = `· ${inst.agents.length}`
    dev.chip.title = `${inst.name}: ${inst.session == null ? 'usage unknown (older plugin, or no orca CLI on PATH)' : `${inst.session}% of the 5-hour session, ${inst.weekly ?? '–'}% of the week`}, ${inst.agents.length} agent${inst.agents.length === 1 ? '' : 's'}`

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
      desk.report = a // for its room (travel())
      desk.who.textContent = a.label // the dev's name is over its pod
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
  const offsetX = e.offsetX / zoom
  const offsetY = e.offsetY / zoom
  // Front rows first: they're drawn over the ones behind. A mascot seated in a room is a band of its own.
  const bands = [...agents.values()].flatMap((d) => [
    ...(d.pos ? [{ feet: d.pos.feet, x: d.pos.x + d.inset, list: d.drawn ?? [], at: (m) => m.offset }] : []),
    ...(d.away?.seated ? [{ feet: d.away.feet, x: d.away.x - (ROOM_COLS * 2 - 20) * PW, list: [d.main], at: () => 0 }] : []),
  ])
  for (const b of bands.sort((p, q) => q.feet - p.feet)) {
    const top = b.feet - FEET
    if (offsetY < top || offsetY >= top + BAND) continue
    const cell = Math.floor((offsetX - b.x) / (2 * PW))
    const m = b.list.find((m) => cell >= b.at(m) && cell < b.at(m) + m.columns)
    if (m && hits(m.sim, m.columns, { x: cell - b.at(m) })) return void (m.sim = poke(m.sim))
  }
})

// A rect with its edges on whole device pixels (`snap` of them per px), so that zoomed out, a
// sprite's cells still meet without a seam between them.
let snap = 1
const fill = (c, x, y, w, h) => {
  const x0 = Math.round(x * snap) / snap
  const y0 = Math.round(y * snap) / snap
  c.fillRect(x0, y0, Math.round((x + w) * snap) / snap - x0, Math.round((y + h) * snap) / snap - y0)
}
const R = (c, color, x, y, w, h) => {
  c.fillStyle = color
  fill(c, x, y, w, h)
}

// The room: back wall with windows onto the city's sky and whatever hangs on it, furniture against it,
// ceiling lamps, a wooden floor and a rug under the desks; and the floors of the rooms in the column on
// the right (floorPlan()), behind a wall with a door into each. `env` is the time of day and weather
// (see environment()).
function office(c, W, H, plan, p, env) {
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
    // a big rug down the middle of the office, under the desks
    const rx = Math.round(plan.x * 0.1)
    R(c, p.rug, rx, WALL + 60, plan.x - 2 * rx, H - WALL - 90)
    R(c, p.rug2, rx + 8, WALL + 68, plan.x - 2 * rx - 16, H - WALL - 106)
    R(c, p.rug, rx + 14, WALL + 74, plan.x - 2 * rx - 28, H - WALL - 118)
  }
  for (const r of [plan.chill, plan.war]) {
    const war = r === plan.war
    R(c, war ? p.tile : p.carpet, r.x0, r.base, r.x1 - r.x0, r.bottom - r.base)
    for (let y = r.base + 4, row = 0; y < r.bottom; y += 16, row++) {
      for (let x = r.x0 + (row % 2) * 16; x < r.x1; x += 32) R(c, war ? p.tile2 : p.carpet2, x, war ? y - 4 : y, war ? 16 : 3, war ? 16 : 3)
    }
  }
  // The wall between the office and the rooms, seen from above like the floor, and its doors (doorway()).
  let y = plan.chill.top
  for (const { door } of [plan.chill, plan.war]) {
    R(c, p.base, plan.x - 6, y, 6, door - 44 - y)
    R(c, p.base, plan.x - 9, door - 48, 12, 4)
    R(c, p.base, plan.x - 9, door + 6, 12, 4)
    y = door + 10
  }
  R(c, p.base, plan.x - 6, y, 6, H - y)

  const windows = []
  for (let i = 0, x = 24; x < plan.x - 90; i++, x += 170) {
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
  garland(c, W, env)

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

// The skin's garland, strung in scallops along the top of the wall. Holiday lights chase and glow.
function garland(c, W, { skin, beat, dim, L }) {
  const sag = (x) => 3 + Math.round(Math.sin(((x % 85) / 85) * Math.PI) * 9)
  const lights = skin.garland === 'bulb'
  c.globalAlpha = dim
  for (let x = 0; x < W; x += 2) R(c, '#3b3b3b', x, sag(x), 2, 1)
  c.globalAlpha = lights ? 1 : dim
  for (let i = 0, x = 6; x < W; i++, x += 16) {
    const y = sag(x) + 1
    const color = skin.colors[(i + (lights ? beat >> 3 : 0)) % skin.colors.length]
    if (lights) {
      R(c, '#2b2b2b', x - 1, y, 3, 2)
      if (L.lamps) {
        c.globalAlpha = 0.22
        R(c, color, x - 5, y - 1, 11, 12)
        c.globalAlpha = 1
      }
      R(c, color, x - 2, y + 2, 5, 6)
    } else if (skin.garland === 'flake') {
      R(c, color, x, y, 2, 10)
      R(c, color, x - 4, y + 4, 10, 2)
      for (const [dx, dy] of [[-3, 1], [3, 1], [-3, 7], [3, 7]]) R(c, color, x + dx, y + dy, 2, 2)
    } else if (skin.garland === 'blossom') {
      R(c, color, x - 3, y + 1, 7, 7)
      R(c, '#f4d03f', x - 1, y + 3, 3, 3)
    } else if (skin.garland === 'flag') {
      R(c, color, x - 6, y, 13, 3)
      R(c, color, x - 4, y + 3, 9, 3)
      R(c, color, x - 2, y + 6, 5, 3)
    } else {
      R(c, '#6b4226', x, y, 1, 2)
      R(c, color, x - 2, y + 2, 5, 2)
      R(c, color, x - 3, y + 4, 7, 3)
      R(c, color, x - 1, y + 7, 3, 2)
    }
  }
  c.globalAlpha = 1
}

// What sits on a desk in this skin, left of its monitor (its mascot stands to the right), or on the
// monitor itself; `v` varies it from desk to desk.
function trinket(c, x, feet, { skin, dim, beat }, v) {
  c.globalAlpha = dim
  const top = feet - 32 // the desk top
  if (skin.desk === 'hat') {
    // a Santa hat on the monitor's corner
    R(c, '#d42a2a', x + 28, top - 39, 16, 5)
    R(c, '#d42a2a', x + 31, top - 43, 11, 4)
    R(c, '#d42a2a', x + 35, top - 46, 8, 3)
    R(c, '#d42a2a', x + 40, top - 47, 6, 3)
    R(c, '#d42a2a', x + 44, top - 45, 3, 4)
    R(c, '#f4f4f4', x + 43, top - 42, 5, 5)
    R(c, '#f4f4f4', x + 25, top - 35, 22, 4)
  } else if (skin.desk === 'mug') {
    R(c, ['#c0392b', '#2c6fbb', '#f0f0f4'][v % 3], x + 8, top - 9, 9, 9)
    R(c, ['#c0392b', '#2c6fbb', '#f0f0f4'][v % 3], x + 17, top - 7, 3, 5)
    if (beat % 20 < 12) R(c, 'rgba(255,255,255,0.6)', x + 11 + ((beat >> 2) % 2), top - 16, 2, 5)
  } else if (skin.desk === 'tulip') {
    R(c, '#3f8f4a', x + 12, top - 15, 2, 9)
    R(c, '#3f8f4a', x + 14, top - 11, 3, 2)
    R(c, ['#f7a8c8', '#ffd84d', '#e74c3c'][v % 3], x + 10, top - 20, 6, 6)
    R(c, '#b5562f', x + 8, top - 7, 10, 7)
  } else if (skin.desk === 'lemonade') {
    R(c, '#fff3a0', x + 9, top - 12, 8, 12)
    R(c, '#ffffff', x + 9, top - 12, 8, 1)
    R(c, '#e74c3c', x + 14, top - 17, 2, 6)
    R(c, '#f4d03f', x + 16, top - 13, 3, 3)
  } else if (skin.desk === 'pumpkin') {
    R(c, '#e67e22', x + 6, top - 8, 14, 8)
    R(c, '#c4661a', x + 10, top - 8, 1, 8)
    R(c, '#c4661a', x + 15, top - 8, 1, 8)
    R(c, '#5a7a2a', x + 12, top - 11, 2, 3)
  }
  c.globalAlpha = 1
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
  if (env.skin.leaves) {
    // autumn leaves blowing past
    for (let k = 0; k < 8; k++) {
      const h = hash(`leaf${i}${k}`)
      const y = (h % ph) + Math.floor(beat / 3)
      R(c, env.skin.colors[h % 4], px + (((h >> 8) % pw) + beat + Math.round(Math.sin((beat + h) / 5) * 4)) % pw, py + (y % ph), 3, 3)
    }
  }
  if (L.kind === 'fog') R(c, 'rgba(225,228,232,0.6)', px, py, pw, ph)
  if (env.flash) R(c, 'rgba(255,255,255,0.75)', px, py, pw, ph)
  if (env.skin.frost) {
    // frost creeping in from the corners
    for (const fx of [px, px + pw - 14]) R(c, 'rgba(255,255,255,0.4)', fx, py + ph - 6, 14, 6)
    for (const fx of [px, px + pw - 6]) R(c, 'rgba(255,255,255,0.4)', fx, py + ph - 14, 6, 8)
    for (const fx of [px, px + pw - 8]) R(c, 'rgba(255,255,255,0.3)', fx, py, 8, 4)
  }
  c.restore()
  R(c, p.frame, x + 43, py, 4, ph)
  R(c, p.frame, px, py + ph / 2 - 2, pw, 4)
  // snow piled on the sill outside
  if (L.kind === 'snow') R(c, '#f4f8ff', px, py + ph - 3, pw, 3)
  if (env.skin.sill) {
    // a window box of flowers on the sill
    for (let fx = px + 4; fx < px + pw - 4; fx += 8) {
      R(c, p.leaf, fx + 1, py + ph - 12, 2, 6)
      c.globalAlpha = env.dim
      R(c, env.skin.sill[(fx >> 3) % env.skin.sill.length], fx, py + ph - 15, 4, 4)
      c.globalAlpha = 1
    }
    R(c, p.deskTop, px - 2, py + ph - 6, pw + 4, 9)
  }
}

// One of the rooms in the column on the right (floorPlan()): its back wall, low like a partition, and
// what stands against it. The chill room has coffee, a couch, a game on the TV, a ping-pong table
// and, for the holidays, a tree; the war room a beacon, a chart in the red, pizza. Drawn at the
// wall's foot, so it stands in front of whatever is behind it. The chill room's back wall is the
// office's own, lower down.
function aRoom(c, r, war, p, beat, skin) {
  const { x0, x1, top, base } = r
  const w = x1 - x0
  const bounce = (n, span) => Math.abs((n % (2 * span)) - span) // 0 → span → 0 …
  R(c, war ? p.warWall : p.chillWall, x0, top, w, WALL_UP)
  R(c, p.frame, x0, top, w, 3)
  R(c, p.base, x0, base - 5, w, 5)
  R(c, 'rgba(0,0,0,0.15)', x0, base, w, 5) // the wall's shadow

  c.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace'
  c.textBaseline = 'middle'
  const name = war ? 'WAR ROOM' : 'CHILL ROOM'
  const nw = Math.ceil(c.measureText(name).width) + 10
  const sx = x0 + 56
  if (sx + nw < x1 - 8) {
    R(c, war ? '#b3261e' : p.frame, sx, top + 9, nw, 15)
    c.fillStyle = war ? '#fff' : '#2b2f3a'
    c.fillText(name, sx + 5, top + 17)
  }
  if (!war) {
    // a coffee machine at the end, steaming now and then
    R(c, p.metal, x0 + 10, base - 44, 32, 6)
    R(c, p.metal2, x0 + 12, base - 38, 28, 50)
    R(c, p.bezel, x0 + 22, base - 22, 8, 4)
    R(c, '#fffaf0', x0 + 21, base - 6, 10, 9)
    if (beat % 30 < 15) R(c, 'rgba(255,255,255,0.5)', x0 + 24 + (beat % 2), base - 14, 2, 5)
    const cw = Math.min(150, w - 62 - 16)
    if (cw >= 70) {
      // a couch against the wall, under the sign
      const cx = x0 + 62
      R(c, p.couch, cx, base - 18, cw, 16)
      R(c, p.couch2, cx, base - 4, cw, 10)
      R(c, p.couch, cx + Math.floor(cw / 2), base - 16, 2, 12)
      R(c, p.couch, cx - 6, base - 10, 8, 18)
      R(c, p.couch, cx + cw - 2, base - 10, 8, 18)
    }
    if (w >= 240) {
      // a TV playing pong, up on the back wall over the couch
      const tx = x0 + 110
      const ty = top - 44
      R(c, p.bezel, tx, ty + 6, 64, 32)
      R(c, '#10261a', tx + 3, ty + 9, 58, 26)
      const bx = tx + 8 + bounce(beat, 46)
      const by = ty + 11 + bounce(Math.floor(beat * 0.7), 20)
      R(c, '#e8ffe8', bx, by, 2, 2)
      R(c, '#e8ffe8', tx + 5, Math.min(ty + 26, by - 3), 2, 7)
      R(c, '#e8ffe8', tx + 57, Math.min(ty + 26, Math.max(ty + 10, by - 5)), 2, 7)
    }
    if (r.table) {
      // a ping-pong table in front of the couch, under the TV, paddles and ball left on it
      const tw = Math.min(200, w - 142) // clear of the corner plant
      const tx = x0 + 62
      const ty = base + 8
      const td = 32 // the top's depth, seen from above
      R(c, 'rgba(0,0,0,0.15)', tx - 2, ty + td + 16, tw + 4, 4)
      for (const lx of [tx + 6, tx + tw - 9]) R(c, p.metal2, lx, ty + td + 4, 3, 13)
      R(c, p.table, tx, ty, tw, td)
      for (const [lx, ly, lw, lh] of [[0, 0, tw, 2], [0, td - 2, tw, 2], [0, 0, 2, td], [tw - 2, 0, 2, td], [0, td / 2 - 1, tw, 1]]) R(c, p.frame, tx + lx, ty + ly, lw, lh)
      R(c, p.table2, tx, ty + td, tw, 4)
      const nx = tx + Math.floor(tw / 2) - 1
      R(c, p.board, nx, ty - 6, 3, td + 6)
      R(c, p.metal2, nx - 1, ty - 8, 5, 3)
      R(c, p.metal2, nx - 1, ty + td - 2, 5, 3)
      R(c, p.couch, tx + 20, ty + 7, 12, 10)
      R(c, p.desk, tx + 32, ty + 10, 7, 4)
      R(c, p.bezel, tx + tw - 32, ty + 15, 12, 10)
      R(c, p.desk, tx + tw - 39, ty + 18, 7, 4)
      R(c, p.frame, nx + 22, ty + 9, 4, 4)
    }
    if (w >= 300 && skin.tree) {
      // a holiday tree in the corner, its baubles blinking, a present under it
      const gx = x1 - 56
      R(c, '#6b4226', gx + 19, base - 8, 6, 14)
      for (const [dx, dy, w] of [[0, -20, 44], [5, -32, 34], [10, -44, 24], [15, -54, 14], [19, -60, 6]]) R(c, p.leaf, gx + dx, base + dy, w, 12)
      R(c, '#ffd84d', gx + 19, base - 66, 6, 6)
      ;[[5, -14], [36, -16], [13, -27], [29, -26], [20, -18], [17, -40], [26, -38], [21, -50]].forEach(([dx, dy], k) => R(c, skin.colors[(k + (beat >> 3)) % skin.colors.length], gx + dx, base + dy, 4, 4))
      R(c, '#c0392b', gx - 18, base - 2, 16, 12)
      R(c, '#ffd84d', gx - 11, base - 2, 2, 12)
      R(c, '#2c6fbb', gx + 46, base, 10, 8)
    } else if (w >= 300) {
      // a plant in the corner
      const gx = x1 - 44
      R(c, p.leaf, gx + 12, base - 40, 8, 28)
      R(c, p.leaf2, gx + 2, base - 32, 12, 12)
      R(c, p.leaf2, gx + 18, base - 36, 12, 14)
      R(c, p.pot, gx + 4, base - 12, 24, 22)
    }
    return
  }
  // a beacon on the wall, flashing
  const on = beat % 10 < 5
  if (on) R(c, 'rgba(255,59,48,0.18)', x0 + 12, top - 22, 30, 26)
  R(c, p.metal2, x0 + 20, top - 4, 14, 4)
  R(c, on ? '#ff3b30' : '#7a1c17', x0 + 22, top - 12, 10, 8)
  const cx = sx + nw + 16
  const cw = Math.min(150, x1 - (w >= 300 ? 72 : 8) - cx)
  if (cw >= 64) {
    // a chart heading the wrong way
    R(c, p.bezel, cx, top + 4, cw, 36)
    R(c, '#1d0f12', cx + 3, top + 7, cw - 6, 30)
    for (let i = 0, x = cx + 6; x < cx + cw - 8; i++, x += 3) {
      const y = top + 10 + Math.min(24, Math.floor(i * 0.5) + (hash(`war${i + (beat >> 2)}`) % 6))
      R(c, '#ff5a4f', x, y, 2, 2)
    }
    if (on) R(c, '#ff5a4f', cx + cw - 12, top + 9, 6, 6)
  }
  if (w >= 300) {
    // a stack of pizza boxes
    const px = x1 - 60
    for (let k = 0; k < 3; k++) {
      R(c, '#d9b98a', px + (k % 2) * 3, base - 2 - k * 7, 40, 6)
      R(c, '#b8956a', px + (k % 2) * 3, base + 3 - k * 7, 40, 1)
    }
  }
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

function paint(W, H, env, plan) {
  const palette = tint(env.L.daylight, env.skin)
  const dpr = devicePixelRatio || 1
  const z = dpr * zoom
  snap = z
  if (canvas.width !== Math.round(W * z) || canvas.height !== Math.round(H * z)) {
    canvas.width = Math.round(W * z)
    canvas.height = Math.round(H * z)
    const shown = Math.min(room.parentNode.clientWidth - 40, Math.round(W * zoom)) // rounding never makes it overflow
    canvas.style.width = `${shown}px`
    canvas.style.height = `${Math.round(H * zoom)}px`
    room.style.width = `${shown + 8}px` // its border included
  }
  const c = ctx
  c.setTransform(z, 0, 0, z, 0, 0)
  office(c, W, H, plan, palette, env)

  // Back to front, so whatever is nearer the viewer (a desk, a room's back wall, a mascot out of its
  // desk) stands over what's behind it.
  const bubbles = []
  const say = (m, cx, top) => m.say && m.sim.t < m.say.until && bubbles.push([m.say.text, cx, top + 2 * PH])
  // A mascot's band from `ox` across, `top` down: the critter in whatever state it's in.
  const band = (m, ox, top) => {
    const { px, mark } = draw(m.sim, m.columns)
    px.forEach((line, y) => line.forEach((lit, x) => lit && fill(c, ox + x * PW, top + y * PH, PW, PH)))
    if (mark) {
      c.font = `bold ${2 * PH - 2}px ui-monospace, monospace`
      c.textBaseline = 'top'
      c.fillText(mark.char, ox + mark.cell * 2 * PW, top + 1)
    }
    say(m, ox + ((Number.isFinite(m.sim.x) ? m.sim.x : m.columns * 2 - 20) + 8) * PW, top)
  }
  const atDesk = (d) => {
    const { x, feet } = d.pos
    // at the mascot's home spot, so it stands in front of its own desk
    desk(c, x + fw - 150, feet, modeOf(d.main.sim), Math.floor(d.main.sim.t / TICK), palette, d.decor)
    trinket(c, x + fw - 150, feet, env, d.decor)
    const top = feet - FEET
    c.save()
    c.beginPath()
    c.rect(0, top, W, BAND)
    c.clip()
    c.fillStyle = d.dev.color
    for (const m of d.drawn) band(m, x + d.inset + m.offset * 2 * PW, top)
    c.restore()
  }
  // In a room, its band sits so that its home is its seat.
  const seated = (d) => {
    c.fillStyle = d.dev.color
    band(d.main, d.away.x - (d.main.columns * 2 - 20) * PW, d.away.feet - FEET)
  }
  // The critter's own sprite, walking (legs striding, eyes ahead) or, stopped, doing its waiting bounce.
  const walker = (d) => {
    const w = d.away
    const beat = Math.floor(d.main.sim.t / TICK)
    const pose = {
      eyes: w.moving ? (w.dir < 0 ? 'left' : 'right') : beat % 40 === 0 ? 'shut' : 'front',
      stride: w.moving ? beat : 0, // a leg per tick, so the feet keep up with WALK
      tucked: false,
      squashed: false,
      arms: { left: 2, right: 2 },
    }
    const top = w.feet - FEET // its band, as at a desk
    const y0 = top + 2 * PH + (!w.moving && beat % 12 < 2 ? PH : 0)
    c.fillStyle = d.dev.color
    sprite(pose).forEach((row, dy) => [...row].forEach((p, dx) => p === '#' && fill(c, w.x + dx * PW, y0 + dy * PH, PW, PH)))
    if (modeOf(d.main.sim) === 'waiting') {
      c.font = `bold ${2 * PH - 2}px ui-monospace, monospace`
      c.textBaseline = 'top'
      c.fillText('?', w.x - 2 * PW, top + 1)
    }
    say(d.main, w.x + 8 * PW, top)
  }
  // A pod's dev, in a nameplate over its back row, in their colour.
  const podName = (dev, pod) => {
    c.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace'
    c.textBaseline = 'middle'
    const x = pod.x + fw - 190
    const w = Math.ceil(c.measureText(dev.label).width) + 20
    R(c, 'rgba(20,16,12,0.66)', x, pod.top, w, LABEL - 4)
    R(c, dev.color, x, pod.top, 5, LABEL - 4)
    c.fillStyle = dev.color
    c.fillText(dev.label, x + 12, pod.top + (LABEL - 4) / 2 + 1)
  }
  const desks = [...agents.values()].filter((d) => d.pos)
  const scene = [
    ...[...pods].filter(([dev]) => desks.some((d) => d.dev === dev)).map(([dev, pod]) => [pod.top, () => podName(dev, pod)]),
    ...desks.map((d) => [d.pos.feet, () => atDesk(d)]),
    ...desks.filter((d) => d.away).map((d) => [d.away.feet + 0.5, () => (d.away.seated ? seated(d) : walker(d))]),
    ...[plan.chill, plan.war].map((r) => [r.base, () => aRoom(c, r, r === plan.war, palette, env.beat, env.skin)]),
  ]
  for (const [, paintIt] of scene.sort((a, b) => a[0] - b[0])) paintIt()
  for (const [text, cx, top] of bubbles) bubble(c, W, text, cx, top)
}

// Where the agent's mascot stands at its desk: the left of its sprite, in room px.
const homeX = (d) => d.pos.x + d.inset + (d.main.offset * 2 + (Number.isFinite(d.main.sim.x) ? d.main.sim.x : d.main.columns * 2 - 20)) * PW

// How wide the open office is in a room `W` wide: the rooms take their column, the pods the rest.
const openWidth = (W) => W - Math.min(ROOMS_MIN, Math.round(W / 3))
const POD_TOP = FIRST - REACH_UP - LABEL // a back-row pod's name, so its first row's feet are at FIRST

// The zoom at which a window W by `tall` has room for pods of `sizes` desks: the office drawn
// smaller, with more floor, in the window's shape.
function zoomFor(sizes, W, tall) {
  let z = 1
  for (; z > 0.3; z = Math.round(z * 100 - 5) / 100) {
    const open = openWidth(Math.round(W / z))
    if (packPods(sizes, { W: open, fw: Math.min(DESK_W, open), top: POD_TOP }).bottom + EDGE <= Math.round(tall / z)) break
  }
  return z
}

// The rooms, one above the other in a column right of the open office, which ends at `x`: the chill
// room at the back, against the office's back wall, the war room in front. A room's back wall runs
// from `top` to `base`, its floor from there to `bottom`, and its door, on the office's side, is at
// `door` from front to back. Drawn by office() and aRoom().
function floorPlan(x, W, H) {
  const mid = Math.round((WALL + H) / 2)
  const room = (top, bottom) => ({ x0: x, x1: W, top, base: top + WALL_UP, bottom, door: Math.round((top + WALL_UP + bottom) / 2) })
  const chill = room(WALL - WALL_UP, mid)
  chill.table = W - x - 142 >= 90 // a ping-pong table in front of its couch (aRoom()), where its first row of seats would be
  return { x, H, chill, war: room(mid, H) }
}

// Seat i of a room, where its mascot's sprite stands: staggered rows from its back wall to its front.
function seat(room, i) {
  const perRow = Math.max(1, Math.floor((room.x1 - room.x0 - 184) / SEAT) + 1)
  const first = room.base + 56 + (room.table ? 48 : 0) // the first row's feet
  const rows = Math.max(1, Math.floor((room.bottom - first - 8) / 48) + 1)
  const k = i % (perRow * rows)
  const lap = Math.floor(i / (perRow * rows)) // ponytail: in a full room, newcomers squeeze in a step aside
  const row = Math.floor(k / perRow)
  return { x: room.x0 + 56 + (k % perRow) * SEAT + (row % 2) * (SEAT / 2) + ((lap * 28) % (SEAT / 2)), feet: first + row * 48 + (lap % 2) * 6 }
}

const freeSeat = (d, goal) => {
  const taken = new Set([...agents.values()].filter((o) => o !== d && o.away?.goal === goal).map((o) => o.away.seat))
  let i = 0
  while (taken.has(i)) i++
  return i
}

// Through a room's door, from the office in: just outside the wall, then just inside.
const doorway = (plan, room) => [{ x: plan.x - 72, feet: room.door }, { x: plan.x + 8, feet: room.door }]

// Where an agent's mascot goes. Waiting on its dev, it gets up and wanders the office with its `?`,
// stopping here and there; long enough without work, or at work, it takes a seat in a room
// (floor.js's roomFor); otherwise it's at its desk. A reaction (its turn ending) plays out where it
// is before it sets off; rooms are entered and left by their door. Only back at its desk does it
// pick up its desk animations again.
// ponytail: its subagents' mascots stay at its desk, even while it's in the war room
function travel(d, plan) {
  const mode = modeOf(d.main.sim)
  const goal = d.leaveAt
    ? null
    : mode === 'waiting'
      ? 'wander'
      : mode === 'happy' || mode === 'oops'
        ? (d.away?.goal ?? 'desk')
        : (roomFor(d.report, Date.now() + shift) ?? 'desk')
  if (!d.away && goal !== 'wander' && !plan[goal]) return
  const t = d.main.sim.t
  const a = (d.away ??= { x: homeX(d), feet: d.pos.feet, goal: 'desk', path: [], dir: -1, moving: false })
  if (!goal) return void (a.seated || (d.away = null)) // it leaves from its seat in a room, or else from its desk
  if (goal !== a.goal) {
    // out by the door of the room it's in, if any, then in by its new room's
    const from = a.x > plan.x - 72 && (a.feet < plan.war.top ? plan.chill : plan.war)
    a.path = from ? doorway(plan, from).reverse().slice(a.x >= plan.x ? 0 : 1) : []
    if (plan[goal]) a.path.push(...doorway(plan, plan[goal]))
    Object.assign(a, { goal, seated: false, seat: plan[goal] ? freeSeat(d, goal) : null, rest: 0, spot: null })
  }
  if (a.seated) return void Object.assign(a, seat(plan[goal], a.seat)) // the rooms change size with the office
  let to = a.path[0]
  if (!to && goal === 'wander') {
    if (t >= a.rest) {
      a.spot = {
        x: Math.round(8 + Math.random() * Math.max(0, plan.x - 88)),
        feet: Math.round(FIRST + Math.random() * Math.max(0, plan.H - REACH_DOWN - 16 - FIRST)),
      }
      a.rest = Infinity // until it gets there
    }
    to = a.spot
  }
  to ??= goal === 'desk' ? { x: homeX(d), feet: d.pos.feet } : seat(plan[goal], a.seat)
  const dx = to.x - a.x
  const dy = to.feet - a.feet
  a.moving = dx !== 0 || dy !== 0
  if (dx) a.dir = Math.sign(dx)
  a.x += Math.sign(dx) * Math.min(Math.abs(dx), WALK)
  a.feet += Math.sign(dy) * Math.min(Math.abs(dy), WALK / 2)
  if (a.x !== to.x || a.feet !== to.feet) return
  if (to === a.path[0]) a.path.shift()
  else if (goal === 'desk') d.away = null // back at its desk
  else if (goal !== 'wander') a.seated = true
  else if (a.rest === Infinity) a.rest = t + 1500 + Math.random() * 3500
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

  // The window's room for the office, which is drawn at `zoom`: W and tall on screen, W / zoom and
  // tall / zoom in the office's own px, which everything else is in.
  const shown = room.parentNode.clientWidth - 40 // main's padding and the room's border (the room narrows if its floor grows)
  const tall = Math.max(MIN_H, Math.floor(innerHeight - room.offsetTop - 24)) // 24: the room's border and main's padding
  // A pod per dev with agents, devs in the order they came in. A pod has room for a desk or two more
  // than its dev has agents, so agents coming and going around a size don't reshuffle the desks.
  const desks = [...agents.values()].sort((a, b) => a.order - b.order)
  const crew = [...new Set(desks.map((d) => d.dev))].sort((a, b) => a.order - b.order)
  for (const dev of crew) {
    const n = desks.filter((d) => d.dev === dev).length
    if (!dev.room || n > dev.room || n < dev.room - 3) dev.room = n + 1
  }
  const rooms = crew.map((dev) => dev.room)
  if (zoomFor(rooms, shown, tall) !== fit) fit = zoomFor(rooms, shown, tall)
  const W = Math.round(shown / fit)
  const open = openWidth(W) // the open office, left of the rooms
  fw = Math.min(DESK_W, open)
  cols = Math.floor(fw / (2 * PW))
  const layoutKey = `${shown}x${tall}@${fit}:${crew.map((dev) => `${dev.order}/${dev.room}`).join()}`
  if (layoutKey !== placedFor) {
    placedFor = layoutKey
    const { pods: laid } = packPods(rooms, { W: open, fw, top: POD_TOP })
    pods = new Map(crew.map((dev, i) => [dev, laid[i]]))
    for (const d of agents.values()) {
      d.pos = null
      if (!d.away?.seated) d.away = null // a walker's path is in the old room's coordinates; it starts over from its desk
    }
  }
  // Desks keep their spot; a newcomer takes the first free one in its dev's pod (floor.js).
  for (const d of desks.filter((d) => !d.pos)) {
    const pod = pods.get(d.dev)
    const taken = new Set(desks.filter((o) => o.dev === d.dev && o.pos).map((o) => o.slot))
    d.slot = 0
    while (taken.has(d.slot)) d.slot++
    d.pos = slot(pod, d.slot)
  }
  // ponytail: past the smallest zoom (zoomFor()), the floor grows instead and the office shrinks to fit, narrower than the page
  const H = Math.max(Math.round(tall / fit), ...[...pods.values()].map((p) => p.top + p.h + EDGE))
  zoom = tall / H
  const plan = floorPlan(open, W, H)

  for (const d of agents.values()) {
    d.inset = fw - cols * 2 * PW
    d.drawn = layout(d)
    if (d.away?.seated) d.main.columns = ROOM_COLS
    for (const m of [d.main, ...d.helpers.values()]) {
      m.sim = step(m.sim, m.columns)
      const mode = modeOf(m.sim)
      if (mode === 'waiting' && !(m.say?.until > m.sim.t)) m.say = { text: any(LINES.waiting), until: m.sim.t + 4000 }
      if (mode === 'idle' && m.sim.t >= m.quipAt) {
        m.say = { text: any(LINES.idle), until: m.sim.t + SAY_MS }
        m.quipAt = m.sim.t + 25_000 + Math.random() * 35_000
      }
    }
    travel(d, plan)
    if (d.away) d.drawn = d.drawn.filter((m) => m !== d.main) // its mascot is out of its desk
    const { feet, x } = d.pos
    const left = `${Math.max(4, Math.round((x + fw - 6) * zoom) - 240)}px` // under the desk and its mascot, full size
    const top = `${Math.round((feet + 6) * zoom)}px`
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
  paint(W, H, env, plan)
  empty.hidden = agents.size > 0
}
setInterval(tick, TICK)

// Fullscreen, for the TV: Chrome before 71 (the TV's is 63) has it only prefixed.
const full = document.getElementById('full')
const page = document.documentElement
const enter = page.requestFullscreen || page.webkitRequestFullscreen
if (enter) {
  full.hidden = false
  full.onclick = () => enter.call(page)
}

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
