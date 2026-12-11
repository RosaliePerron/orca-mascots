// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clean, colorOf } from './server.mjs'

test('reports are rebuilt from known fields only', () => {
  assert.equal(clean({ instanceId: '../etc', agents: [] }), null)
  assert.equal(clean(null), null)
  const r = clean({
    instanceId: 'abc-1',
    name: 'x'.repeat(99),
    evil: true,
    agents: [
      { key: 't1', label: '<b>hi</b>', isWorking: 'yes', activity: 'rm -rf', blip: 'happy', seq: 3, helpers: [{ id: 'h', isDone: true }, {}] },
      { label: 'no key' },
    ],
  })
  assert.deepEqual(r, {
    id: 'abc-1',
    name: 'x'.repeat(40),
    agents: [{
      key: 't1', label: '<b>hi</b>', isWorking: false, activity: 'working', blip: 'happy', seq: 3,
      helpers: [{ id: 'h', isDone: true, activity: 'working', blip: null, seq: 0 }],
    }],
  })
})

test('the first instances get distinct colours', () => {
  const hues = Array.from({ length: 8 }, (_, i) => Number(colorOf(i).match(/hsl\((\d+)/)[1]))
  const gaps = hues.flatMap((a, i) => hues.slice(i + 1).map((b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))))
  assert.ok(Math.min(...gaps) >= 20, `hues too close: ${hues}`)
})
