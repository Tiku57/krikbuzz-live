import { chromium } from 'playwright'
import { createApp } from '../src/server.js'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const app = await createApp({ path: ':memory:', interval: 0 })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 970 },
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })
  page.setDefaultTimeout(5500)
  await page.goto(url)
  await page.locator('#status.ok').waitFor({ state: 'attached' })
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  for (const [width, height] of [
    [1440, 970],
    [390, 844],
    [320, 760],
    [840, 980],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/' + width + '.png' })
  }
  await page.locator('#account').click()
  await page.locator('[data-action=signup]').click()
  await page.locator('[name=name]').fill('Test Fan')
  await page.locator('[name=email]').fill('test@example.test')
  await page.locator('[name=password]').fill(randomUUID())
  await page.locator('#authform button').click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('[data-bucket="6-10"]').click()
  await page.locator('#lock').click()
  await page.getByText('Prediction locked', { exact: true }).first().waitFor()
  await page.locator('#suggestions button').first().click()
  await page
    .getByText(/leads with/)
    .first()
    .waitFor()
  await page.locator('[data-social=chat]').click()
  await page.locator('#text').fill('Great shot!')
  await page.locator('#chatform button').click()
  await page.getByText('Great shot!').waitFor()
  await context.setOffline(true)
  await page.reload()
  await page.locator('#notice').waitFor()
  await page.locator('[data-view=scorecard]').click()
  await page.locator('table').first().waitFor()
  app.tick('4')
  await context.setOffline(false)
  await page.locator('#status.ok').waitFor({ state: 'attached' })
  assert.equal(
    await page.locator('#score').textContent(),
    app.s.last().runs + '/' + app.s.last().wickets,
  )
  // Simulate replacement of ephemeral storage while a phone is disconnected.
  await context.setOffline(true)
  await page.locator('#notice').waitFor()
  app.s.sql('DELETE FROM balls').run()
  app.tick('Wd')
  await context.setOffline(false)
  await page.locator('#status.ok').waitFor({ state: 'attached' })
  assert.equal(await page.locator('#score').textContent(), '1/0')
  assert.equal(await page.locator('#overs').textContent(), '(0.0 ov)')
  assert.deepEqual(errors, [])
  console.log(
    'Layouts, sign-up, prediction, Q&A, chat, offline reload and replay passed',
  )
} finally {
  await browser.close()
  app.stop()
}
