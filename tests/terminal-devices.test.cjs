const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { randomUUID } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const { devices } = require('playwright-core')
const { fixture, launchClient } = require('./helper.cjs')
const { createService } = require('../src/service.cts')
const { terminal } = require('../src/terminal.cts')
const { findTool } = require('../src/config.cts')

test(
  'phone rotation and reconnect preserve independent desktop and mobile tmux panes',
  { skip: process.platform === 'win32', timeout: 25000 },
  async (t) => {
    const socket = 'devices-' + randomUUID()
    const executable = findTool('tmux')
    const session = 'desk'
    const tmux = (...args) =>
      execFileSync(executable, ['-L', socket, ...args], { encoding: 'utf8' }).trim()
    tmux('-f', '/dev/null', 'new-session', '-d', '-s', session, 'cat')
    t.after(() => spawnSync(executable, ['-L', socket, 'kill-server']))
    const listener = require('node:net').createServer().listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const port = listener.address().port
    await new Promise((resolve) => listener.close(resolve))
    const origin = 'http://127.0.0.1:' + port
    const password = 'Test-devices1!'
    const app = createService({
      origin,
      security: await fixture(password),
      terminal: (ws) => terminal(ws, { executable, socket, session }),
    })
    app.server.listen(port, '127.0.0.1')
    await once(app.server, 'listening')
    const browser = await launchClient()
    t.after(async () => {
      await browser.close()
      await app.stop()
    })
    async function open(options) {
      const page = await browser.newPage(options)
      page.setDefaultTimeout(5000)
      await page.goto(origin + '/desk/')
      await page.fill('#username', 'tester')
      await page.fill('#key', password)
      await page.click('#login button')
      await page.waitForSelector('#status.good')
      return page
    }
    function clients() {
      const format = '#{session_name} #{pane_id} #{window_width} #{window_height} #{client_pid}'
      return Object.fromEntries(
        tmux('list-clients', '-F', format)
          .split('\n')
          .map((line) => {
            const [name, pane, width, height, pid] = line.split(' ')
            return [name, { pane, pid, width: Number(width), height: Number(height) }]
          })
      )
    }
    const desktop = await open({ viewport: { width: 1440, height: 900 } })
    await desktop.keyboard.type('desktop-only')
    await desktop.getByText('desktop-only').first().waitFor()
    const initial = clients().desk
    const phone = await open(devices['iPhone 13'])
    async function checkMobile(ready) {
      const deadline = Date.now() + 4000
      while (Date.now() < deadline) {
        const state = clients()
        assert.deepEqual(state.desk, initial)
        const mobile = state['desk~mobile']
        if (mobile && ready(mobile)) return mobile
        await phone.waitForTimeout(60)
      }
      assert.fail(JSON.stringify(clients()))
    }
    const portrait = await checkMobile((m) => m.width < initial.width)
    assert.notEqual(portrait.pane, initial.pane)
    await phone.keyboard.press('ArrowUp')
    await phone.setViewportSize({ width: 844, height: 390 })
    const landscape = await checkMobile(
      (m) => m.width > portrait.width && m.height < portrait.height
    )
    assert.equal(landscape.pane, portrait.pane)
    await phone.reload()
    await phone.waitForSelector('#status.good')
    await checkMobile(
      (m) => m.pid !== portrait.pid && m.pane === portrait.pane && m.width === landscape.width
    )
    assert.match(tmux('capture-pane', '-p', '-t', initial.pane), /desktop-only/)
  }
)
