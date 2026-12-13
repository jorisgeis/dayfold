const { chromium } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path')
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const base = fs.mkdtempSync('/tmp/df-')
const root = path.join(base, 'Dayfold')
const env = { ...process.env, DAYFOLD_TEST_ROOT: root }
const log = []
let app, context, worker
function record(name, data = {}) {
  log.push({ name, ...data })
  console.log(name, data)
}
async function wait(test, label, timeout = 9000) {
  const end = Date.now() + timeout
  do {
    const value = await test()
    if (value) return value
    await delay(80)
  } while (Date.now() < end)
  throw new Error('Timed out waiting for ' + label)
}
function launch() {
  app = spawn('build/qa/DayfoldQA.app/Contents/MacOS/Dayfold', [], {
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
}
async function cmd(action, fields = {}) {
  await wait(() => fs.existsSync(root), 'app folder')
  fs.writeFileSync(root + '/pending', JSON.stringify({ action, ...fields }))
  fs.renameSync(root + '/pending', root + '/command.json')
  await wait(() => fs.existsSync(root + '/reply.json'), action + ' ' + JSON.stringify(fields))
  const data = JSON.parse(fs.readFileSync(root + '/reply.json'))
  fs.unlinkSync(root + '/reply.json')
  return data.result
}
const state = () => cmd('state')
const view = () => cmd('view')
const click = async (selector) => {
  assert.ok(await cmd('click', { selector }), selector)
  await delay(120)
}
const nav = (name) => click('nav [data-nav="' + name + '"]')
const menu = (index) => cmd('menu', { index: String(index) })
async function quit() {
  const exiting = new Promise((resolve) => app.once('exit', resolve))
  fs.writeFileSync(root + '/pending', JSON.stringify({ action: 'menu', index: '2' }))
  fs.renameSync(root + '/pending', root + '/command.json')
  await wait(() => app.exitCode !== null, 'quit')
  assert.equal(await exiting, 0)
  if (fs.existsSync(root + '/reply.json')) fs.unlinkSync(root + '/reply.json')
}
async function lab() {
  launch()
  assert.equal((await state()).running, false)
  await click('.empty button')
  assert.equal((await state()).running, true)
  await nav('Settings')
  await click('[data-action="setup"]')
  const extension = root + '/Dayfold Extension'
  const profile = base + '/net.imput.helium'
  for (const dir of [profile, base + '/Google/Chrome']) {
    const info = JSON.parse(fs.readFileSync(dir + '/NativeMessagingHosts/local.dayfold.bridge.json'))
    fs.accessSync(info.path, fs.constants.X_OK)
  }
  record('Settings installed both browser manifests and executable helpers in the isolated profile')
  const screens = await cmd('displays')
  record('macOS display bounds', { screens })
  assert.ok(screens.length >= 2)
  await nav('Overview')
  await cmd('hide')
  assert.equal((await state()).visible, false)
  context = await chromium.launchPersistentContext(profile, {
    executablePath: '/Applications/Helium.app/Contents/MacOS/Helium',
    env,
    headless: false,
    viewport: null,
    args: [
      '--disable-extensions-except=' + extension,
      '--load-extension=' + extension,
      '--no-first-run',
      '--disable-background-networking',
      '--window-size=780,570',
    ],
  })
  worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 8000 }))
  await context.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<style>body{background:#e8f0f3;font:20px system-ui;padding:20px}</style>
 <h2>Dayfold • Display test</h2><p></p><video width="440" height="250" autoplay muted></video><canvas style="display:none" width="440" height="250"></canvas>
 <script>
 document.querySelector('p').textContent=location.hostname
 const canvas=document.querySelector('canvas'),v=document.querySelector('video')
 const ctx=canvas.getContext('2d')
 setInterval(()=>{ctx.fillStyle='#32465b';ctx.fillRect(0,0,440,250);ctx.fillStyle='#ffc197';ctx.fillRect(0,0,Date.now()/10%440,250)},100)
 if(location.hostname==='video.example')v.srcObject=canvas.captureStream(12);else v.remove()
 </script>`,
    }),
  )
  const focus = await context.newPage()
  await focus.goto('https://work.example/project?secret=hidden')
  await focus.bringToFront()
  const win = await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id)
  const move = (id, screen) =>
    worker.evaluate(
      async ({ id, screen }) =>
        chrome.windows.update(id, {
          left: screen[0] + 110,
          top: screen[1] + 120,
          width: 840,
          height: 640,
          focused: true,
        }),
      { id, screen },
    )
  await move(win, screens[0])
  await wait(async () => (await state()).connected, 'native host connection')
  const video = await context.newPage()
  await video.goto('https://video.example/watch')
  const second = await worker.evaluate(async () => {
    const tab = (await chrome.tabs.query({ url: 'https://video.example/*' }))[0]
    return (await chrome.windows.create({ tabId: tab.id, type: 'normal', width: 840, height: 640 })).id
  })
  await move(second, screens[1])
  await video.waitForFunction(() => document.querySelector('video')?.readyState >= 3, null, { timeout: 5000 })
  await move(win, screens[0])
  await focus.bringToFront()
  await delay(1400)
  const layout = await worker.evaluate(async () =>
    (await chrome.windows.getAll()).map((w) => [w.left, w.top, w.width, w.height, w.focused]),
  )
  record('Helium windows', { layout })
  const begin = Date.now()
  await delay(4400)
  const both = await state()
  const matches = (s, site, kind, display) =>
    s.rows.filter((r) => r.site === site && r.kind === kind && r.display === display)
  const elapsed = (rows) =>
    rows.reduce(
      (total, row) => total + Math.max(0, Math.min(row.to, begin + 4000) - Math.max(row.from, begin)),
      0,
    )
  const pausedAt = await video.evaluate(() => {
    document.querySelector('video').pause()
    return Date.now()
  })
  await delay(1400)
  const after = await state()
  const work = elapsed(matches(after, 'work.example', 'focus', 'Display 1'))
  const side = elapsed(matches(after, 'video.example', 'side', 'Display 2'))
  const foreground = elapsed(after.rows.filter((r) => r.kind === 'focus' && r.display === 'Display 1'))
  record('Concurrent four-second window', { foreground, work, side, idle: both.idle })
  assert.ok(matches(after, 'work.example', 'focus', 'Display 1').length)
  assert.equal(foreground, 4000)
  assert.equal(side, 4000)
  const last = matches(after, 'video.example', 'side', 'Display 2').at(-1).to
  await delay(1200)
  assert.equal(matches(await state(), 'video.example', 'side', 'Display 2').at(-1).to, last)
  const pauseLatency = last - pausedAt
  record('Paused player stopped accumulating time', { pauseLatency })
  assert.ok(Math.abs(pauseLatency) < 1000, 'expected player pause within a second')
  await video.evaluate(() => document.querySelector('video').play())
  await wait(
    async () => matches(await state(), 'video.example', 'side', 'Display 2').at(-1).to > last,
    'resumed video',
  )
  await worker.evaluate(async (id) => chrome.windows.update(id, { state: 'minimized' }), second)
  await delay(1300)
  const minAt = matches(await state(), 'video.example', 'side', 'Display 2').at(-1).to
  await delay(1300)
  assert.equal(matches(await state(), 'video.example', 'side', 'Display 2').at(-1).to, minAt)
  record('Minimized window stopped accumulating time')
  const tab = await context.newPage()
  await tab.goto('https://change.example/no-path-in-storage')
  await tab.bringToFront()
  await move(win, screens[0])
  await wait(
    async () => (await state()).rows.some((r) => r.site === 'change.example' && r.kind === 'focus'),
    'tab switch',
  )
  record('Active domain followed the new tab')
  await context.close()
  context = null
  await menu(0)
  await delay(350)
  assert.equal((await state()).visible, true)
  await menu(1)
  const stopped = await state()
  assert.equal(stopped.running, false)
  await delay(1250)
  assert.deepEqual((await state()).rows, stopped.rows)
  record('Closed-window recording and menu bar reopen and pause')
  for (const screen of ['Timeline', 'Applications', 'Displays', 'Websites']) {
    await nav(screen)
    assert.equal((await view()).title, screen)
  }
  const dashboard = await view()
  assert.ok(dashboard.buttons.some((s) => s.includes('work.example')))
  assert.ok(dashboard.buttons.some((s) => s.includes('video.example')))
  await click('.row')
  assert.equal((await view()).dialog, true)
  await click('#close')
  await click('[data-action="prev"]')
  assert.equal((await state()).day, 1)
  await click('[data-action="today"]')
  assert.equal((await state()).day, 0)
  await nav('Overview')
  const metrics = (await view()).metrics
  function union(rows) {
    let end = 0,
      total = 0
    for (const r of rows) {
      total += Math.max(0, r.to - Math.max(r.from, end))
      end = Math.max(end, r.to)
    }
    return Math.round(total / 1000)
  }
  const totals = ['focus', 'side'].map((kind) => union(stopped.rows.filter((r) => r.kind === kind)))
  const displayed = metrics
    .slice(0, 2)
    .map((str) => str.match(/\d+/g).reduce((t, next) => t * 60 + Number(next), 0))
  assert.deepEqual(displayed, totals)
  assert.equal(
    Number(metrics[2]),
    new Set(stopped.rows.filter((r) => r.kind === 'focus' && r.site).map((r) => r.site)).size,
  )
  record('Native WebKit dashboard agreed with independently merged SQLite intervals', { metrics, totals })
  await quit()
  launch()
  assert.deepEqual((await state()).rows, stopped.rows)
  record('SQLite history survived restart with recording paused')
  await nav('Settings')
  for (const title of ['Cancel', 'Delete history']) {
    await click('[data-action="erase"]')
    await wait(() => cmd('alert', { title }), title)
    const rows = (await state()).rows
    if (title === 'Cancel') assert.deepEqual(rows, stopped.rows)
    else assert.equal(rows.length, 0)
  }
  await quit()
  record('Delete confirmation canceled then confirmed on isolated history, quit succeeded')
  fs.writeFileSync('build/qa/desktop.json', JSON.stringify(log, null, 2))
}
lab()
  .catch(async (e) => {
    console.error(e)
    if (app?.exitCode === null) {
      try {
        const s = await state()
        console.log({ connected: s.connected, idle: s.idle, last: s.rows.slice(-7), error: s.error })
      } catch {}
    }
    if (context)
      console.log(
        'Lab tabs',
        context.pages().map((p) => p.url().split('?')[0].slice(0, 55)),
      )
    if (worker && context)
      console.log(
        await worker
          .evaluate(async () => [
            running,
            ...(await chrome.windows.getAll()).map((w) => [w.left, w.top, w.focused]),
          ])
          .catch(() => null),
      )
    process.exitCode = 1
  })
  .finally(async () => {
    if (context) await context.close()
    if (app?.exitCode === null) app.kill()
    fs.rmSync(base, { recursive: true, force: true })
  })
