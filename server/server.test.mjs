// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roomFor } from './public/floor.js'
import { byTokens, clean, colorOf, mergeByName, stamp } from './server.mjs'

test("a dev's Orcas show as one dev: first-seen id and colour, every agent, tokens added up", () => {
  const plugin = { id: 'win', name: 'Ana', color: 'c0', tokens: 500, agents: [] }
  const bridge = { id: 'wsl', name: 'Ana', color: 'c2', tokens: null, agents: [{ key: 'p1' }, { key: 'p2' }] }
  const laptop = { id: 'lap', name: 'Ana', color: 'c3', tokens: 20, agents: [{ key: 't1' }] }
  const bo = { id: 'bo', name: 'Bo', color: 'c1', tokens: null, agents: [{ key: 't9' }] }
  assert.deepEqual(mergeByName([plugin, bo, bridge, laptop]), [
    { id: 'win', name: 'Ana', color: 'c0', tokens: 520, agents: [{ key: 'p1' }, { key: 'p2' }, { key: 't1' }] },
    bo,
  ])
  assert.equal(mergeByName([bridge, plugin])[0].tokens, 500)
  assert.equal(mergeByName([bridge, { ...bridge, id: 'x' }])[0].tokens, null)
  assert.deepEqual(plugin.agents, [])
})

test('a minute without work sends an agent to the chill room; ten minutes of work with no such break, to the war room', () => {
  const M = 60_000
  let agents = []
  const at = (t, isWorking, activity = 'working') => (agents = stamp([{ key: 'k', isWorking, activity }], agents, t))
  const room = (t) => roomFor(agents[0], t)
  at(0, false)
  assert.equal(room(M - 1), null)
  assert.equal(room(M), 'chill')
  at(M, true)
  assert.equal(room(10 * M), null)
  at(9 * M, false)
  at(9 * M + 30_000, true) // half a minute between turns: the same stretch
  assert.equal(room(11 * M), 'war')
  at(12 * M, true, 'waiting')
  assert.equal(room(30 * M), null) // waiting on its dev: it wanders, in no room
  at(14 * M, true) // two minutes waiting: a break, the stretch starts over
  assert.equal(room(23 * M), null)
  assert.equal(room(24 * M), 'war')
})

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
