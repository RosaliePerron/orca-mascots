// Where desks go on the office floor: scattered, never overlapping; and which room an agent goes to.
// DOM-free, so server/floor.test.mjs can check it and the server can share it.

// An agent that hasn't worked for CHILL_AFTER takes a break in the chill room; one that has worked
// for WAR_AFTER with no break that long moves to the war room. Waiting on its dev counts as not
// working. The server stamps when each did what (server.mjs's stamp()).
export const CHILL_AFTER = 60_000
export const WAR_AFTER = 10 * 60_000
export const roomFor = (a, now) =>
  !a.isWorking
    ? now - a.restSince >= CHILL_AFTER ? 'chill' : null
    : a.activity !== 'waiting' && now - a.busySince >= WAR_AFTER ? 'war' : null

// A desk takes a box: its patch of floor across (fw), and from REACH_UP above its mascot's feet (the
// monitor, the mascot's hops) to REACH_DOWN below them (its nameplate). Boxes keep GAP between them.
export const REACH_UP = 72
export const REACH_DOWN = 26
export const GAP = 10
export const EDGE = 32 // px kept clear between a desk and the room's sides and bottom
const TALL = REACH_UP + REACH_DOWN + GAP

export const clear = (a, b, fw) => Math.abs(a.x - b.x) >= fw + GAP || Math.abs(a.feet - b.feet) >= TALL

// A seeded random number generator (mulberry32): the same agent gets the same spot.
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// The floor as cells a desk each: `cols` across W, `rows` of feet from `top` to what fits above
// `bottom`. A cell is at least a desk's box and its gap, so a desk anywhere in one is clear of the
// desks in the others: the floor takes exactly cols * rows desks.
export function grid({ W, fw, top, bottom }) {
  const edge = Math.max(0, Math.floor(Math.min(EDGE, (W - fw) / 2))) // a narrow room gives up its margin before a desk overflows
  const cols = Math.max(1, Math.floor((W - 2 * edge + GAP) / (fw + GAP)))
  const span = Math.max(0, bottom - REACH_DOWN - EDGE - top) // where feet can go
  const rows = Math.max(1, Math.floor((span + TALL) / TALL))
  return { edge, cols, rows, cw: (W - 2 * edge + GAP) / cols, rh: (span + TALL) / rows }
}

// A spot clear of every other desk, with feet between `top` and what fits above `bottom`: of the free
// cells, the one farthest from the others (best-candidate sampling), somewhere in it, so a few desks
// spread out over the floor. When every cell is taken, the floor grows a desk deeper until one is free.
export function findSpot(seed, others, { W, fw, top, bottom }) {
  const rnd = seeded(seed)
  for (let floor = bottom; ; floor += TALL) {
    const { edge, cols, rows, cw, rh } = grid({ W, fw, top, bottom: floor })
    const cells = [...Array(cols * rows).keys()]
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[cells[i], cells[j]] = [cells[j], cells[i]] // a seeded shuffle: ties go to a random cell
    }
    let best = null
    let bestScore = -1
    for (const k of cells) {
      // 1px less play than the cell has, so rounding never brings two desks closer than GAP
      const spot = {
        x: Math.round(edge + (k % cols) * cw + rnd() * Math.max(0, cw - fw - GAP - 1)),
        feet: Math.round(top + Math.floor(k / cols) * rh + rnd() * Math.max(0, rh - TALL - 1)),
      }
      if (!others.every((o) => clear(o, spot, fw))) continue
      const score = Math.min(Infinity, ...others.map((o) => Math.max(Math.abs(o.x - spot.x) / fw, Math.abs(o.feet - spot.feet) / TALL)))
      if (score > bestScore) [best, bestScore] = [spot, score]
    }
    if (best) return best
  }
}
