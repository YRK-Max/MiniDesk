const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { terminal } = require('../src/terminal.cts')
const { tools, defaults } = require('../src/config')
const { createService } = require('../src/service')
const { fixture, launchClient } = require('./helper.cjs')
const net = require('node:net')
test(
  'drag actual tmux history to the top, middle and live output',
  { skip: process.platform === 'win32', timeout: 25000 },
  async (t) => {
    const socket = 'scroll-' + randomUUID(),
      executable = tools(defaults).tmux
    const tmux = (...args) =>
      execFileSync(executable, ['-L', socket, ...args], { encoding: 'utf8' }).trim()
    const session = 'demo'
    tmux(
      '-f',
      '/dev/null',
      'new-session',
      '-d',
      '-s',
      session,
      '-x',
      '80',
      '-y',
      '30',
      'seq 1 600; sleep 80'
    )
    t.after(() => spawnSync(executable, ['-L', socket, 'kill-server']))
    const listener = net.createServer().listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const port = listener.address().port
    await new Promise((resolve) => listener.close(resolve))
    const origin = 'http://127.0.0.1:' + port,
      password = 'Temporary1!'
    let client
    const app = createService({
      origin,
      security: await fixture(password),
      terminal: (ws) => {
        client = ws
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
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.goto(origin + '/desk/')
    await page.fill('#username', 'tester')
    await page.fill('#key', password)
    await page.click('#login button')
    const thumb = page.locator('#historyThumb'),
      rail = page.locator('#historyRail')
    await thumb.waitFor()
    await page.click('#manageSessions')
    await page.waitForSelector('#sessionList button')
    await page.fill('#sessionName', 'lab')
    await page.click('#saveSession')
    await page.waitForSelector('#sessionPanel', { state: 'hidden' })
    await page.click('#manageSessions')
    await page.getByText('重命名', { exact: true }).click()
    await page.fill('#sessionName', 'lab2')
    await page.click('#saveSession')
    await page.getByText('lab2 · 当前').waitFor()
    await page.click('#closeSessions')
    client.terminate()
    await page.waitForSelector('#status:not(.good)')
    await page.waitForSelector('#status.good')
    await thumb.waitFor()
    assert.equal(tmux('list-clients', '-F', '#{session_name}'), 'demo--desk--lab2')
    await page.click('#manageSessions')
    await page.getByText('主会话', { exact: true }).click()
    await page.waitForSelector('#sessionPanel', { state: 'hidden' })
    await thumb.waitFor()
    await page.waitForFunction(() =>
      document.querySelector('#historyRail').title.includes('拖动查看')
    )
    const box = await rail.boundingBox()
    async function drag(fraction, ready) {
      const handle = await thumb.boundingBox()
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + 6, box.y + box.height * fraction, { steps: 6 })
      await page.mouse.up()
      // tmux processes the final seek asynchronously, especially under CI load.
      const deadline = Date.now() + 3000
      while (!ready() && Date.now() < deadline) await page.waitForTimeout(60)
    }
    const state = () =>
      tmux('display-message', '-p', '#{history_size}:#{scroll_position}:#{pane_mode}').split(':')
    await page.hover('#terminalViewport')
    await page.mouse.wheel(0, -440)
    await page.waitForFunction(
      () => Number(document.querySelector('#historyRail').getAttribute('aria-valuenow')) < 100
    )
    await page.keyboard.press('Shift+End')
    await page.waitForFunction(
      () => document.querySelector('#historyRail').getAttribute('aria-valuenow') === '100'
    )
    await page.keyboard.press('Control+Shift+f')
    await page.fill('#findText', '123')
    await page.press('#findText', 'Enter')
    await page.locator('#findResults button').filter({ hasText: '123' }).click()
    await page.waitForFunction(
      () => Number(document.getElementById('historyRail').getAttribute('aria-valuenow')) < 50
    )
    await page.waitForFunction(() =>
      document.querySelector('.xterm-rows').textContent.includes('123')
    )
    await page.keyboard.press('Shift+End')
    await page.waitForFunction(
      () => document.getElementById('historyRail').getAttribute('aria-valuenow') === '100'
    )
    await page.waitForTimeout(200)
    assert.equal(state()[2], '')
    await drag(0, () => {
      const [size, pos, mode] = state()
      return mode === 'copy-mode' && pos === size
    })
    const [size, position, mode] = state()
    assert.ok(Number(size) > 400)
    assert.equal(mode, 'copy-mode')
    assert.equal(position, size)
    await drag(0.5, () => Math.abs(Number(state()[1]) - Number(size) / 2) < 2)
    assert.ok(Math.abs(Number(state()[1]) - Number(size) / 2) < 2)
    await drag(1, () => state()[2] === '')
    assert.equal(state()[2], '')
    await page.waitForFunction(() =>
      document.activeElement.classList.contains('xterm-helper-textarea')
    )
    // Exercise an alternate-screen application which owns mouse scrolling.
    tmux('set-option', 'mouse', 'on')
    tmux(
      'new-window',
      '-t',
      session,
      String.raw`stty raw -echo; printf '\033[?1049h\033[?1000h\033[?1006h'; dd bs=1 count=1 2>/dev/null | od -An -tu1; sleep 60`
    )
    await page.waitForTimeout(300)
    await rail.hover()
    await page.waitForSelector('#historyRail.appScroll')
    await drag(0, () => /27/.test(tmux('capture-pane', '-p')))
    assert.match(tmux('capture-pane', '-p'), /27/)
  }
)
