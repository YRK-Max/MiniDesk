const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { terminal } = require('../src/terminal.cts')
const { tools, defaults } = require('../src/config.cts')
const { createService } = require('../src/service.cts')
const { fixture, launchClient } = require('./helper.cjs')
const net = require('node:net')
test(
  'copy only visible cells of the starting tmux pane with mouse and touch',
  { skip: process.platform === 'win32', timeout: 25000 },
  async (t) => {
    const socket = 'copy-' + randomUUID(),
      executable = tools(defaults).tmux
    const tmux = (...args) =>
      execFileSync(executable, ['-L', socket, ...args], { encoding: 'utf8' }).trim()
    const session = 'demo'
    const print = (text) =>
      "printf '%s\\n' " +
      text
        .split('|')
        .map((line) => "'" + line + "'")
        .join(' ') +
      '; sleep 60'
    for (const name of [session, session + '~mobile']) {
      tmux(
        '-f',
        '/dev/null',
        'new-session',
        '-d',
        '-s',
        name,
        '-x',
        '120',
        '-y',
        '30',
        print('ABC左侧|  缩进│测试|END-LEFT')
      )
      tmux('split-window', '-h', '-t', '=' + name + ':', print('RIGHT-1|RIGHT-2|RIGHT-3'))
      tmux('split-window', '-v', '-t', '=' + name + ':', print('BOTTOM-1|BOTTOM-2|BOTTOM-3'))
    }
    t.after(() => spawnSync(executable, ['-L', socket, 'kill-server']))
    const listener = net.createServer().listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const port = listener.address().port
    await new Promise((resolve) => listener.close(resolve))
    const origin = 'http://127.0.0.1:' + port,
      password = 'Temporary1!'
    const app = createService({
      origin,
      security: await fixture(password),
      terminal: (ws) => {
        terminal(ws, { executable, socket, session })
      },
    })
    app.server.listen(port, '127.0.0.1')
    await once(app.server, 'listening')
    const browser = await launchClient()
    t.after(async () => {
      await browser.close()
      await app.stop()
    })
    for (const mobile of [false, true]) {
      const page = await browser.newPage(
        mobile ? { ...require('playwright-core').devices['iPhone 13'] } : {}
      )
      await page.addInitScript(() =>
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            async writeText(text) {
              window.copied = text
            },
          },
        })
      )
      page.setDefaultTimeout(5000)
      await page.goto(origin + '/desk/')
      await page.fill('#username', 'tester')
      await page.fill('#key', password)
      await page.click('#login button')
      await page.waitForSelector('#historyThumb')
      await page.waitForFunction(() =>
        document.querySelector('.xterm-rows').textContent.includes('RIGHT-3')
      )
      const [cols, rows, right, bottom] = tmux(
        'display-message',
        '-p',
        '-t',
        '=' + session + (mobile ? '~mobile' : '') + ':',
        '#{window_width} #{client_height} #{pane_left} #{pane_top}'
      )
        .split(' ')
        .map(Number)
      const screen = await page.locator('.xterm-screen').boundingBox()
      const cell = (x, y) => ({
        x: screen.x + ((x + 0.1) * screen.width) / cols,
        y: screen.y + ((y + 0.5) * screen.height) / rows,
      })
      async function drag(a, b) {
        await page.evaluate(() => (window.copied = null))
        if (mobile) {
          const cdp = await page.context().newCDPSession(page)
          const send = (type, touchPoints) =>
            cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
          await send('touchStart', [a])
          await page.waitForTimeout(550)
          await send('touchMove', [b])
          await send('touchEnd', [])
          await cdp.detach()
        } else {
          await page.mouse.move(a.x, a.y)
          await page.mouse.down()
          await page.mouse.move(b.x, b.y, { steps: 6 })
          await page.mouse.up()
        }
        await page.waitForFunction(() => window.copied != null)
        return page.evaluate(() => window.copied)
      }
      const text = await drag(cell(1, 0), cell(mobile ? 2 : 3, 2))
      assert.match(
        await page.locator('.xterm-selection').evaluate((el) => getComputedStyle(el).clipPath),
        /^inset\(/
      )
      assert.equal(text, 'BC左侧\n  缩进│测试\nEND')
      assert.equal(
        await drag(cell(right + (mobile ? 4 : 5), 2), cell(right + 1, 0)),
        'IGHT-1\nRIGHT-2\nRIGHT'
      )
      if (!mobile) {
        await page.evaluate(() => (window.copied = null))
        await page.keyboard.press('Control+Shift+c')
        await page.waitForFunction(() => window.copied != null)
        assert.equal(await page.evaluate(() => window.copied), 'IGHT-1\nRIGHT-2\nRIGHT')
        assert.equal(
          await page.evaluate(() => {
            const clipboardData = new DataTransfer()
            document
              .querySelector('.xterm-helper-textarea')
              .dispatchEvent(
                new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData })
              )
            return clipboardData.getData('text/plain')
          }),
          'IGHT-1\nRIGHT-2\nRIGHT'
        )
        assert.equal(await drag(cell(0, 0), cell(right + 3, 2)), 'ABC左侧\n  缩进│测试\nEND-LEFT')
        const clipped = await drag(cell(right, 0), cell(right + 5, bottom + 1))
        assert.equal(clipped.trimEnd(), 'RIGHT-1\nRIGHT-2\nRIGHT-3')
        assert.equal(await drag(cell(right, bottom), cell(right + 3, bottom + 1)), 'BOTTOM-1\nBOT')
      }
      await page.close()
    }
  }
)
