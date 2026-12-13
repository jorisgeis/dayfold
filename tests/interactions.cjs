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
    if (name === 'Overview') {
      for (const to of ['Timeline', 'Displays']) {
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
        for (const stripe of await app.locator('.playback i').all()) {
          assert.match(await stripe.getAttribute('title'), /Display [23]/)
          await stripe.hover()
          assert.ok(await stripe.evaluate((el) => el.matches(':hover')))
          note('playback strip', 'hover')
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
      await hit(app.locator('#close'), 'close details')
      assert.equal(await app.locator('dialog[open]').count(), 0)
    }
    if (name === 'Timeline') {
      assert.ok((await app.locator('section .sessions>div').count()) > 5)
      assert.match(await app.locator('section .sessions').innerText(), /Display 2 · side/)
    }
  }
  for (const where of ['section .primary', '#bottom button']) {
    const toggle = app.locator(where)
    if (full && where === 'section .primary') {
      await hover(toggle, 'hover capture')
      await toggle.screenshot({ path: out + '/after-' + engine + '.png' })
    }
    await hit(toggle, where + ' pause')
    assert.equal(await app.locator('section .primary').textContent(), 'Start tracking')
    await hit(toggle, where + ' start')
    assert.equal(await app.locator('section .primary').textContent(), 'Pause tracking')
  }
  await go('Overview')
  await hit(app.locator('.row').first(), 'escape test')
  await page.keyboard.press('Escape')
  await app.locator('dialog').waitFor({ state: 'hidden' })
  note('escape', 'keyboard')
}
async function nativeStates(browser) {
  area = engine + ' native controls'
  const page = await browser.newPage({ viewport: { width: 800, height: 540 } })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    window.events = []
    const start = +new Date().setHours(0, 0, 0, 0)
    const payload = { start, end: start + 86400000, rows: [], connected: false, running: false }
    window.webkit = {
      messageHandlers: {
        dayfold: {
          postMessage(msg) {
            events.push(msg.action)
            if (msg.action === 'toggle') payload.running = !payload.running
            if (msg.action === 'setup') payload.connected = true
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
  await click('nav [data-nav="Overview"]')
  await page.evaluate(() => populate())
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
  await click('.empty button')
  assert.deepEqual(await page.evaluate(() => events), [
    'day',
    'toggle',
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
  const p = await context.newPage()
  p.setDefaultTimeout(5500)
  p.on('pageerror', (err) => errors.push(err.message))
  await p.goto(url + '?design=' + design)
  await p.evaluate(() => document.fonts.ready)
  const mobile = width < 760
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
    for (const design of ['valley', 'overlap', 'privacy'])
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
