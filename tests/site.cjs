const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const home = pathToFileURL('site/index.html').href
const errors = []
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  try {
    for (const name of ['valley', 'overlap', 'privacy']) {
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
        if (name === 'overlap') {
          await page.locator('.board input').fill('60')
          assert.equal(await page.locator('.readout strong').textContent(), '15:00')
        }
        await page.locator('.scrubber input').fill('44')
        assert.equal(await page.locator('.total b').textContent(), '44m 00s')
        assert.equal(await page.locator('.second b').textContent(), '14m')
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
          const pending = page.waitForEvent('download')
          await downloadLink.click()
          const download = await pending
          assert.equal(download.suggestedFilename(), 'Dayfold-Mac.dmg')
          assert.deepEqual(fs.readFileSync(await download.path()), fs.readFileSync('site/Dayfold-Mac.dmg'))
        }
        await page.close()
      }
    }
    const gallery = await browser.newPage()
    await gallery.goto(pathToFileURL('designs.html').href)
    for (const style of ['valley', 'overlap', 'privacy', 'valley']) {
      await gallery.locator('a[href="#' + style + '"]').click()
      await gallery
        .frameLocator('iframe')
        .locator(
          style === 'valley'
            ? 'body:not(.private):not(.overlap) h1'
            : 'body.' + (style === 'privacy' ? 'private' : style) + ' h1',
        )
        .waitFor()
      assert.equal(await gallery.locator('a[aria-current]').getAttribute('href'), '#' + style)
    }
    await gallery.close()
    assert.deepEqual(errors, [])
    console.log(
      'Passed 3 landing designs at 5 sizes, dashboard navigation, details, calendar, FAQ, download target',
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
