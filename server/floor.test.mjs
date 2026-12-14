// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EDGE, packPods, POD_GAP, REACH_DOWN, REACH_UP, slot, STEP_X, STEP_Y } from './public/floor.js'

const apart = (a, b) => a.x + a.w + POD_GAP <= b.x || b.x + b.w + POD_GAP <= a.x || a.top + a.h + POD_GAP <= b.top || b.top + b.h + POD_GAP <= a.top

test('pods keep a gap between them and stay on the floor, at any width', () => {
  for (const W of [2400, 1566, 900, 400]) {
    const fw = Math.min(368, W)
    for (const sizes of [[1], [3, 1, 2], [11, 11, 11, 11], [12, 1, 6, 2, 9]]) {
      const { pods, bottom } = packPods(sizes, { W, fw, top: 94 })
      pods.forEach((p, i) => {
        assert.ok(p.x >= EDGE && (p.x + p.w <= W - EDGE || p.cols === 1), `pod ${i} within the sides at width ${W}`)
        assert.ok(p.top >= 94 && p.top + p.h <= bottom, `pod ${i} between the top and the bottom`)
        for (const [j, q] of pods.entries()) if (j < i) assert.ok(apart(p, q), `pods ${j} and ${i} too close at width ${W}`)
      })
    }
  }
})

test("a pod has a desk for each of its dev's agents, all inside it and none on another", () => {
  for (const n of [1, 2, 3, 7, 11]) {
    const { pods } = packPods([n], { W: 1566, fw: 368, top: 94 })
    const p = pods[0]
    const desks = Array.from({ length: n }, (_, i) => slot(p, i))
    for (const [i, d] of desks.entries()) {
      assert.ok(d.x >= p.x && d.x + 368 <= p.x + p.w, `desk ${i} of ${n} inside its pod across`)
      assert.ok(d.feet - REACH_UP >= p.top && d.feet + REACH_DOWN <= p.top + p.h, `desk ${i} of ${n} inside its pod front to back`)
      for (const [j, e] of desks.entries()) {
        if (j < i) assert.ok(Math.abs(d.feet - e.feet) >= STEP_Y || Math.abs(d.x - e.x) >= STEP_X, `desks ${j} and ${i} of ${n} on each other`)
      }
    }
  }
})

test("a dev's desks are next to each other: each one a step from another", () => {
  const { pods } = packPods([10, 10, 10, 10], { W: 1566, fw: 368, top: 94 })
  for (const p of pods) {
    const desks = Array.from({ length: 10 }, (_, i) => slot(p, i))
    for (const d of desks) {
      const near = Math.min(...desks.filter((e) => e !== d).map((e) => Math.max(Math.abs(d.x - e.x) / STEP_X, Math.abs(d.feet - e.feet) / STEP_Y)))
      assert.ok(near <= 1, `a desk ${near} steps from its nearest teammate`)
    }
  }
})
