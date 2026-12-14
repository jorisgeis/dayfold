const { chromium } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const base = fs.mkdtempSync('/tmp/df-')
const root = path.join(base, 'Dayfold')
const headless = process.argv.includes('--headless')
const env = { ...process.env, DAYFOLD_TEST_ROOT: root, DAYFOLD_HEADLESS: headless ? '1' : '0' }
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
  fs.writeFileSync(root + '/pending', JSON.stringify({ action: 'menu', index: 'quit' }))
  fs.renameSync(root + '/pending', root + '/command.json')
  await wait(() => app.exitCode !== null, 'quit')
  assert.equal(await exiting, 0)
  if (fs.existsSync(root + '/reply.json')) fs.unlinkSync(root + '/reply.json')
}
async function lab() {
  launch()
  assert.equal((await state()).running, false)
  const checkWindow = async () => {
    const result = await wait(async () => {
      const current = await cmd('window')
      return current.draggable && current.interactive && current
    }, 'header and sidebar drag areas with clickable controls')
    assert.deepEqual(result, {
      fullSize: true,
      transparent: true,
      buttons: 3,
      draggable: true,
      interactive: true,
    })
  }
  if (!headless) {
    await checkWindow()
    record('Title, header and sidebar accept first-click dragging while controls stay interactive')
  }
  if (process.argv.includes('--settings')) {
    await cmd('idle', { value: 'false' })
    await menu(3)
    await wait(async () => (await view()).title === 'Settings', 'menu bar settings')
    assert.ok((await state()).canCheck)
    assert.ok((await view()).buttons.includes('Check now'))
    const initial = await state()
    await click('[data-action="automaticUpdates"]')
    assert.equal((await state()).automatic, !initial.automatic)
    await click('[data-action="automaticUpdates"]')
    assert.equal((await state()).automatic, initial.automatic)
    const timeout = initial.minutes === 2 ? 5 : 2
    assert.equal(await cmd('timeout', { value: String(timeout) }), String(timeout))
    await click('[data-action="countVideo"]')
    assert.equal((await state()).countVideo, !initial.countVideo)
    await click('[data-panel="storage"]')
    assert.ok((await view()).buttons.includes('Show in Finder'))
    await click('[data-action="toggle"]')
    await wait(async () => (await state()).rows.length > 0, 'active session')
    await cmd('idle', { value: 'true' })
    const idle = await state()
    assert.ok(idle.idle && idle.running)
    assert.equal(idle.status, 'Dayfold is idle')
    await delay(2150)
    assert.deepEqual((await state()).rows, idle.rows)
    await cmd('idle', { value: 'false' })
    await wait(async () => (await state()).rows.length > idle.rows.length, 'new session after AFK')
    assert.equal((await state()).status, 'Dayfold is tracking')
    await click('section [data-action="toggle"]')
    const paused = await state()
    assert.equal(paused.status, 'Dayfold is paused')
    await cmd('idle', { value: 'false' })
    assert.equal((await state()).running, false)
    await quit()
    launch()
    const saved = await state()
    assert.equal(saved.automatic, initial.automatic)
    assert.equal(saved.minutes, timeout)
    assert.equal(saved.countVideo, !initial.countVideo)
    assert.deepEqual(saved.rows, paused.rows)
    assert.ok(!saved.running)
    await nav('Settings')
    await cmd('timeout', { value: String(initial.minutes) })
    await click('[data-action="countVideo"]')
    await quit()
    record('Settings, manual pause, AFK status, automatic return, persistent preferences and history')
    return
  }
  if (process.argv.includes('--window-only')) {
    assert.ok(await cmd('compact'))
    await checkWindow()
    record('Drag and control hit tests at the minimum window size')
    await cmd('hide')
    assert.equal((await state()).visible, false)
    await menu(0)
    assert.equal((await state()).visible, true)
    assert.equal((await view()).title, 'Overview')
    await quit()
    record('Closed the window and reopened the dashboard from the menu bar')
    return
  }
  // Don't generate fake keyboard/mouse events on the user's Mac.
  await cmd('idle', { value: 'false' })
  await click('.empty button')
  assert.equal((await state()).running, true)
  await nav('Settings')
  await click('[data-action="setup"]')
  const extension = root + '/Dayfold Extension'
  const profile = base + '/net.imput.helium'
  const manifest = JSON.parse(fs.readFileSync(extension + '/manifest.json'))
  assert.deepEqual(fs.readFileSync(extension + '/LICENSE'), fs.readFileSync('LICENSE'))
  for (const filename of [...Object.values(manifest.icons), 'video.js', 'background.js', 'manifest.json']) {
    assert.deepEqual(fs.readFileSync(extension + '/' + filename), fs.readFileSync('extension/' + filename))
  }
  record('Setup installed the current extension and all four sun icons', { version: manifest.version })
  for (const dir of [profile, base + '/Google/Chrome']) {
    const info = JSON.parse(fs.readFileSync(dir + '/NativeMessagingHosts/local.dayfold.bridge.json'))
    fs.accessSync(info.path, fs.constants.X_OK)
  }
  record('Settings installed both browser manifests and executable helpers in the isolated profile')
  const screens = await cmd('displays')
  record('macOS display bounds', { screens })
  const secondScreen = headless || process.argv.includes('--single-display') ? 0 : 1
  assert.ok(screens[secondScreen])
  await nav('Overview')
  await cmd('hide')
  assert.equal((await state()).visible, false)
  context = await chromium.launchPersistentContext(profile, {
    executablePath: '/Applications/Helium.app/Contents/MacOS/Helium',
    env,
    headless,
    viewport: null,
    args: [
      ...(headless ? ['--headless=new'] : []),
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
  let win = await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id)
  // Headless Chromium marks every window focused. Moving the active tab into
  // a new window reliably changes getLastFocused() without changing the page.
  const activate = async (id) =>
    headless
      ? worker.evaluate(async (windowId) => {
          const [tab] = await chrome.tabs.query({ windowId, active: true })
          return (await chrome.windows.create({ tabId: tab.id, focused: true })).id
        }, id)
      : id
  const move = (id, screen) =>
    worker.evaluate(
      async ({ id, screen, right, headless }) =>
        chrome.windows.update(id, {
          left: headless ? (right ? 300 : 0) : screen[0] + (right ? Math.max(130, screen[2] - 890) : 50),
          top: headless ? 0 : screen[1] + 120,
          width: headless ? 500 : 840,
          height: headless ? 500 : 640,
          focused: true,
        }),
      { id, screen, right: secondScreen === 0 && id !== win, headless },
    )
  await move(win, screens[0])
  await wait(async () => (await state()).connected, 'native host connection')
  const openedVideo = context.waitForEvent('page')
  let second = await worker.evaluate(async () => {
    const w = await chrome.windows.create({
      url: 'https://video.example/watch',
      type: 'normal',
      width: 840,
      height: 640,
      focused: true,
    })
    return w.id
  })
  const video = await openedVideo
  await video.waitForURL('https://video.example/watch')
  await move(second, screens[secondScreen])
  await video.waitForFunction(() => document.querySelector('video')?.readyState >= 3, null, { timeout: 5000 })
  const visits = (s) => s.rows.filter((r) => r.site === 'work.example' && r.display === 'Display 1')
  const videos = (s) =>
    s.rows.filter((r) => r.site === 'video.example' && r.display === 'Display ' + (secondScreen + 1))
  await wait(async () => videos(await state()).length, 'focused tab in the video window')
  win = await activate(win)
  await move(win, screens[0])
  await focus.bringToFront()
  const refocused = Date.now()
  await wait(async () => visits(await state()).at(-1)?.to > refocused, 'focused work tab')
  const begin = Date.now()
  await wait(async () => visits(await state()).at(-1)?.to >= begin + 4000, 'four seconds of focused work')
  const after = await state()
  const elapsed = (rows) =>
    rows.reduce(
      (total, row) => total + Math.max(0, Math.min(row.to, begin + 4000) - Math.max(row.from, begin)),
      0,
    )
  const work = elapsed(visits(after))
  const background = elapsed(videos(after))
  assert.equal(work, 4000)
  assert.equal(background, 0)
  assert.equal(elapsed(after.rows), 4000)
  assert.ok(await video.evaluate(() => !document.querySelector('video').paused))
  record('Only the focused website accumulated time while another window played video', { work, background })
  await cmd('primary')
  const native = (s) => s.rows.filter((r) => r.app === 'Dayfold' && r.display === 'Display 1')
  const nativeStart = Date.now()
  await wait(async () => native(await state()).at(-1)?.to > nativeStart + 1300, 'native foreground')
  assert.equal(videos(await state()).at(-1).to, videos(after).at(-1).to)
  await cmd('idle', { value: 'true' })
  const idle = await state()
  await delay(1800)
  assert.deepEqual((await state()).rows, idle.rows)
  record('A background player did not keep a native app active or produce idle sessions')
  await cmd('hide')
  // macOS restores the browser's previous key window on activation. Let it
  // regain focus before asking the browser to switch to the second display.
  await move(win, screens[0])
  await focus.bringToFront()
  await wait(async () => (await state()).heliumInFront, 'Helium to regain foreground focus')
  const isFocused = (id) => worker.evaluate(async (id) => (await chrome.windows.get(id)).focused, id)
  await wait(() => isFocused(win), 'work window to regain focus')
  second = await activate(second)
  await move(second, screens[secondScreen])
  await video.bringToFront()
  await wait(() => isFocused(second), 'focused second window')
  await delay(1600)
  assert.deepEqual((await state()).rows, idle.rows)
  record('A focused video did not restart AFK tracking')
  await cmd('idle', { value: 'false' })
  await nav('Settings')
  if (!(await state()).countVideo) await click('[data-action="countVideo"]')
  await nav('Overview')
  await wait(async () => videos(await state()).at(-1)?.to > idle.rows.at(-1).to, 'active video')
  await cmd('idle', { value: 'true' })
  const watching = Date.now()
  await wait(async () => videos(await state()).at(-1)?.to > watching + 1200, 'focused video while idle')
  await video.evaluate(() => document.querySelector('video').pause())
  await delay(1500)
  const paused = await state()
  await delay(1300)
  assert.deepEqual((await state()).rows, paused.rows)
  record('The opt-in focused video exception lasted until playback stopped')
  await cmd('idle', { value: 'false' })
  await nav('Settings')
  await click('[data-action="countVideo"]')
  await nav('Overview')
  win = await activate(win)
  await move(win, screens[0])
  await focus.bringToFront()
  const back = Date.now()
  await wait(async () => visits(await state()).at(-1)?.to > back, 'return to focused work tab')
  const original = visits(await state()).at(-1)
  const opened = context.waitForEvent('page')
  await worker.evaluate(
    async (windowId) =>
      chrome.tabs.create({ windowId, url: 'https://work.example/different?secret=hidden', active: true }),
    win,
  )
  const same = await opened
  await same.waitForLoadState()
  for (let i = 0; i < 3; i++) {
    await focus.bringToFront()
    await delay(150)
    await same.bringToFront()
    await delay(150)
  }
  await same.close()
  await focus.bringToFront()
  const end = Date.now()
  await wait(async () => visits(await state()).at(-1)?.to > end, 'continued same-site session')
  const continued = visits(await state()).at(-1)
  assert.equal(continued.from, original.from, 'same hostname should retain one uninterrupted SQLite span')
  record('Same-site navigation, six switches and closing the tab kept a single SQLite session', {
    duration: continued.to - continued.from,
  })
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
  assert.equal((await state()).visible, !headless)
  await menu(1)
  const stopped = await state()
  assert.equal(stopped.running, false)
  await delay(1250)
  assert.deepEqual((await state()).rows, stopped.rows)
  record(headless ? 'Recording and menu bar pause' : 'Closed-window recording and menu bar reopen and pause')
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
  const overview = await view()
  const metrics = overview.metrics
  assert.deepEqual(overview.labels, ['Time in focus', 'Apps', 'Websites'])
  // Read the disposable SQLite file directly so filtering in the dashboard or
  // ledger cannot hide an unwanted write.
  const stored = JSON.parse(
    execFileSync(
      '/usr/bin/sqlite3',
      [
        '-readonly',
        '-json',
        root + '/history.sqlite',
        "SELECT count(DISTINCT json_extract(activity,'$.app')) AS apps, count(DISTINCT nullif(json_extract(activity,'$.site'),'')) AS sites, sum(json_extract(activity,'$.kind') != 'focus') AS extra FROM spans WHERE end > start",
      ],
      { encoding: 'utf8' },
    ),
  )[0]
  assert.equal(stored.extra, 0)
  function union(rows) {
    let end = 0,
      total = 0
    for (const r of rows) {
      total += Math.max(0, r.to - Math.max(r.from, end))
      end = Math.max(end, r.to)
    }
    return Math.round(total / 1000)
  }
  const totals = [union(stopped.rows), stored.apps, stored.sites]
  const seconds = (str) => str.match(/\d+/g).reduce((t, next) => t * 60 + Number(next), 0)
  assert.deepEqual([seconds(metrics[0]), Number(metrics[1]), Number(metrics[2])], totals)
  record('WebKit time, app and website totals matched the SQLite database', {
    metrics,
    totals,
    backgroundRows: stored.extra,
  })
  await quit()
  launch()
  assert.deepEqual((await state()).rows, stopped.rows)
  record('SQLite history survived restart with recording paused')
  if (headless) return quit()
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
        console.log({
          connected: s.connected,
          heliumInFront: s.heliumInFront,
          idle: s.idle,
          last: s.rows.slice(-7),
          error: s.error,
        })
      } catch {}
    }
    if (context)
      console.log(
        'Lab tabs',
        context.pages().map((p) => p.url().split('?')[0].slice(0, 55)),
      )
    if (context) {
      const video = context.pages().find((p) => p.url().startsWith('https://video.example/'))
      console.log(
        'Test player',
        await video
          ?.evaluate(() => {
            const v = document.querySelector('video')
            return {
              visible: document.visibilityState,
              playing: !v.paused,
              ready: v.readyState,
              time: v.currentTime,
              frames: v.getVideoPlaybackQuality().totalVideoFrames,
            }
          })
          .catch(() => null),
      )
    }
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
