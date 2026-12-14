const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const model = {}
vm.runInNewContext(fs.readFileSync('site/dashboard/data.js', 'utf8'), model)
const focus = { app: 'A', site: '', kind: 'focus', display: 'Display 1' }
const browser = { app: 'Helium', site: 'b.example', kind: 'focus', display: 'Display 2' }
const rows = [
  { from: 0, to: 2400000, value: focus },
  { from: 2400000, to: 3600000, value: browser },
]
assert.equal(model.union(rows), 3600000)
assert.equal(model.union([...rows, rows[1]]), 3600000)
assert.equal(model.format(3599999), '1h 0s')
assert.equal(model.format(3601500), '1h 2s')
assert.equal(model.rank(rows, (v) => v.app)[1].time, 1200000)
for (let i = 0; i < 10; i++) {
  const day = model.example(0, i)
  assert.ok(day.length > 10)
  assert.ok(day.every((r, j) => r.value.kind === 'focus' && r.to > r.from && (!j || r.from >= day[j - 1].to)))
  assert.equal(
    model.union(day),
    day.reduce((t, r) => t + (r.to - r.from), 0),
  )
}
for (const day of [23, 24, 25]) {
  const size = (day * 3600000) / 48
  const bins = model.buckets(rows, 0, day * 3600000, size)
  assert.equal(bins.length, 48)
  assert.equal(
    bins.reduce((sum, b) => sum + (b.get('A') || 0), 0),
    2400000,
  )
}
console.log('Passed foreground-only sample timelines, rounding and daylight saving day lengths')
