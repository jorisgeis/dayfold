const vm = require('node:vm'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const model = {}
vm.runInNewContext(fs.readFileSync('site/dashboard/data.js', 'utf8'), model)
const focus = { app: 'A', site: '', kind: 'focus' }
const side = { app: 'B', site: 'b.example', kind: 'side' }
const rows = [
  { from: 0, to: 3600000, value: focus },
  { from: 1800000, to: 3600000, value: side },
  { from: 2700000, to: 3600000, value: side },
]
assert.equal(model.union(rows), 3600000)
assert.equal(model.union(rows.slice(1)), 1800000)
assert.equal(model.format(3599999), '1h 0s')
assert.equal(model.format(3601500), '1h 2s')
assert.equal(model.rank(rows, (v) => v.app)[1].time, 1800000)
for (const day of [23, 24, 25]) {
  const size = (day * 3600000) / 48
  const bins = model.buckets(rows, 0, day * 3600000, size)
  assert.equal(bins.length, 48)
  assert.equal(
    bins.reduce((sum, b) => sum + (b.get('A') || 0), 0),
    3600000,
  )
}
console.log('Passed overlapping videos, rounding and daylight saving day lengths')
