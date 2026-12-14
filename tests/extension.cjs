const { chromium } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const folder = fs.mkdtempSync('/tmp/df-')
const extension = path.resolve('extension')
const manifestDir = path.join(folder, 'NativeMessagingHosts')
fs.mkdirSync(manifestDir)
const host = path.join(folder, 'net.imput.helium')
fs.copyFileSync('build/test-host', host)
fs.chmodSync(host, 0o700)
fs.writeFileSync(
  path.join(manifestDir, 'local.dayfold.bridge.json'),
  JSON.stringify({
    name: 'local.dayfold.bridge',
    description: 'Isolated test',
    type: 'stdio',
    path: host,
    allowed_origins: ['chrome-extension://phdbapfkhohegoodkpplhapjhjdjhmal/'],
  }),
)
const listener = spawn('python3', [
  '-u',
  '-c',
  `
import socket,sys
s=socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM)
s.bind(sys.argv[1]+'/activity.sock')
while True:print(s.recv(8192).decode())
`,
  folder,
])
const packets = []
require('node:readline')
  .createInterface({ input: listener.stdout })
  .on('line', (line) => packets.push(JSON.parse(line)))
listener.stderr.pipe(process.stderr)
let context
async function run() {
  context = await chromium.launchPersistentContext(folder, {
    executablePath: process.env.HELIUM || '/Applications/Helium.app/Contents/MacOS/Helium',
    headless: true,
    env: { ...process.env, DAYFOLD_TEST_ROOT: folder },
    args: [
      '--headless=new',
      '--disable-extensions-except=' + extension,
      '--load-extension=' + extension,
      '--no-first-run',
      '--disable-background-networking',
    ],
  })
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 6000 }))
  console.log(worker.url())
  const icons = await worker.evaluate(async () => {
    const manifest = api.runtime.getManifest()
    const dimensions = {}
    for (const [size, file] of Object.entries(manifest.icons)) {
      const bitmap = await createImageBitmap(await (await fetch(api.runtime.getURL(file))).blob())
      dimensions[size] = [bitmap.width, bitmap.height]
      bitmap.close()
    }
    return { dimensions, toolbar: manifest.action.default_icon }
  })
  for (const size of [16, 32, 48, 128]) {
    assert.deepEqual(icons.dimensions[size], [size, size])
    if (size <= 48) assert.equal(icons.toolbar[size], 'icons/sun-' + size + '.png')
  }
  console.log('Verified extension and toolbar icons in the running browser')
  await context.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `
  <div><video muted autoplay width="400" height="250"></video></div><canvas></canvas>
  <script>
    if(location.hostname==='dayfold.example' && location.pathname==='/private'){
      const canvas=document.querySelector('canvas'),v=document.querySelector('video')
      const ctx=canvas.getContext('2d')
      setInterval(()=>{if(!window.stalled)ctx.fillRect(0,0,20,20)},100)
      v.srcObject=canvas.captureStream(10)
    }
  </script>`,
    }),
  )
  const p = await context.newPage()
  await p.goto('https://dayfold.example/private?secret=123')
  await p.bringToFront()
  async function waitFor(test) {
    for (let i = 0; i < 60; i++) {
      if (test()) return
      await p.waitForTimeout(100)
    }
    console.log(
      p.url(),
      'Video state',
      await p.evaluate(() => [
        document.visibilityState,
        document.querySelector('video').readyState,
        document.querySelector('video').paused,
      ]),
    )
    console.log(
      'Packets',
      JSON.stringify(packets.slice(-2)),
      'worker',
      await worker.evaluate(async () => [running, !!port, await api.windows.getAll()]),
    )
    throw Error('Timed out waiting for browser signal')
  }
  await waitFor(() =>
    packets.some((r) =>
      r.pages.some((page) => page.focused && page.video && page.domain === 'dayfold.example'),
    ),
  )
  assert.equal(packets.at(-1).browser, 'net.imput.helium')
  assert.ok(!JSON.stringify(packets).includes('secret'))
  const cases = await worker.evaluate(async () => {
    const w = await api.windows.getLastFocused()
    const pending = { url: '', pendingUrl: 'https://dayfold.example/next' }
    return [
      (await describe(w, pending))?.domain,
      Boolean(await describe(w, { ...pending, incognito: true })),
      Boolean(await describe(w, { ...pending, url: 'chrome://settings/' })),
      Boolean(await describe(w, { ...pending, pendingUrl: 'https://different.example/' })),
      Boolean(await describe({ ...w, focused: false }, pending)),
      Boolean(await describe({ ...w, id: -2 }, pending)),
    ]
  })
  assert.deepEqual(cases, ['dayfold.example', false, false, false, false, false])
  // Read the initial tab as it is created. A fast browser may
  // have already committed the navigation by the next test-runner tick.
  const mark = packets.length
  const opened = context.waitForEvent('page')
  const loading = await worker.evaluate(async () => {
    const tab = await api.tabs.create({ url: 'https://dayfold.example/next?secret=456', active: true })
    return !tab.url && Boolean(tab.pendingUrl)
  })
  assert.ok(loading, 'observed the new tab before commit')
  const next = await opened
  await next.waitForLoadState()
  await waitFor(
    () =>
      packets.length > mark &&
      packets.at(-1).pages.some((page) => page.focused && !page.video && page.domain === 'dayfold.example'),
  )
  for (let i = 0; i < 4; i++) {
    await p.bringToFront()
    await waitFor(() => packets.at(-1).pages.some((page) => page.focused && page.video))
    await next.bringToFront()
    await waitFor(() => packets.at(-1).pages.some((page) => page.focused && !page.video))
  }
  await next.close()
  await p.bringToFront()
  await waitFor(() => packets.at(-1).pages.some((page) => page.focused && page.video))
  assert.ok(
    packets
      .slice(mark)
      .every((packet) => packet.pages.some((page) => page.focused && page.domain === 'dayfold.example')),
    'same-site switches should never send an empty focus report',
  )
  console.log('Passed same-site loading and repeated switches between playing and non-playing tabs')
  const extra = await worker.evaluate(async () => {
    await api.windows.update((await api.windows.getLastFocused()).id, {
      width: 500,
      height: 500,
      left: 0,
      top: 0,
    })
    const w = await api.windows.create({
      left: 550,
      top: 0,
      width: 500,
      height: 500,
      url: 'https://other.example/',
      focused: true,
      type: 'normal',
    })
    return w.id
  })
  await p.waitForTimeout(500)
  await waitFor(() => packets.at(-1).pages.some((page) => page.domain === 'other.example' && page.focused))
  const backgroundStart = packets.length
  await waitFor(() => packets.length >= backgroundStart + 2)
  assert.ok(
    packets
      .slice(backgroundStart)
      .every(
        (packet) =>
          packet.pages.length === 1 && packet.pages[0].domain === 'other.example' && !packet.pages[0].video,
      ),
  )
  assert.ok(
    packets.every(
      (packet) =>
        packet.pages.length <= 1 && packet.pages.every((page) => page.focused && !('player' in page)),
    ),
  )
  console.log('Passed single focused website reporting with a video running in an unfocused window')
  await worker.evaluate(async (id) => api.windows.remove(id), extra)
  await p.bringToFront()
  await p.evaluate(() => document.querySelector('video').pause())
  await waitFor(() => packets.at(-1).pages.some((page) => page.focused && !page.video))
  await p.evaluate(() => document.querySelector('video').play())
  const playing = () => packets.at(-1).pages.some((page) => page.video && page.domain === 'dayfold.example')
  await waitFor(playing)
  await p.locator('video').evaluate((v) => (v.parentElement.style.opacity = '0'))
  await waitFor(() => !playing())
  await p.locator('video').evaluate((v) => v.parentElement.removeAttribute('style'))
  await waitFor(playing)
  await p.evaluate(() => (window.stalled = true))
  await waitFor(() => !playing())
  await p.evaluate(() => (window.stalled = false))
  await waitFor(playing)
  console.log('Passed invisible containers and a stalled media stream')
  for (const style of [
    'opacity:0',
    'display:none',
    'width:80px;height:40px',
    'position:fixed;left:-600px;top:0',
  ]) {
    await p.locator('video').evaluate((v, style) => (v.style.cssText = style), style)
    await waitFor(() => !playing())
    await p.locator('video').evaluate((v) => v.removeAttribute('style'))
    await waitFor(playing)
  }
  const tab = await context.newPage()
  await tab.goto('https://second.example/test')
  await waitFor(() => packets.at(-1).pages.some((page) => page.focused && page.domain === 'second.example'))
  assert.ok(!playing(), 'a background tab cannot count as visible')
  await tab.goto('about:blank')
  await waitFor(() => packets.at(-1).pages.length === 0)
  assert.ok(!JSON.stringify(packets).includes('secret'))
  console.log(
    'Passed native messaging, hostname redaction, tab switches, internal pages, muted playback, pause/resume, hidden, offscreen and tiny videos',
  )
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (context) await context.close()
    listener.kill()
    fs.rmSync(folder, { recursive: true, force: true })
  })
