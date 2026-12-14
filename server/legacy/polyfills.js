// What the page calls that Chrome 63 (Samsung Tizen 5.0 TVs) lacks. esbuild lowers syntax, not these.
// Plain ES2015 so it runs anywhere the legacy bundle does; each one only fills a gap.
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    configurable: true,
    writable: true,
    value: function at(i) {
      i = Math.trunc(i) || 0
      if (i < 0) i += this.length
      return i < 0 || i >= this.length ? undefined : this[i]
    },
  })
}
if (!Array.prototype.flat) {
  Object.defineProperty(Array.prototype, 'flat', {
    configurable: true,
    writable: true,
    value: function flat(depth) {
      const d = depth === undefined ? 1 : Math.trunc(depth) || 0
      return this.reduce((out, x) => out.concat(Array.isArray(x) && d > 0 ? x.flat(d - 1) : [x]), [])
    },
  })
}
if (!Array.prototype.flatMap) {
  Object.defineProperty(Array.prototype, 'flatMap', {
    configurable: true,
    writable: true,
    value: function flatMap(fn, self) {
      return this.map(fn, self).flat(1)
    },
  })
}
if (!Object.fromEntries) {
  Object.defineProperty(Object, 'fromEntries', {
    configurable: true,
    writable: true,
    value: function fromEntries(entries) {
      const o = {}
      for (const [k, v] of entries) o[k] = v
      return o
    },
  })
}
