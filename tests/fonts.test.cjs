const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { fixture } = require('./helper.cjs')
const { chromium } = require('playwright-core')
const { createService } = require('../src/service')
test('JetBrainsMono NF and Noto Sans SC render the UI, Han and Nerd Font terminal cells after a slow load', async (t) => {
  const origin = 'http://127.0.0.1:29581',
    password = 'temporary-password'
  const app = createService({
    origin,
    security: await fixture(password),
    browser: { async shutdown() {} },
    terminal(ws) {
      ws.once('message', () => ws.send('ABC中文龟\uf120'))
    },
  })
  app.server.listen(29581, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  const b = await chromium.launch({ channel: 'chrome' })
  t.after(() => b.close())
  const page = await b.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('console', (m) => {
    if (/decode downloaded font|OTS parsing|violates.*font-src/i.test(m.text()))
      errors.push(m.text())
  })
  const { promise, resolve } = Promise.withResolvers()
  await page.route('**/jetbrains-400-ui-*.woff2', async (route) => {
    await promise
    await route.continue()
  })
  await page.goto(origin + '/desk/', { waitUntil: 'domcontentloaded' })
  await page.fill('#username', 'tester')
  await page.fill('#key', password)
  await page.click('#login button')
  await page.waitForSelector('#status.good')
  await page.waitForFunction(() =>
    document.querySelector('.xterm-rows').textContent.includes('ABC')
  )
  resolve()
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('.xterm-rows > div')).fontFamily.includes(
      'JetBrainsMono NF'
    )
  )
  const result = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const c = document.createElement('canvas').getContext('2d')
    c.font = '15px "JetBrainsMono NF", "Noto Sans SC Variable"'
    const w = (s) => c.measureText(s).width
    return {
      widths: [w('A'), w('中')],
      cursor:
        document.querySelector('.xterm-cursor').getBoundingClientRect().left -
        document.querySelector('.xterm-rows > div').getBoundingClientRect().left,
      family: ['body', 'button', '#address', '#fileSearch', '#key', '#ime', 'select'].map(
        (s) => getComputedStyle(document.querySelector(s)).fontFamily
      ),
    }
  })
  assert.ok(result.family.every((f) => f.includes('Geist') && !/JetBrains/.test(f)))
  assert.deepEqual(result.widths.map(Math.round), [9, 15])
  assert.equal(Math.round(result.cursor), 90) // 3 Latin + 3 double-width Han + 1 icon
  const dev = await page.context().newCDPSession(page)
  await dev.send('DOM.enable')
  await dev.send('CSS.enable')
  const { root } = await dev.send('DOM.getDocument')
  for (const selector of ['#status', '.xterm-rows > div']) {
    const { nodeId } = await dev.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await dev.send('CSS.getPlatformFontsForNode', { nodeId })
    if (!selector.startsWith('.xterm')) {
      assert.ok(
        fonts.length && fonts.every((f) => !/JetBrains/.test(f.familyName)),
        JSON.stringify(fonts)
      )
      if (selector === '#status')
        assert.ok(
          fonts.some((f) => f.isCustomFont && f.familyName.includes('Geist')),
          JSON.stringify(fonts)
        )
      continue
    }
    assert.ok(
      fonts.some((f) => f.familyName.includes('Noto Sans SC')) &&
        fonts.some((f) => f.familyName.includes('JetBrainsMono') && f.glyphCount >= 4),
      JSON.stringify(fonts)
    )
  }
  assert.deepEqual(errors, [])
})
