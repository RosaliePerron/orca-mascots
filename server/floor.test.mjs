// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clear, EDGE, findSpot, grid, REACH_DOWN, REACH_UP } from './public/floor.js'

test('desks never overlap, at any width, however many there are', () => {
  for (const W of [1240, 900, 700, 358]) {
    const fw = Math.min(368, W)
    const placed = []
    for (let i = 0; i < 30; i++) {
      const spot = findSpot((i * 2654435761) >>> 0, placed, { W, fw, top: 190, bottom: 560 })
      const edge = Math.floor(Math.min(EDGE, (W - fw) / 2))
      assert.ok(spot.x >= edge && spot.x + fw <= W - edge, `desk ${i} within ${edge}px of a side at width ${W}`)
      assert.ok(spot.feet - REACH_UP >= 190 - REACH_UP, `desk ${i} into the wall`)
      for (const [j, o] of placed.entries()) {
        const boxesApart = o.x + fw <= spot.x || spot.x + fw <= o.x || o.feet + REACH_DOWN <= spot.feet - REACH_UP || spot.feet + REACH_DOWN <= o.feet - REACH_UP
        assert.ok(boxesApart && clear(o, spot, fw), `desks ${j} and ${i} overlap at width ${W}`)
      }
      placed.push(spot)
    }
  }
})

test('the same agent lands on the same spot', () => {
  const opts = { W: 1240, fw: 368, top: 190, bottom: 560 }
  assert.deepEqual(findSpot(42, [], opts), findSpot(42, [], opts))
})

test('the floor takes as many desks as its grid has cells before it grows', () => {
  for (const [W, bottom] of [[1566, 996], [810, 636], [358, 400]]) {
    const opts = { W, fw: Math.min(368, W), top: 190, bottom }
    const { cols, rows } = grid(opts)
    const placed = []
    for (let i = 0; i < cols * rows; i++) placed.push(findSpot((i * 2654435761) >>> 0, placed, opts))
    assert.ok(placed.every((p) => p.feet + REACH_DOWN + EDGE <= bottom), `${cols * rows} desks fit at width ${W}`)
  }
})
