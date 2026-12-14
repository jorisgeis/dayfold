const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

// Reproduce a macOS handoff where the "last focused" window still points at
// the previous display. No browser, profile or real web history is needed.
const previous = { id: 1, focused: false }
const current = { id: 2, focused: true, left: 0, top: 0, width: 800, height: 600 }
let windows = [previous, current]
let last = previous
let tab = { id: 3, url: 'https://work.example/project?secret=hidden' }
const queries = []
const probes = []
const event = { addListener() {} }
const chrome = {
  action: { onClicked: event },
  alarms: { onAlarm: event, create() {} },
  runtime: {
    connectNative: () => ({ onMessage: event, onDisconnect: event, postMessage() {} }),
  },
  windows: {
    onFocusChanged: event,
    onRemoved: event,
    getLastFocused: async () => last,
    async getAll(options) {
      assert.equal(options.populate, false)
      return windows
    },
  },
  tabs: {
    onActivated: event,
    onUpdated: event,
    async query(options) {
      queries.push(options.windowId)
      assert.equal(options.active, true)
      return [tab]
    },
    async sendMessage(id) {
      probes.push(id)
      return false
    },
  },
}
const worker = vm.createContext({ chrome, URL, setTimeout, clearTimeout })
vm.runInContext(fs.readFileSync('extension/background.js', 'utf8'), worker)

async function run() {
  const snapshot = async () => {
    const { w, tab } = await worker.selection()
    return worker.describe(w, tab)
  }
  const page = await snapshot()
  assert.equal(page.domain, 'work.example')
  assert.ok(!JSON.stringify(page).includes('secret'))
  assert.deepEqual(queries, [2])
  assert.deepEqual(probes, [3])

  for (const other of [{ focused: false }, { incognito: true }, { state: 'minimized' }]) {
    windows = [previous, { ...current, ...other }]
    assert.equal(await snapshot(), undefined)
  }
  assert.deepEqual(queries, [2], 'never query the tabs of inactive, private or minimized windows')

  windows = [current]
  for (const ignored of [
    { ...tab, incognito: true },
    { url: 'chrome://settings/' },
    { url: 'file:///local' },
  ]) {
    tab = ignored
    assert.equal(await snapshot(), undefined)
  }
  assert.deepEqual(probes, [3], 'only probe the focused, supported tab')

  // Some Chromium builds mark two windows focused while opening a new one.
  // In that case the last focused window disambiguates the active tab.
  windows = [{ ...previous, focused: true }, current]
  last = current
  tab = { id: 4, url: 'https://other.example/next' }
  assert.equal((await snapshot()).domain, 'other.example')
  assert.equal(queries.at(-1), current.id)
  console.log('Passed browser focus handoff, private and internal pages, and hostname filtering')
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
