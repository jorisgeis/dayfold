const { chromium, webkit } = require('playwright')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const out = 'build/qa'
fs.mkdirSync(out, { recursive: true })
const http = require('node:http')
const path = require('node:path')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.dmg': 'application/octet-stream',
}
const server = http.createServer((req, res) => {
  const file = path.resolve('site', '.' + new URL(req.url, 'http://localhost').pathname)
  if (
    !file.startsWith(path.resolve('site') + path.sep) ||
    !fs.existsSync(file) ||
    !fs.statSync(file).isFile()
  ) {
    res.writeHead(404)
    res.end()
    return
  }
  res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream')
  if (file.endsWith('.dmg')) res.setHeader('content-disposition', 'attachment; filename="Dayfold-Mac.dmg"')
  fs.createReadStream(file).pipe(res)
})
let url
const engine = process.argv[2] || 'chromium'
const checks = []
const errors = []
let area = ''
function note(scope, action, detail = {}) {
  checks.push({ area, scope, action, ...detail })
}
async function hover(locator, scope) {
  await locator.hover()
  const result = await locator.evaluate((el) => {
    const css = getComputedStyle(el)
    const rgb = (s) => s.match(/[.\d]+/g).map(Number)
    const lum = (values) =>
      values
        .slice(0, 3)
        .map((n) => n / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0)
    let bg = [255, 255, 255]
    const layers = []
    for (let n = el; n; n = n.parentElement) layers.push(rgb(getComputedStyle(n).backgroundColor))
    for (const [r, g, b, a = 1] of layers.reverse()) bg = [r, g, b].map((c, i) => c * a + (1 - a) * bg[i])
    const l1 = lum(rgb(css.color)),
      l2 = lum(bg)
    return {
      hover: el.matches(':hover'),
      name: (el.getAttribute('aria-label') || el.innerText || el.title || el.id).trim().replace(/\s+/g, ' '),
      color: css.color,
      background: css.backgroundColor,
      ratio: +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2),
      overflow: el.scrollWidth - el.clientWidth,
      solid: el.matches('.pill,button.primary,button.danger'),
      text: !el.matches('input'),
    }
  })
  assert.ok(result.hover, JSON.stringify({ area, scope, result }))
  if (result.text) assert.ok(result.ratio >= 4.5, JSON.stringify({ area, scope, result }))
  if (result.solid) assert.match(result.background, /^rgb\(/)
  note(scope, 'hover', result)
}
async function hit(locator, scope) {
  await hover(locator, scope)
  await locator.click()
  note(scope, 'click')
}
async function dashboard(page, app, full) {
  const button = (n) => app.locator('nav [data-nav="' + n + '"]')
  const go = async (n) => {
    await hit(button(n), 'nav ' + n)
    assert.equal(await app.locator('h1').innerText(), n)
    assert.equal(await app.locator('nav .active').getAttribute('data-nav'), n)
  }
  const action = (name) => app.locator('#date [data-action="' + name + '"]')
  const today = await action('today').innerText()
  assert.ok(await action('next').isDisabled())
  await action('next').hover()
  assert.ok(await action('next').isDisabled())
  note('disabled future date', 'hover')
  await hit(action('prev'), 'previous day')
  assert.notEqual(await action('today').innerText(), today)
  await hit(action('next'), 'next day')
  assert.equal(await action('today').innerText(), today)
  await hit(action('prev'), 'previous day')
  await hit(action('today'), 'today')
  assert.equal(await action('today').innerText(), today)
  for (const name of ['Overview', 'Applications', 'Websites', 'Displays', 'Timeline', 'Settings']) {
    await go(name)
    assert.doesNotMatch(
      await app.locator('section').innerText(),
      /multitasking|side video|side playback|playback while idle/i,
    )
    assert.equal(await app.locator('.combinations, .playback, .ratio, .simultaneous').count(), 0)
    if (name === 'Overview') {
      const metrics = await app.locator('section .metrics strong').allTextContents()
      assert.deepEqual(await app.locator('.metrics .label').allInnerTexts(), [
        'Time in focus',
        'Apps',
        'Websites',
      ])
      assert.match(metrics[0], /^\d+h \d+m \d+s$/)
      assert.ok(Number(metrics[1]) > 0 && Number(metrics[2]) > 0)
      for (const to of ['Timeline', 'Applications', 'Websites']) {
        await hit(app.locator('section [data-nav="' + to + '"]'), 'view all ' + to)
        assert.equal(await app.locator('h1').innerText(), to)
        await go('Overview')
      }
      if (full) {
        for (const bar of await app.locator('.bar').all()) {
          await bar.hover()
          assert.ok(await bar.evaluate((el) => el.matches(':hover')))
          assert.match(await bar.getAttribute('title'), /\d\d:\d\d:\d\d – /)
          note('chart column', 'hover')
        }
      }
    }
    const rows = app.locator('button.row')
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i),
        title = await row.locator('b').textContent()
      await hit(row, name + ' row ' + title)
      assert.equal(await app.locator('dialog[open] h2').innerText(), title)
      assert.ok(await app.locator('dialog[open] .sessions>div').count())
      assert.match(await app.locator('dialog #detail p').innerText(), /in focus/)
      assert.equal(await app.locator('dialog .metrics').count(), 0)
      await hit(app.locator('#close'), 'close details')
      assert.equal(await app.locator('dialog[open]').count(), 0)
    }
    if (name === 'Timeline') {
      assert.ok((await app.locator('section .sessions>div').count()) > 5)
      assert.match(await app.locator('section .sessions').innerText(), /Display 2/)
    }
    if (name === 'Settings') {
      assert.equal(await app.locator('[data-action="checkUpdates"],[data-action="erase"]').count(), 0)
      const idle = app.locator('select[data-action="idleMinutes"]')
      assert.equal(await idle.inputValue(), '5')
      await idle.selectOption('10')
      const video = app.locator('[data-action="countVideo"]')
      await hit(video, 'enable focused video exception')
      assert.equal(await video.getAttribute('aria-checked'), 'true')
      await hit(video, 'disable focused video exception')
      for (const id of ['guide', 'storage']) {
        const toggle = app.locator('[data-panel="' + id + '"]')
        await hit(toggle, 'open ' + id)
        assert.ok(await app.locator('#' + id).isVisible())
        await hit(toggle, 'close ' + id)
        assert.ok(await app.locator('#' + id).isHidden())
      }
      assert.equal(await idle.inputValue(), '10')
      assert.match(await app.locator('.storage').innerText(), /Dayfold\/history.sqlite/)
    }
  }
  for (const where of ['section .primary', '#bottom button']) {
    const toggle = app.locator(where)
    if (full && where === 'section .primary') {
      await hover(toggle, 'hover capture')
      await toggle.screenshot({ path: out + '/after-' + engine + '.png' })
    }
    await hit(toggle, where + ' pause')
    assert.equal((await app.locator('section .primary').innerText()).trim(), 'Start tracking')
    await hit(toggle, where + ' start')
    assert.equal((await app.locator('section .primary').innerText()).trim(), 'Pause tracking')
  }
  await go('Overview')
  await hit(app.locator('.row').first(), 'escape test')
  await page.keyboard.press('Escape')
  await app.locator('dialog').waitFor({ state: 'hidden' })
  note('escape', 'keyboard')
}
async function checkWindowRegions(page) {
  await page.waitForFunction(() => {
    const inWebView = (x, y) =>
      window.webRegions?.some(([l, t, w, h]) => x >= l && x < l + w && y >= t && y < t + h)
    for (const element of document.querySelectorAll('aside button, header button, section, dialog[open]')) {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      if (!inWebView(left + 1, top + 1) || !inWebView(right - 1, bottom - 1)) return false
    }
    return true
  })
  const draggable = await page.evaluate(() => {
    const points = ['h1', '.brand'].map((selector) => {
      const box = document.querySelector(selector).getBoundingClientRect()
      return [box.x + box.width / 2, box.y + box.height / 2]
    })
    points.push([innerWidth / 2, 45], [80, innerHeight - 108])
    return points.every(([x, y]) =>
      webRegions.every(([l, t, w, h]) => x < l || x >= l + w || y < t || y >= t + h),
    )
  })
  assert.ok(draggable)
  note('draggable header and sidebar clear of controls', 'layout')
}
async function nativeScrolling(page) {
  const pane = page.locator('section')
  const header = page.locator('header')
  const today = page.locator('#date [data-action="today"]')
  assert.equal(await today.innerText(), 'Today')
  assert.match(await today.getAttribute('aria-label'), /^Today, /)
  await hit(page.locator('nav [data-nav="Timeline"]'), 'long native timeline')
  for (const [width, height] of [
    [1050, 730],
    [800, 540],
  ]) {
    await page.setViewportSize({ width, height })
    await checkWindowRegions(page)
    const before = await header.boundingBox()
    const card = await page.locator('section article').boundingBox()
    assert.ok(Math.abs(card.x + card.width - before.x - before.width) < 1)
    assert.ok((await page.locator('.brand').boundingBox()).y >= 54)
    assert.equal(await page.locator('.lights').isVisible(), false)
    await pane.hover()
    await page.mouse.wheel(0, 340)
    await page.waitForFunction(() => {
      const el = document.querySelector('section')
      return el.scrollTop > 0 && getComputedStyle(el).getPropertyValue('--thumb')
    })
    assert.deepEqual(await header.boundingBox(), before)
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    note('fixed header during scrolling at ' + width, 'scroll')
    await pane.press('End')
    await page.waitForFunction(() => {
      const el = document.querySelector('section')
      return el.scrollHeight - el.clientHeight - el.scrollTop < 1
    })
    await page.waitForFunction(() => !document.querySelector('section').classList.contains('scrolling'))
    assert.equal(await pane.evaluate((el) => getComputedStyle(el).getPropertyValue('--thumb')), '')
    note('keyboard scrolling and idle scrollbar at ' + width, 'keyboard')
    await pane.press('Home')
    await page.waitForFunction(() => document.querySelector('section').scrollTop === 0)
  }
  await hit(page.locator('nav [data-nav="Overview"]'), 'return from native timeline')
  assert.equal(await pane.evaluate((el) => el.scrollTop), 0)
}
async function dialogFocus(page) {
  const pane = page.locator('section')
  const row = pane.locator('button.row').first()
  const dialog = page.locator('dialog')
  const close = dialog.getByRole('button', { name: 'Close' })
  const outline = (locator) => locator.evaluate((el) => getComputedStyle(el).outlineStyle)
  await pane.evaluate((el) => (el.scrollTop = el.scrollHeight))
  const top = await pane.evaluate((el) => el.scrollTop)
  assert.ok(top > 0)
  await hit(row, 'open details with pointer')
  await page.waitForFunction(() => {
    const { left, top } = document.querySelector('dialog').getBoundingClientRect()
    return webRegions.some(([x, y, w, h]) => x === left && y === top && w > 0 && h > 0)
  })
  assert.equal(await outline(close), 'none')
  assert.equal(await close.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
  const box = await close.boundingBox()
  assert.equal(box.width, box.height)
  assert.ok(box.width >= 32)
  await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight))
  assert.ok((await dialog.evaluate((el) => el.scrollTop)) > 0)
  assert.deepEqual(await close.boundingBox(), box)
  await page.evaluate(() => populate())
  await hit(close, 'close scrolled details')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await outline(pane), 'none')
  assert.equal(await pane.evaluate((el) => el.scrollTop), top)
  assert.equal(
    await page
      .locator('section :focus-visible')
      .evaluateAll((els) => els.some((el) => getComputedStyle(el).outlineStyle !== 'none')),
    false,
  )
  note('pointer close without focus outline or scroll jump', 'focus')
  await row.press('Enter')
  assert.equal(await dialog.evaluate((el) => el.scrollTop), 0)
  assert.equal(await outline(close), 'solid')
  await page.evaluate(() => {
    const rows = example(state.start)
    rows[0].to -= 1000
    receive({ ...state, rows })
  })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement.matches('button.row'))
  assert.ok(await row.evaluate((el) => el === document.activeElement))
  assert.equal(await pane.evaluate((el) => el.scrollTop), top)
  note('keyboard return to original row during live updates', 'keyboard')
}
async function nativeStates(browser) {
  area = engine + ' native controls'
  const page = await browser.newPage({ viewport: { width: 800, height: 540 } })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    window.events = []
    const start = +new Date().setHours(0, 0, 0, 0)
    const payload = {
      start,
      end: start + 86400000,
      rows: [],
      connected: false,
      running: false,
      idleMinutes: 5,
      countVideo: false,
      away: false,
      updates: { version: '0.3.0', build: '1001', canCheck: true, automatic: true, message: '' },
    }
    window.webkit = {
      messageHandlers: {
        dayfold: {
          postMessage(msg) {
            if (msg.action === 'layout') {
              window.webRegions = msg.regions
              return
            }
            events.push(msg.action)
            if (msg.action === 'toggle') payload.running = !payload.running
            if (msg.action === 'setup') payload.connected = true
            if (['countVideo', 'idleMinutes'].includes(msg.action)) payload[msg.action] = msg.value
            if (msg.action === 'automaticUpdates') payload.updates.automatic = msg.value
            if (msg.action === 'checkUpdates') payload.updates.message = 'You’re up to date'
            if (msg.action === 'erase') {
              payload.rows = []
              payload.running = false
            }
            window.receive(payload)
          },
        },
      },
    }
    window.populate = () => {
      payload.rows = example(start)
      window.receive(payload)
    }
  })
  await page.goto(pathToFileURL('site/dashboard/index.html').href)
  const click = async (selector) => hit(page.locator(selector), selector)
  await click('.empty button')
  await click('.empty button')
  assert.equal(await page.locator('h1').textContent(), 'Settings')
  const idle = page.locator('[data-action="idleMinutes"]')
  assert.deepEqual(await idle.locator('option').allTextContents(), [
    '1 minute',
    '2 minutes',
    '5 minutes',
    '10 minutes',
    '15 minutes',
    '30 minutes',
  ])
  await idle.selectOption('2')
  assert.equal(await idle.inputValue(), '2')
  await click('[data-action="countVideo"]')
  assert.equal(await page.locator('[data-action="countVideo"]').getAttribute('aria-checked'), 'true')
  await click('[data-action="automaticUpdates"]')
  assert.equal(await page.locator('[data-action="automaticUpdates"]').getAttribute('aria-checked'), 'false')
  await click('[data-action="checkUpdates"]')
  assert.match(await page.locator('[role=status]').innerText(), /0.3.0.*1001.*up to date/)
  await click('[data-panel="storage"]')
  await click('[data-action="showHistory"]')
  await page.evaluate(() => receive({ ...state, away: true }))
  assert.match(await page.locator('.tracking-banner').innerText(), /Away from your Mac/)
  assert.equal(await page.locator('#bottom button').innerText(), 'Away')
  assert.ok(await page.locator('#storage').isVisible())
  await click('[data-panel="storage"]')
  await click('nav [data-nav="Overview"]')
  // Legacy non-foreground rows must never populate views, even in a mixed payload.
  await page.evaluate(() => {
    const { start } = state
    const row = {
      from: start,
      to: start + 30000,
      value: { kind: 'side', site: 'old.example', app: 'Old', display: 'Display 2' },
    }
    receive({ ...state, rows: [row] })
  })
  assert.equal(await page.locator('.empty').count(), 1)
  await page.evaluate(() => {
    const { start } = state
    const rows = ['focus', 'side', 'playback'].map((kind, i) => ({
      from: start + i * 60000,
      to: start + (i + 1) * 60000,
      value: {
        kind,
        site: i ? 'old.example' : 'work.example',
        app: i ? 'Old' : 'Helium',
        display: 'Display 1',
      },
    }))
    receive({ ...state, rows })
  })
  assert.deepEqual(await page.locator('.metrics strong').allTextContents(), ['0h 01m 00s', '1', '1'])
  for (const name of ['Overview', 'Timeline', 'Websites', 'Applications', 'Displays']) {
    await click('nav [data-nav="' + name + '"]')
    assert.doesNotMatch(await page.locator('section').innerText(), /old.example|Old|playback|multitasking/i)
  }
  await click('nav [data-nav="Overview"]')
  await page.evaluate(() => populate())
  await nativeScrolling(page)
  const row = page.locator('button.row').first()
  await hover(row, 'row during live update')
  await page.mouse.down()
  await page.evaluate(() => {
    const day = state.start
    const rows = example(day)
    rows[0].to -= 1000
    receive({ ...state, rows })
  })
  await page.mouse.up()
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await click('#close')
  await dialogFocus(page)
  await click('.notice button')
  assert.equal(await page.locator('.connection').innerText(), 'No browser signal')
  await click('[data-action="setup"]')
  assert.equal(await page.locator('.connection').innerText(), 'Browser connected')
  await click('section [data-action="toggle"]')
  await click('nav [data-nav="Overview"]')
  await click('.notice button')
  await click('nav [data-nav="Settings"]')
  await click('[data-action="erase"]')
  await click('nav [data-nav="Overview"]')
  assert.equal(await page.locator('.empty button').textContent(), 'Start tracking')
  await click('[data-action="prev"]')
  await checkWindowRegions(page)
  await click('.empty button')
  assert.deepEqual(await page.evaluate(() => events), [
    'day',
    'toggle',
    'idleMinutes',
    'countVideo',
    'automaticUpdates',
    'checkUpdates',
    'showHistory',
    'setup',
    'toggle',
    'toggle',
    'erase',
    'day',
    'day',
  ])
  await page.close()
}
async function landing(browser, design, width) {
  area = engine + ' ' + design + ' ' + width
  const context = await browser.newContext({ viewport: { width, height: 960 }, reducedMotion: 'reduce' })
  const repository = 'https://github.com/jorisgeis/dayfold'
  // Exercise the real external links without making requests to GitHub.
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Repository</title>' }),
  )
  const p = await context.newPage()
  p.setDefaultTimeout(5500)
  p.on('pageerror', (err) => errors.push(err.message))
  await p.goto(url + '?design=' + design)
  await p.evaluate(() => document.fonts.ready)
  const mobile = width < 760
  for (const selector of ['header .github', 'footer a[target="_blank"]']) {
    const link = p.locator(selector)
    assert.equal(await link.getAttribute('href'), repository)
    const opened = p.waitForEvent('popup')
    if (selector.startsWith('header')) {
      await hover(link, 'GitHub icon')
      await link.press('Enter')
      note('GitHub icon', 'keyboard')
    } else await hit(link, 'GitHub footer')
    const repo = await opened
    await repo.waitForURL(repository)
    assert.ok(await repo.evaluate(() => window.opener === null && !document.referrer))
    await repo.close()
  }
  if (mobile) {
    await hit(p.locator('#menu'), 'mobile menu')
    await p.keyboard.press('Escape')
    assert.equal(await p.locator('#menu').getAttribute('aria-expanded'), 'false')
  }
  for (const sel of [
    'header .brand',
    '#links a:nth-child(1)',
    '#links a:nth-child(2)',
    '#links a:nth-child(3)',
    'header .pill',
    '.actions .pill',
    '.demo-link',
    'footer .brand',
    'footer a:nth-child(2)',
    'footer a:nth-child(3)',
    'footer a:last-child',
  ]) {
    if (sel.startsWith('#links') && mobile) await hit(p.locator('#menu'), 'open menu')
    const loc = p.locator(sel)
    const dest = await loc.getAttribute('href')
    await hit(loc, sel)
    await p.waitForFunction((hash) => location.hash === (hash === '#' ? '' : hash), dest)
    if (dest !== '#') assert.equal(await p.locator(dest).count(), 1)
  }
  for (const range of await p.locator('input').all()) {
    await hit(range, 'time range')
    await range.press('Home')
    assert.equal(await range.inputValue(), '0')
    await range.press('End')
    assert.equal(await range.inputValue(), '60')
    note('range extremes', 'keyboard')
  }
  for (const summary of await p.locator('summary').all()) {
    for (const target of [true, false]) {
      await hit(summary, 'details')
      assert.equal(await summary.evaluate((el) => el.parentElement.open), target)
    }
  }
  const wait = p.waitForEvent('download')
  await hit(p.locator('[download]'), 'DMG')
  const file = await wait
  assert.deepEqual(fs.readFileSync(await file.path()), fs.readFileSync('site/Dayfold-Mac.dmg'))
  const popup = p.waitForEvent('popup')
  await hit(p.locator('.caption a'), 'full demo')
  const full = await popup
  await full.locator('.plot').waitFor({ timeout: 6000 })
  if (design === 'valley' && !mobile) await dashboard(full, full, false)
  await full.close()
  if (design === 'valley') {
    await p.locator('iframe').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await dashboard(p, p.frames()[1], !mobile)
  }
  await context.close()
  console.log(area, 'ok', checks.length)
}
async function motion(browser) {
  area = engine + ' animated hover'
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: 'dark' })
  page.setDefaultTimeout(5500)
  await page.goto(url)
  for (const selector of ['header .pill', '.actions .pill', '#download .pill']) {
    const button = page.locator(selector)
    await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await hover(button, selector)
    const frames = await button.evaluate(async (el) => {
      const colors = []
      const start = performance.now()
      do {
        await new Promise(requestAnimationFrame)
        colors.push(getComputedStyle(el).backgroundColor)
      } while (performance.now() - start < 275)
      return colors
    })
    assert.equal(frames.at(-1), 'rgb(55, 61, 56)')
    assert.ok(frames.every((c) => /^rgb\(/.test(c) && c.match(/\d+/g).every((value) => Number(value) < 80)))
    note(selector, 'transition', { frames: frames.length })
  }
  await page.close()
}
async function run() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + server.address().port + '/index.html'
  const browser = await { chromium, webkit }[engine].launch()
  try {
    for (const design of ['valley', 'timeline', 'privacy'])
      for (const width of [1440, 390]) await landing(browser, design, width)
    await motion(browser)
    await nativeStates(browser)
    const g = await browser.newPage()
    await g.goto(pathToFileURL('designs.html').href)
    for (const link of await g.locator('nav a').all()) await hit(link, 'design choice')
    await g.close()
    assert.deepEqual(errors, [])
    fs.writeFileSync(out + '/' + engine + '.json', JSON.stringify(checks, null, 2))
    console.log('Passed', engine, checks.length, 'checks')
  } finally {
    await browser.close()
  }
}
run()
  .finally(() => server.close())
  .catch((e) => {
    console.error(area, checks.at(-1), e)
    process.exitCode = 1
  })
