import { chromium } from 'playwright'
import '../test/local-env.js'
import { createApp } from '../src/server.js'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
const app = await createApp({ path: ':memory:', interval: 0, seed: 0 })
// Fixed replay makes visual comparisons repeatable and guarantees all filters have data.
const overs = [
  '140102',
  '611004',
  '20W410',
  '440102',
  '211020',
  '046102',
  '121001',
  '4W1006',
  '010414',
  '221106',
  '410120',
  '602114',
  '104W6',
]
for (const outcome of overs.join('')) app.s.tick(outcome)
const operator = {
  email: 'operator@example.test',
  name: 'Operator',
  password: randomUUID(),
}
await app.s.auth('admin', operator)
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
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  async function checkLayout(view) {
    const delta = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    )
    assert.equal(delta, 0, view + ' at ' + page.viewportSize().width + 'px')
    assert.ok(await page.locator('#status').isVisible())
    assert.deepEqual(errors, [])
  }
  const dashboard = () =>
    page.viewportSize().width > 820 && page.viewportSize().height >= 640
  const matchPanel = page.locator('#matchPanel')
  async function shellBounds() {
    return page.evaluate(() => {
      const bounds = {}
      for (const selector of [
        'header',
        '#hero',
        'aside',
        '#predict',
        '#social',
        '#ranks',
        '#feed .tabs',
      ]) {
        const el = document.querySelector(selector)
        const { x, y, width, height } = el.getBoundingClientRect()
        bounds[selector] = [x, y, width, height]
        if (
          y < 0 ||
          y + height > innerHeight + 1 ||
          el.scrollHeight > el.clientHeight + 1
        )
          throw Error(
            'Clipped ' + selector + ' at ' + innerWidth + 'x' + innerHeight,
          )
      }
      if (
        scrollY !== 0 ||
        document.documentElement.scrollHeight > innerHeight ||
        document.querySelector('#miniScore').getClientRects().length
      )
        throw Error('Desktop shell escaped the viewport')
      return bounds
    })
  }
  async function wheelPanel() {
    const before = await shellBounds()
    const box = await matchPanel.boundingBox()
    const distance = await matchPanel.evaluate(
      (el) => el.scrollHeight - el.clientHeight,
    )
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7)
    await page.mouse.wheel(0, 420)
    if (distance > 0)
      await page.waitForFunction(
        () => document.querySelector('#matchPanel').scrollTop > 0,
      )
    assert.deepEqual(
      await shellBounds(),
      before,
      'wheel moved the desktop shell',
    )
  }
  async function scrollToHistory() {
    if (dashboard()) {
      await matchPanel.evaluate((el) => (el.scrollTop = 0))
      await wheelPanel()
      await page.locator('#latest').waitFor()
      const filters = await page.locator('#filters').boundingBox()
      const box = await matchPanel.boundingBox()
      assert.ok(
        Math.abs(filters.y - box.y) < 1,
        'filters should pin to the panel',
      )
    } else {
      await page.evaluate(() => {
        const list = document.getElementById('feedContent')
        window.scrollBy(0, list.getBoundingClientRect().top + 300)
      })
      await page.locator('#miniScore').waitFor()
      await page.locator('#latest').waitFor()
      const layout = await page.evaluate(() => {
        const el = (selector) => document.querySelector(selector)
        return {
          header: el('header').getBoundingClientRect().top === 0,
          score: el('#miniScore').innerText.includes(el('#score').innerText),
          natural:
            getComputedStyle(el('aside')).position === 'static' &&
            el('aside').getBoundingClientRect().top >
              el('#feed').getBoundingClientRect().bottom,
          page: scrollY > 0 && el('#matchPanel').scrollTop === 0,
        }
      })
      assert.ok(
        layout.header && layout.score && layout.page,
        JSON.stringify(layout),
      )
      if (page.viewportSize().width <= 820)
        assert.ok(layout.natural, JSON.stringify(layout))
    }
    await checkLayout('Reading earlier deliveries')
  }
  async function jumpToLatest() {
    await page.locator('#latest').click()
    if (dashboard()) {
      await page.waitForFunction(
        () => document.querySelector('#matchPanel').scrollTop === 0,
      )
      await page.locator('#latest').waitFor({ state: 'hidden' })
      return
    }
    await page.waitForFunction(() => {
      const rect = (id) => document.querySelector(id).getBoundingClientRect()
      const edge =
        innerWidth > 820 ? rect('#filters').bottom : rect('#miniScore').bottom
      return (
        rect('#feedContent').top >= edge - 1 &&
        rect('#feedContent').top < innerHeight
      )
    })
    await page.locator('#latest').waitFor({ state: 'hidden' })
  }
  page.setDefaultTimeout(5500)
  await page.goto(url)
  await page.locator('#status.ok').waitFor({ state: 'attached' })
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  for (const [width, height] of [
    [1440, 970],
    [1440, 900],
    [1280, 800],
    [821, 640],
    [390, 844],
    [320, 760],
    [840, 980],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => {
      await document.fonts.ready
      document.activeElement.blur()
      document.querySelector('#matchPanel').scrollTop = 0
      window.scrollTo(0, 0)
    })
    await checkLayout('Commentary')
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/' + width + '.png' })
    for (const [filter, selector] of [
      ['boundary', '.four,.six'],
      ['wicket', '.out'],
    ]) {
      await page.locator('[data-filter=' + filter + ']').click()
      assert.ok(
        await page
          .locator('.line')
          .evaluateAll(
            (rows, query) =>
              rows.length > 0 && rows.every((r) => r.matches(query)),
            selector,
          ),
      )
      await checkLayout(filter)
    }
    await page.locator('[data-filter=all]').click()
    await scrollToHistory()
    const lines = page.locator('#feedContent .line')
    const before = await lines.count()
    if (dashboard()) {
      await matchPanel.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await shellBounds()
    }
    await page.locator('[data-action=more]').click()
    assert.ok((await lines.count()) > before)
    await jumpToLatest()
    if (width > 820) await scrollToHistory()
    await page.locator('#tab-commentary').press('ArrowRight')
    await page.locator('table tr.in').first().waitFor()
    assert.equal(
      await page.locator('#tab-scorecard').getAttribute('aria-selected'),
      'true',
    )
    await checkLayout('Scorecard')
    if (dashboard()) {
      assert.equal(await matchPanel.evaluate((el) => el.scrollTop), 0)
      await wheelPanel()
    }
    await page.locator('#tab-scorecard').press('ArrowRight')
    await page.locator('.chart circle').first().waitFor()
    await checkLayout('Overs')
    if (dashboard()) {
      assert.equal(await matchPanel.evaluate((el) => el.scrollTop), 0)
      await wheelPanel()
    }
    await page.locator('#tab-overs').press('Home')
    assert.equal(await matchPanel.evaluate((el) => el.scrollTop), 0)
    if (width <= 820) {
      for (const section of ['predict', 'ask', 'chat', 'home']) {
        await page.locator('#mobile [data-action=' + section + ']').click()
        await checkLayout(section)
      }
      await page.locator('#mobile [data-action=ask]').click()
    }
    await page.locator('#tab-ask').press('ArrowLeft')
    await page
      .locator('#chatStatus')
      .getByText('Sign in to join chat')
      .waitFor()
    await page.locator('#text').fill('a'.repeat(250))
    assert.ok(await page.locator('#counter').isVisible())
    await checkLayout('Chat counter')
    await page.locator('#text').fill('')
    await page.locator('#tab-chat').press('ArrowRight')
    if (width <= 820) await page.locator('#mobile [data-action=home]').click()
    await page.locator('#account').click()
    await checkLayout('Account dialog')
    await page.keyboard.press('Escape')
    console.log(
      width + 'px passed layouts, keyboard tabs, filters and account dialog',
    )
  }
  // Exercise the shortest dashboard with every optional sidebar block active.
  for (const height of [640, 741, 800, 900]) {
    await page.setViewportSize({ width: 821, height })
    await page.evaluate(async () => {
      const { ranks } = await import('/render.js')
      document.getElementById('leaders').innerHTML = ranks(
        Array.from({ length: 5 }, (_, i) => ({
          userId: i,
          name: 'Long player name for layout check',
          points: 50 - i,
          correct: 3,
          played: 6,
        })),
      )
      for (const id of ['activePick', 'settled', 'privacy'])
        document.getElementById(id).hidden = false
      document.getElementById('activePick').textContent =
        'Active pick · Over 17 · 6-10 · 4 runs so far'
      document.getElementById('settled').textContent =
        'Over 16 · You picked 6-10 · +10 pts'
    })
    await shellBounds()
    assert.ok(
      await page
        .locator('.socialbody')
        .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      'prompt area at ' + height,
    )
  }
  await page.reload()
  await page.locator('#status.ok').waitFor()
  await page.setViewportSize({ width: 1280, height: 600 })
  await scrollToHistory()
  await jumpToLatest()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.setViewportSize({ width: 840, height: 980 })
  await page.locator('#account').click()
  await page.locator('[data-action=signup]').click()
  await page.locator('[name=name]').fill('Test Fan')
  await page.locator('[name=email]').fill('test@example.test')
  await page.locator('[name=password]').fill(randomUUID())
  await page.locator('#authform button').click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('#account').click()
  assert.equal(await page.locator('[data-action=simulate]').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('[data-bucket="6-10"]').click()
  await page.locator('#lock').click()
  await page.getByText('Prediction locked', { exact: true }).first().waitFor()
  await scrollToHistory()
  const anchor = page.locator('[data-seq="70"]')
  const y = (await anchor.boundingBox()).y
  app.tick('0')
  await page.locator('[data-seq="78"]').waitFor({ state: 'attached' })
  assert.ok(
    Math.abs((await anchor.boundingBox()).y - y) < 2,
    'new ball moved the reader',
  )
  await jumpToLatest()
  app.tick('Wd')
  await page.locator('#activePick').waitFor()
  assert.match(
    await page.locator('#activePick').innerText(),
    /Over 14.*6-10.*1 run/,
  )
  for (const outcome of '411000') app.tick(outcome)
  await page.locator('#settled').waitFor()
  assert.match(await page.locator('#settled').innerText(), /\+10 pts/)
  await page.locator('#leaders .mine').getByText('1/1 exact').waitFor()
  await page.locator('#suggestions button').first().click()
  await page
    .getByText(/leads with/)
    .first()
    .waitFor()
  for (const n of [1, 2, 0]) {
    const index = await page.locator('#answers small').count()
    await page.locator('#suggestions button').nth(n).click()
    await page.locator('#answers small').nth(index).waitFor()
  }
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [840, 720],
    [390, 844],
    [320, 760],
  ]) {
    await page.setViewportSize({ width, height })
    if (width <= 820) await page.locator('#mobile [data-action=ask]').click()
    await page.waitForFunction(() => {
      const box = document.querySelector('#answers')
      const last = box.lastElementChild.getBoundingClientRect()
      const chips = document.querySelector('#suggestions')
      return (
        last.bottom <= box.getBoundingClientRect().bottom + 1 &&
        last.top >= box.getBoundingClientRect().top - 1 &&
        chips.scrollHeight <= 55 &&
        chips.scrollWidth <= chips.clientWidth + 1
      )
    })
    await checkLayout('Latest answer and compact prompts')
    await page.locator('#tab-chat').click()
    await page.locator('#tab-ask').click()
    if (width > 820) {
      await scrollToHistory()
      if (process.env.SHOTS)
        await page.screenshot({
          path: process.env.SHOTS + '/history-' + width + '.png',
        })
      await shellBounds()
    } else await page.locator('#mobile [data-action=home]').click()
  }
  await page.setViewportSize({ width: 840, height: 980 })
  await page.locator('[data-social=chat]').click()
  await page.locator('#text').fill('Great shot!')
  await page.locator('#chatform button').click()
  await page.getByText('Great shot!').waitFor()
  while (!app.s.last().ended) app.tick('1')
  await page.locator('#highlights li').nth(2).waitFor()
  await page.locator('summary').click()
  assert.equal(await page.locator('#highlights').getAttribute('open'), null)
  app.tick('W')
  await page.locator('#rates').getByText(/RRR/).waitFor()
  assert.match(await page.locator('#crease').innerText(), /Steve Smith/)
  assert.match(await page.locator('#crease').innerText(), /Mitchell Marsh/)
  for (const width of [320, 390, 840, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await checkLayout('Chase')
  }
  await context.setOffline(true)
  await page.reload()
  await page.locator('#notice').waitFor()
  assert.match(await page.locator('#saved').innerText(), /Saved score · #/)
  await page.locator('[data-action=retry]').click()
  await page.locator('[data-view=scorecard]').click()
  await page.locator('table').first().waitFor()
  app.tick('4')
  await context.setOffline(false)
  await page.locator('#status.ok').waitFor({ state: 'attached' })
  assert.equal(
    await page.locator('#score').textContent(),
    app.s.last().runs + '/' + app.s.last().wickets,
  )
  await page.locator('#recap').waitFor()
  assert.match(
    await page.locator('#recapText').textContent(),
    /1 delivery missed · 4 runs/,
  )
  await page.locator('[data-action=missed]').click()
  await page.locator('#recap').waitFor({ state: 'hidden' })
  assert.equal(
    await page.evaluate(() => document.activeElement.dataset.seq),
    String(app.s.last().seq),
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
  await page.locator('#account').click()
  await page.locator('[data-action=logout]').click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('#account').click()
  await page.locator('[name=email]').fill(operator.email)
  await page.locator('[name=password]').fill(operator.password)
  await page.locator('#authform button').click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('#account').click()
  await page.locator('[data-action=simulate]').click()
  await page.getByText('Delivery #2 recorded.').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Dashboard and mobile scrolling, delivery history, live anchor, Q&A, sign-up, prediction, chat, offline reload and replay passed',
  )
} finally {
  await browser.close()
  app.stop()
}
