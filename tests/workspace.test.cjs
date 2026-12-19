const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { fixture } = require('./helper.cjs')
const { chromium } = require('playwright-core')
const { createService } = require('../src/service')

test('Shift input and terminal geometry on desktop and narrow displays', async (t) => {
  const origin = 'http://127.0.0.1:29584',
    password = 'temporary-password',
    keys = []
  const app = createService({
    origin,
    security: await fixture(password),
    browser: { async shutdown() {} },
    terminal(ws) {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type === 'input') keys.push(msg.text)
        if (msg.type === 'resize') ws.send('\x1b[2J\x1b[' + msg.rows + ';1HLast line')
      })
    },
  })
  app.server.listen(29584, '127.0.0.1')
  await once(app.server, 'listening')
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(async () => {
    await browser.close()
    await app.stop()
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }))
  await page.goto(origin + '/desk/')
  await page.fill('#username', 'tester')
  await page.fill('#key', password)
  await page.click('#login button')
  await page.waitForSelector('#status.good')
  for (const id of ['#new', '#tmuxHint'])
    assert.equal(await page.locator(id).evaluate((el) => el.hidden), process.platform === 'win32')
  assert.ok((await page.textContent('#status')).includes(require('../src/platform').terminalName))
  await page.waitForFunction(() =>
    document.querySelector('.xterm-rows > div:last-child')?.textContent.includes('Last line')
  )
  await page.keyboard.down('Shift')
  for (const key of ['KeyA', 'KeyA', 'Digit1', 'Semicolon', 'Slash', 'KeyZ'])
    await page.keyboard.press(key)
  await page.keyboard.up('Shift')
  // Some IMEs deliver keypress and commit the same character to the textarea.
  for (const char of ['!', 'B', '：']) {
    await page.evaluate(async (char) => {
      const el = document.activeElement
      const options = {
        bubbles: true,
        cancelable: true,
        shiftKey: true,
        code: char === 'B' ? 'KeyB' : 'Digit1',
      }
      el.dispatchEvent(new KeyboardEvent('keydown', { ...options, key: 'Process', keyCode: 229 }))
      const send = el.dispatchEvent(
        new KeyboardEvent('keypress', { ...options, key: char, charCode: char.charCodeAt(0) })
      )
      if (send) document.execCommand('insertText', false, char)
      el.dispatchEvent(new KeyboardEvent('keyup', { ...options, key: char }))
      await new Promise((r) => setTimeout(r, 20))
    }, char)
  }
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Enter')
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(keys.join(''), 'AA!:?Z!B：\n\r')
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [720, 600],
    [390, 740],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    )
    const bounds = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      return {
        header: box('header').height,
        footer: box('footer').height,
        gap: box('footer').top - box('.xterm-screen').bottom,
        overflow: box('.xterm-screen').right - box('#terminal').right,
        scroll: document.documentElement.scrollHeight,
      }
    })
    if (width >= 720) assert.ok(bounds.header <= 46, JSON.stringify(bounds))
    assert.equal(bounds.footer, 29)
    assert.ok(
      bounds.gap >= 4 && bounds.overflow <= 0 && bounds.scroll <= height,
      JSON.stringify(bounds)
    )
  }
})
