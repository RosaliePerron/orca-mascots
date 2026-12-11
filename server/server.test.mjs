// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byTokens, clean, colorOf } from './server.mjs'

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
    tokens: null,
    agents: [{
      key: 't1', label: '<b>hi</b>', isWorking: false, activity: 'working', blip: 'happy', seq: 3,
      helpers: [{ id: 'h', isDone: true, activity: 'working', blip: null, seq: 0 }],
    }],
  })
})

test('devs rank by tokens, most first; unknown counts last', () => {
  const tokensOf = (tokens) => clean({ instanceId: 'a', tokens }).tokens
  assert.deepEqual([1234, 0, -5, 1.5, '9', 2 ** 60].map(tokensOf), [1234, 0, null, null, null, null])
  const devs = [
    { name: 'cy', tokens: null },
    { name: 'bo', tokens: 10 },
    { name: 'al', tokens: 0 },
    { name: 'ana', tokens: 10 },
  ]
  assert.deepEqual(devs.sort(byTokens).map((d) => d.name), ['ana', 'bo', 'al', 'cy'])
})

test('the first instances get distinct colours', () => {
  const hues = Array.from({ length: 8 }, (_, i) => Number(colorOf(i).match(/hsl\((\d+)/)[1]))
  const gaps = hues.flatMap((a, i) => hues.slice(i + 1).map((b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))))
  assert.ok(Math.min(...gaps) >= 20, `hues too close: ${hues}`)
})
