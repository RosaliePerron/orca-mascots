// node --test server/legacy/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

// A realm as Chrome 63 has it: the functions the polyfills fill in are taken out first.
const old = () => {
  const realm = runInNewContext(
    'delete Array.prototype.at; delete Array.prototype.flat; delete Array.prototype.flatMap; delete Object.fromEntries; this',
  )
  runInNewContext(readFileSync(new URL('./polyfills.js', import.meta.url), 'utf8'), realm)
  return realm
}

test('the polyfills give an old browser what the page calls', () => {
  const r = runInNewContext(
    `({
      at: [[1, 2, 3].at(0), [1, 2, 3].at(-1), [1, 2, 3].at(3), [1, 2, 3].at(-4), [1, 2, 3].at(1.7)],
      flat: [[1, [2, [3]]].flat(), [1, [2, [3]]].flat(2), [[], [4]].flat()],
      flatMap: [1, 2].flatMap((x) => [x, [x * 10]]),
      fromEntries: Object.fromEntries([['a', 1], ['b', 2]]),
    })`,
    old(),
  )
  assert.deepEqual(JSON.parse(JSON.stringify(r)), {
    at: [1, 3, null, null, 2],
    flat: [[1, 2, [3]], [1, 2, 3], [4]],
    flatMap: [1, [10], 2, [20]],
    fromEntries: { a: 1, b: 2 },
  })
})

test('the polyfills leave a browser that has these functions alone', () => {
  const realm = runInNewContext('this')
  const at = runInNewContext('Array.prototype.at', realm)
  runInNewContext(readFileSync(new URL('./polyfills.js', import.meta.url), 'utf8'), realm)
  assert.equal(runInNewContext('Array.prototype.at', realm), at)
  assert.equal(runInNewContext('Object.keys(Array.prototype).length', realm), 0)
})
