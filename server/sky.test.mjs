// node --test server/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindOf, lighting, skinOf, sunElevation } from './public/sky.js'

const QC = [46.8139, -71.208]

test("the sun over Québec City: about 20° at noon on the winter solstice, 66° in June, down at midnight", () => {
  const near = (got, want) => assert.ok(Math.abs(got - want) < 1.5, `${got.toFixed(1)}° vs ${want}°`)
  near(sunElevation(Date.parse('2026-12-21T12:00:00-05:00'), ...QC), 19.7)
  near(sunElevation(Date.parse('2026-06-21T13:00:00-04:00'), ...QC), 66.6)
  assert.ok(sunElevation(Date.parse('2026-12-21T00:00:00-05:00'), ...QC) < -50)
  // Sunrise in Québec on Dec 21 is about 7:30: just below the horizon at 7:00, up by 8:30.
  assert.ok(sunElevation(Date.parse('2026-12-21T07:00:00-05:00'), ...QC) < 0)
  assert.ok(sunElevation(Date.parse('2026-12-21T08:30:00-05:00'), ...QC) > 0)
})

test('weather dims the day and turns the lamps on', () => {
  assert.equal(kindOf(73), 'snow')
  assert.equal(kindOf(95), 'storm')
  assert.equal(kindOf(2), 'clear')
  const clear = lighting(30, { code: 0, cloud: 0 })
  const snowy = lighting(30, { code: 75, cloud: 100 })
  assert.equal(clear.lamps, false)
  assert.ok(snowy.daylight < clear.daylight)
  assert.equal(snowy.lamps, true)
  assert.equal(lighting(-20, null).lamps, true)
})

test('the skin follows the calendar: holidays through Epiphany, then the seasons', () => {
  const want = { '12-1': 'holidays', '12-14': 'holidays', '1-6': 'holidays', '1-7': 'winter', '3-19': 'winter', '3-20': 'spring', '6-24': 'summer', '9-22': 'autumn', '10-31': 'autumn', '11-30': 'autumn' }
  for (const [md, skin] of Object.entries(want)) assert.equal(skinOf(...md.split('-').map(Number)), skin, md)
})
