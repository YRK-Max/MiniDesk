const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const { launchClient } = require('./helper.cjs')
const { paths, findTool, load } = require('../src/config')
const { preferences } = require('../src/preferences')
function start(script, env, pattern) {
  const child = spawn(process.execPath, [script], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Server not ready')), 20000)
    child.stdout.on('data', (chunk) => {
      const match = String(chunk).match(pattern)
      if (match) {
        clearTimeout(timer)
        resolve(match[0])
      }
    })
    child.on('exit', () => {
      clearTimeout(timer)
      reject(Error('Server stopped'))
    })
  })
  return { child, ready }
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode) return
  const exit = once(child, 'exit')
  child.kill()
  await exit
}
test('browser bootstrap, authenticated settings and restart', { timeout: 75000 }, async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'md-web-'))
  const target = paths(path.join(base, 'state'))
  const env = { ...process.env, MINIDESK_HOME: target.dir }
  const secret = randomBytes(24).toString('hex')
  const probe = net.createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = String(probe.address().port)
  await new Promise((resolve) => probe.close(resolve))
  const origin = 'http://127.0.0.1:' + port
  let server = start('scripts/web-setup.js', env, /http:\/\/127\.0\.0\.1:\d+\/#\w+/)
  let client
  t.after(async () => {
    await client?.close()
    await stop(server.child)
    if (process.platform !== 'win32')
      spawnSync(findTool('tmux'), ['-L', target.socket, 'kill-server'])
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 })
  })
  const url = new URL(await server.ready)
  const info = (headers) => fetch(url.origin + '/info', { method: 'POST', headers })
  assert.equal((await info({ origin: url.origin })).status, 403)
  assert.equal(
    (await info({ origin: 'https://example.org', authorization: 'Bearer ' + url.hash.slice(1) }))
      .status,
    403
  )
  client = await launchClient()
  const page = await client.newPage({ viewport: { width: 1120, height: 850 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => console.error(e.message))
  const shot = async (name, selector) => {
    if (!process.env.MD_SCREENSHOTS) return
    await page.evaluate(() => document.fonts.ready)
    await page
      .locator(selector)
      .screenshot({ path: path.join(process.env.MD_SCREENSHOTS, name + '.png') })
  }
  await page.goto(url.href)
  await page.waitForSelector('#next:enabled')
  assert.equal(new URL(page.url()).hash, '')
  await shot('setup', '#wizard')
  await page.fill('#user', 'demo')
  for (const f of ['secret', 'repeat']) await page.fill('#' + f, secret)
  await page.click('#next')
  await page.waitForSelector('#features')
  await page.fill('#port', port)
  await page.check('#share')
  const folder = path.join(base, 'Share')
  fs.mkdirSync(folder)
  await page.fill('#folder', folder)
  await page.click('#next')
  await page.waitForSelector('#wizard a')
  await page.waitForFunction(() => document.querySelector('#wizard a').href.endsWith('/desk/'))
  assert.equal(await page.getAttribute('#wizard a', 'href'), origin + '/desk/')
  await page.click('#wizard a')
  const api = (key, body = {}) =>
    page.request.post(origin + '/desk/' + key, { headers: { origin }, data: body })
  assert.equal((await api('preferences')).status(), 403)
  const signIn = async () => {
    await page.fill('#username', 'demo')
    await page.fill('#key', secret)
    await page.click('#login button')
    await page.waitForSelector('#status.good')
  }
  await signIn()
  await page.click('#security')
  await page.click('[data-page=runtime]')
  await page.waitForSelector('#metrics dd')
  assert.ok((await page.textContent('#metrics')).includes(port))
  await shot('status', '#settings')
  await page.click('[data-page=options]')
  await page.waitForSelector('#saveOptions:enabled')
  await shot('settings', '#settings')
  const current = await (await api('preferences')).json()
  assert.ok(!JSON.stringify(current).includes(target.dir))
  const update = { revision: current.revision, config: current.config }
  assert.equal((await api('configure', { ...update, password: 'incorrect' })).status(), 403)
  assert.equal(
    (
      await api('configure', {
        ...update,
        password: secret,
        config: { ...current.config, executable: '/tmp/invalid' },
      })
    ).status(),
    422
  )
  await page.fill('#deviceName', 'Desk Test')
  await page.fill('#fontSize', '17')
  await page.fill('#idleMinutes', '25')
  await page.uncheck('#allowFiles')
  await page.click('#saveOptions')
  await page.fill('#currentPassword', secret)
  await page.click('#verifyAction .primary')
  await page.waitForSelector('#pending.changed')
  assert.equal((await api('configure', { ...update, password: secret })).status(), 422)
  const saved = load(target)
  assert.equal(saved.terminal.fontSize, 17)
  assert.equal(saved.security.idleMinutes, 25)
  assert.equal(saved.files.enabled, false)
  assert.equal(saved.files.roots.length, 1)
  assert.equal((await (await api('preferences')).json()).runtime.files, true)
  const remote = preferences(target, {
    ...saved,
    server: { ...saved.server, origin: 'https://example.org' },
  })
  const state = remote.read()
  assert.match(remote.save({ ...state, config: { ...state.config, files: true } }), /权限/)
  await page.goto('about:blank')
  await stop(server.child)
  server = start('server.js', env, /MiniDesk http:/)
  await server.ready
  await page.goto(origin + '/desk/')
  await signIn()
  assert.ok((await page.textContent('#status')).includes('Desk Test'))
  assert.equal((await (await api('preferences')).json()).pending, false)
  assert.equal(await page.isVisible('#files'), false)
})
