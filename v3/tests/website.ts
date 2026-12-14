import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const base = 'https://openbilanz.de/'
  if (!process.env.LIVE_SITE)
    await page.route('**/*', (route) => {
      const pathname = new URL(route.request().url()).pathname
      const path = pathname === '/' ? 'index.html' : pathname.slice(1)
      if (!['index.html', 'home.js', 'home.css'].includes(path) && !path.startsWith('assets/'))
        return route.abort()
      return route.fulfill({
        path: resolve(path.startsWith('assets/') ? '../public' : '../website', path),
      })
    })
  page.setDefaultTimeout(4500)
  for (const width of [320, 375, 390, 851, 1061, 1280]) {
    await page.setViewportSize({ width, height: 880 })
    await page.goto(base)
    await page.getByText('Hosting mit Passkey').waitFor()
    assert.equal(await page.locator('a[href="/v2/"]').count(), 0)
    assert.equal(await page.locator('.notice a').getAttribute('href'), '/app/?open=v2')
    assert.equal(await page.locator('nav .button').getAttribute('href'), '/app/')
    for (const selector of [
      'nav .signup',
      '.hero .signup',
      '.pilot-links a:first-child',
      '#zugang a:first-child',
    ]) {
      const link = page.locator(selector).first()
      assert.equal(await link.getAttribute('href'), 'https://anmelden.kunden.openbilanz.de/')
      if (selector.includes('.signup')) {
        assert.match(await link.innerText(), /registrieren/i)
        const box = await link.boundingBox()
        assert.ok(box && box.y + box.height < 680 && box.height >= 38)
      }
    }
    await page.getByLabel('Eine Stunde mehr').click()
    assert.match(await page.locator('#gross').innerText(), /618,80/)
    await page.locator('.note a').click()
    for (const id of ['zugang', 'wechsel']) {
      await page.locator('#hosting a[href="#' + id + '"]').click()
      await page.locator('#' + id + '[open]').waitFor()
    }
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Überbreite ' + width
    )
    assert.ok(
      await page.evaluate(() =>
        Array.from(document.links)
          .filter((a) => a.hash && a.origin === location.origin)
          .every((a) => document.getElementById(a.hash.slice(1)))
      )
    )
    console.log('Startseite OK', width)
  }
} finally {
  await browser.close()
}
