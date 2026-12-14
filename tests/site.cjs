const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const path = require('node:path')
const buildSite = require('../scripts/build-site.cjs')
const home = pathToFileURL('site/index.html').href
const webOnly = process.argv.includes('--web-only')
const errors = []

async function checkFirstPaint(browser) {
  const out = fs.mkdtempSync('build/font-test-')
  const page = await browser.newPage()
  try {
    buildSite(out)
    const fontRequests = []
    await page.route('https://dayfold.test/**', async (route) => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (file.endsWith('.woff2')) {
        fontRequests.push(file)
        return route.abort()
      }
      if (file.endsWith('.font.css')) await new Promise((resolve) => setTimeout(resolve, 150))
      await route.fulfill({ path: path.join(out, file) })
    })
    for (const visit of ['first visit', 'reload']) {
      if (visit === 'first visit') await page.goto('https://dayfold.test/index.html')
      else await page.reload()
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length)
      const firstPaint = await page.evaluate(
        () => performance.getEntriesByName('first-contentful-paint')[0].startTime,
      )
      const styles = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => entry.name.endsWith('.font.css'))
          .map((entry) => entry.responseEnd),
      )
      assert.equal(styles.length, 2, visit)
      assert.ok(
        styles.every((end) => end <= firstPaint),
        'Font styles arrived after ' + visit + ' paint',
      )
      assert.deepEqual(fontRequests, [], 'Fonts must travel with the stylesheets')
      for (const frame of page.frames()) {
        const fonts = await frame.evaluate(async () => {
          await document.fonts.ready
          return [...document.fonts]
            .filter((font) => font.status === 'loaded')
            .map((font) => font.family + ' ' + font.style)
            .sort()
        })
        const expected =
          frame === page.mainFrame() ? ['DM normal', 'Instrument italic', 'Instrument normal'] : ['DM normal']
        assert.deepEqual(fonts, expected, visit + ' ' + frame.url())
      }
    }
    console.log('Passed slow font delivery on first visit and reload, including the embedded dashboard')
  } finally {
    await page.close()
    fs.rmSync(out, { recursive: true, force: true })
  }
}

async function run() {
  fs.mkdirSync('build', { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  try {
    await checkFirstPaint(browser)
    for (const name of ['valley', 'timeline', 'privacy']) {
      for (const width of [1440, 1024, 768, 390, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 1000 } })
        page.on('pageerror', (err) => errors.push(err))
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text())
        })
        await page.goto(home + '?design=' + name)
        await page.evaluate(() => document.fonts.ready)
        const app = page.frames()[1]
        await app.locator('.plot').waitFor()
        if (width === 1440 || width === 390) await page.screenshot({ path: 'build/' + name + width + '.png' })
        for (const frame of page.frames()) {
          const overflow = await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth)
          assert.ok(overflow <= 1, [name, width, overflow])
        }
        const github = page.getByRole('link', { name: 'View Dayfold on GitHub' })
        assert.equal(await github.getAttribute('href'), 'https://github.com/jorisgeis/dayfold')
        assert.ok(await github.locator('img').evaluate((img) => img.naturalWidth > 0))
        const fits = await page.locator('header').evaluate((header) => {
          const items = [...header.children]
            .filter((el) => el.offsetWidth)
            .map((el) => el.getBoundingClientRect())
          return items.every((rect, index) => !index || rect.left >= items[index - 1].right)
        })
        assert.ok(fits, 'Header controls overlap at ' + width + 'px on ' + name)
        assert.doesNotMatch(await page.locator('body').textContent(), /multitasking|side video|on the side/i)
        if (name === 'timeline') {
          await page.locator('.board input').fill('60')
          assert.equal(await page.locator('.readout strong').textContent(), '15:00')
          assert.deepEqual(await page.locator('.board time').allTextContents(), ['30m', '30m'])
        }
        await page.locator('.scrubber input').fill('16')
        assert.deepEqual(await page.locator('.track b').allTextContents(), ['16m', '0m'])
        await page.locator('.scrubber input').fill('44')
        assert.equal(await page.locator('.total b').textContent(), '44m 00s')
        assert.deepEqual(await page.locator('.track b').allTextContents(), ['30m', '14m'])
        if (width === 390) {
          await page.locator('#menu').click()
          await page.locator('nav a').first().click()
          assert.ok(page.url().endsWith('#how'))
        }
        if (name === 'valley' && [1440, 390].includes(width)) {
          await app.locator('button.row').first().click()
          await app.locator('dialog[open] .sessions').waitFor()
          await app.locator('#close').click()
          for (const view of ['Timeline', 'Applications', 'Websites', 'Displays', 'Settings', 'Overview']) {
            await app.locator('nav [data-nav="' + view + '"]').click()
            assert.equal(await app.locator('h1').textContent(), view)
          }
          await app.locator('[data-action="prev"]').click()
          await app.locator('[data-action="next"]').click()
          assert.match(await app.locator('#date').textContent(), /Today/)
          await page.locator('summary').first().click()
          assert.ok(await page.locator('details[open] p').first().isVisible())
          const downloadLink = page.locator('[download]')
          assert.equal(await downloadLink.getAttribute('href'), 'Dayfold-Mac.dmg')
          if (!webOnly) {
            const pending = page.waitForEvent('download')
            await downloadLink.click()
            const download = await pending
            assert.equal(download.suggestedFilename(), 'Dayfold-Mac.dmg')
            assert.deepEqual(fs.readFileSync(await download.path()), fs.readFileSync('site/Dayfold-Mac.dmg'))
          }
        }
        await page.close()
      }
    }
    const gallery = await browser.newPage()
    await gallery.goto(pathToFileURL('designs.html').href)
    for (const style of ['valley', 'timeline', 'privacy', 'valley']) {
      await gallery.locator('a[href="#' + style + '"]').click()
      await gallery
        .frameLocator('iframe')
        .locator(
          style === 'valley'
            ? 'body:not(.private):not(.timeline) h1'
            : 'body.' + (style === 'privacy' ? 'private' : style) + ' h1',
        )
        .waitFor()
      assert.equal(await gallery.locator('a[aria-current]').getAttribute('href'), '#' + style)
    }
    await gallery.close()
    assert.deepEqual(errors, [])
    console.log(
      'Passed 3 landing designs at 5 sizes, GitHub icon, dashboard navigation, details, calendar, FAQ, ' +
        (webOnly ? 'download link' : 'DMG download'),
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
