const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { fixture, launchClient } = require('./helper.cjs')
const { createService } = require('../src/service.cts')

test('Shift input and terminal geometry on desktop and narrow displays', async (t) => {
  const origin = 'http://127.0.0.1:29584',
    password = 'temporary-passwordA1!',
    keys = []
  let current,
    connections = 0
  const app = createService({
    origin,
    deviceName: 'Mac mini',
    security: await fixture(password),
    browser: { async shutdown() {} },
    terminal(ws) {
      current = ws
      connections++
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw)
        if (msg.type === 'input') keys.push(msg.text)
        if (msg.type === 'resize') ws.send('\x1b[2J\x1b[' + msg.rows + ';1HLast line')
      })
    },
  })
  app.server.listen(29584, '127.0.0.1')
  await once(app.server, 'listening')
  const browser = await launchClient()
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
  assert.equal(await page.locator('#new,#manageSessions,#sessionPanel').count(), 0)
  assert.doesNotMatch(await page.textContent('#tmuxKeys'), /切换会话/)
  assert.deepEqual(await page.locator('#engine option').allTextContents(), ['Google', 'Bing'])
  assert.equal(await page.textContent('#status'), 'Mac mini')
  assert.equal(await page.title(), 'MiniDesk · Mac mini')
  assert.equal(await page.isVisible('#tmuxHint'), process.platform !== 'win32')
  if (process.platform !== 'win32') assert.match(await page.textContent('#tmuxKeys'), /新建窗口/)
  await page.waitForFunction(() =>
    document.querySelector('.xterm-rows > div:last-child')?.textContent.includes('Last line')
  )
  await page.click('#status')
  await page.waitForFunction(() =>
    document.getElementById('networkRows').textContent.includes('本机直连')
  )
  assert.match(await page.textContent('#networkHealth'), /ms/)
  await page.selectOption('#qualityMode', 'clear')
  assert.equal(await page.evaluate(() => localStorage.getItem('minidesk.quality')), 'clear')
  if (process.env.MD_SCREENSHOTS)
    await page
      .locator('#diagnosis')
      .screenshot({ path: process.env.MD_SCREENSHOTS + '/connection.png' })
  await page.click('#closeDiagnosis')
  current.terminate()
  await page.waitForFunction(() => !document.querySelector('#status').classList.contains('good'))
  await page.waitForSelector('#status.good')
  assert.equal(connections, 2)
  await page.click('#terminalViewport')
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
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+e')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+b')
  await page.keyboard.press('c')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Enter')
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(keys.join(''), 'AA!:?Z!B：\x01\x05\x0b\x02c\n\n\r')
  await page.evaluate(() => {
    document.querySelector('#files').hidden = false
    return document.fonts.ready
  })
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [720, 600],
    [390, 740],
    [375, 667],
    [320, 568],
    [1024, 659],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    )
    const bounds = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      return {
        clipped:
          document.querySelector('#status').clientWidth <
          document.querySelector('#status').scrollWidth,
        header: box('header').height,
        footer: box('footer').height,
        gap: box('footer').top - box('.xterm-screen').bottom,
        overflow: box('.xterm-screen').right - box('#terminal').right,
        scroll: document.documentElement.scrollHeight,
      }
    })
    assert.ok(bounds.header <= 46, JSON.stringify(bounds))
    assert.equal(bounds.footer, 29)
    assert.equal(bounds.clipped, false, String(width))
    assert.ok(
      Math.abs(bounds.gap - 6) < 0.6 && bounds.overflow <= 0 && bounds.scroll <= height,
      JSON.stringify(bounds)
    )
  }
  await page.evaluate(() => {
    document.querySelector('aside').hidden = false
  })
  for (const height of [768, 771, 879, 900]) {
    await page.setViewportSize({ width: 1280, height })
    await page.waitForFunction(
      () =>
        Math.abs(
          document.querySelector('footer').getBoundingClientRect().top -
            document.querySelector('.xterm-screen').getBoundingClientRect().bottom -
            6
        ) < 0.6
    )
  }

  await page.evaluate(() => {
    document.querySelector('#browserBar').hidden = false
  })
  for (const [width, paneWidth] of [
    [1280, 640],
    [1280, 300],
    [320, 320],
    [375, 375],
  ]) {
    await page.setViewportSize({ width, height: 800 })
    const layout = await page.evaluate((paneWidth) => {
      document.querySelector('aside').style.width = paneWidth + 'px'
      const nav = document.querySelector('#nav')
      const address = nav.querySelector('#address').getBoundingClientRect()
      return {
        overflow: nav.scrollWidth - nav.clientWidth,
        addressWidth: address.width,
        sameRow: address.top === nav.lastElementChild.getBoundingClientRect().top,
        stacked: address.top > nav.querySelector('#engine').getBoundingClientRect().top,
      }
    }, paneWidth)
    assert.equal(layout.overflow, 0)
    assert.ok(layout.addressWidth >= 100, JSON.stringify(layout))
    assert.ok(layout.sameRow)
    assert.equal(layout.stacked, paneWidth <= 320)
  }
  await page.focus('#reload')
  await page.keyboard.press('Tab')
  assert.equal(await page.locator('#engine:focus-visible').count(), 1)
})

test('login precedes terminal scripts and an interrupted startup can be retried', async (t) => {
  const origin = 'http://127.0.0.1:29584',
    password = 'temporary-passwordA1!'
  const app = createService({ origin, security: await fixture(password), terminal() {} })
  app.server.listen(29584, '127.0.0.1')
  await once(app.server, 'listening')
  const browser = await launchClient()
  t.after(async () => {
    await browser.close()
    await app.stop()
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  let requested = false
  await page.route(
    '**/xterm.js',
    (r) => {
      requested = true
      return r.abort()
    },
    { times: 1 }
  )
  const gate = Promise.withResolvers()
  await page.route(
    '**/desk/check',
    async (r) => {
      await gate.promise
      await r.continue()
    },
    { times: 1 }
  )
  await page.goto(origin + '/desk/')
  await page.waitForSelector('#startup')
  assert.ok(!(await page.isVisible('#login')))
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.querySelector('#startup .brand'), '::after').animationName
    ),
    'cursorBlink'
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await page.evaluate(
      () => getComputedStyle(document.querySelector('#startup .brand'), '::after').display
    ),
    'none'
  )
  gate.resolve()
  await page.fill('#username', 'tester')
  await page.fill('#key', password)
  assert.equal(requested, false)
  await page.click('#login button')
  await page.waitForSelector('#startup.failed a')
  assert.equal(requested, true)
  assert.ok(!(await page.isVisible('main')))
  await page.click('#startup a')
  await page.waitForSelector('#status.good')
  assert.ok(!(await page.isVisible('#startup')))
})
