// Where desks go on the office floor: a pod per dev, never overlapping; and which room an agent goes to.
// DOM-free, so server/floor.test.mjs can check it and the server can share it.

// An agent that hasn't worked for CHILL_AFTER takes a break in the chill room; one that has worked
// for WAR_AFTER with no break that long moves to the war room. Waiting on its dev counts as not
// working. The server stamps when each did what (server.mjs's stamp()).
export const CHILL_AFTER = 60_000
export const WAR_AFTER = 30 * 60_000
export const roomFor = (a, now) =>
  !a.isWorking
    ? now - a.restSince >= CHILL_AFTER ? 'chill' : null
    : a.activity !== 'waiting' && now - a.busySince >= WAR_AFTER ? 'war' : null

// A desk takes a box: its patch of floor across (fw), and from REACH_UP above its mascot's feet (the
// monitor, the mascot's hops) to REACH_DOWN below them (its nameplate).
export const REACH_UP = 72
export const REACH_DOWN = 26
export const GAP = 10
export const EDGE = 32 // px kept clear between a pod and the room's sides and bottom

// A dev's desks huddle in a pod: rows STEP_Y apart front to back, desks STEP_X apart across, every
// other row half a desk aside, under a LABEL-high strip for the dev's name. Pods keep POD_GAP between
// them, so each dev's agents read as one group.
export const STEP_X = 280
export const STEP_Y = 96
export const LABEL = 26
export const POD_GAP = 64

// A pod of `cols` desks across for `n` desks: its rows, and its size.
export function podShape(n, cols, fw) {
  const rows = Math.max(1, Math.ceil(n / cols))
  return { cols, rows, w: (cols - 1) * STEP_X + (rows > 1 ? STEP_X / 2 : 0) + fw, h: LABEL + REACH_UP + (rows - 1) * STEP_Y + REACH_DOWN }
}

// Desk i of a pod, where its mascot's feet go.
export function slot(pod, i) {
  const row = Math.floor(i / pod.cols)
  return { x: pod.x + (i % pod.cols) * STEP_X + (row % 2) * (STEP_X / 2), feet: pod.top + LABEL + REACH_UP + row * STEP_Y }
}

// The pods, for teams of `sizes` desks in that order, laid in shelves left to right from `top` down a
// floor W wide. Every pod gets the same width in desks (up to its own count): the one that leaves the
// shortest floor. `bottom` is where the lowest pod ends.
export function packPods(sizes, { W, fw, top }) {
  let best = null
  for (let c = 1; c <= 6; c++) {
    const shapes = sizes.map((n) => podShape(n, Math.max(1, Math.min(c, n)), fw))
    if (c > 1 && shapes.some((s) => s.w > W - 2 * EDGE)) break // wider than the floor
    let x = EDGE
    let y = top
    let shelf = 0
    const pods = shapes.map((s) => {
      if (x > EDGE && x + s.w > W - EDGE) {
        x = EDGE
        y += shelf + POD_GAP
        shelf = 0
      }
      const pod = { ...s, x, top: y }
      x += s.w + POD_GAP
      shelf = Math.max(shelf, s.h)
      return pod
    })
    if (!best || y + shelf < best.bottom) best = { pods, bottom: y + shelf }
  }
  return best
}
