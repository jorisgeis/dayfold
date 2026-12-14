const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const home = pathToFileURL('site/index.html').href
const webOnly = process.argv.includes('--web-only')
const errors = []
async function run() {
  fs.mkdirSync('build', { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  try {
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
