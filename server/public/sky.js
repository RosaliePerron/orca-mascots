// What the office windows show: where the sun is over the office's city, and its weather.
// DOM-free, so server/sky.test.mjs can check it.

const RAD = Math.PI / 180

// The sun's elevation in degrees (negative below the horizon), from the usual low-precision solar
// formulas: within a degree or so, plenty to light a room by.
export function sunElevation(ms, lat, lon) {
  const d = ms / 86_400_000 - 10_957.5 // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const e = (23.439 - 0.00000036 * d) * RAD
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24
  const ha = (gmst * 15 + lon) * RAD - ra
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD
}

// WMO weather codes (what Open-Meteo reports) as what falls past the window.
export const kindOf = (code) =>
  code >= 95 ? 'storm' : code >= 85 ? 'snow' : code >= 80 ? 'rain' : code >= 71 ? 'snow'
    : code >= 61 ? 'rain' : code >= 51 ? 'drizzle' : code >= 45 ? 'fog' : 'clear'

export const LABELS = {
  0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'rime fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'dense drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers',
  82: 'violent rain showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm, hail',
  97: 'heavy thunderstorm', 99: 'thunderstorm, hail',
}

// The office's seasonal skin on a day in its city (month 1-12, day 1-31): the holidays from
// December 1 to Epiphany, then each season from about its equinox or solstice.
// ponytail: northern hemisphere only; a PLACE south of the equator would want the seasons flipped
const SEASONS = [[107, 'holidays'], [320, 'winter'], [621, 'spring'], [922, 'summer'], [1201, 'autumn'], [Infinity, 'holidays']]
export const skinOf = (month, day) => SEASONS.find(([until]) => month * 100 + day < until)[1]

const clamp01 = (n) => Math.min(1, Math.max(0, n))

// How the room is lit: daylight 0 (night) to 1, dimmed by cloud and what's falling; `glow` is how
// orange the low sun is; the lamps come on once it's dim enough to need them.
export function lighting(elevation, weather) {
  const sun = clamp01((elevation + 6) / 14) // civil dusk (-6°) to properly up (8°)
  const kind = weather ? kindOf(weather.code) : 'clear'
  const cloud = weather ? clamp01(weather.cloud / 100) : 0
  const gloom = Math.max(cloud * 0.35, kind === 'clear' ? 0 : kind === 'fog' || kind === 'drizzle' ? 0.35 : 0.5)
  const daylight = sun * (1 - gloom)
  return {
    sun,
    daylight,
    cloud,
    kind,
    glow: clamp01(1 - Math.abs(elevation - 2) / 8) * (1 - cloud * 0.7),
    lamps: daylight < 0.55,
  }
}
