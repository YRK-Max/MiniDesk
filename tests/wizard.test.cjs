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
const { paths, findTool, load } = require('../src/config.cts')
const { preferences } = require('../src/preferences.cts')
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
  const secret = 'Aa1!' + randomBytes(24).toString('hex')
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
  const page = await client.newPage({
    viewport: { width: 1120, height: process.env.MD_SCREENSHOTS ? 1100 : 850 },
  })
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
  const icon = await page.locator('link[rel="icon"][sizes="32x32"]').getAttribute('href')
  assert.equal(icon, '/desk/favicon/favicon-32x32.png')
  const iconResponse = await page.request.get(new URL(icon, url).href)
  assert.equal(iconResponse.status(), 200)
  assert.equal(iconResponse.headers()['content-type'], 'image/png')
  await page.waitForSelector('#next:enabled')
  assert.equal(new URL(page.url()).hash, '')
  await page.reload()
  await page.waitForSelector('#next:enabled')
  await shot('setup', '#wizard')
  await page.fill('#user', 'demo')
  for (const f of ['secret', 'repeat']) await page.fill('#' + f, 'NoSymbol01')
  await page.click('#next')
  assert.match(await page.textContent('#notice'), /特殊字符/)
  for (const f of ['secret', 'repeat']) await page.fill('#' + f, secret)
  await page.click('#next')
  await page.waitForSelector('#features')
  await page.fill('#port', url.port)
  await page.waitForSelector('#portStatus.error')
  await page.fill('#port', port)
  await page.waitForFunction(() =>
    document.querySelector('#portStatus').textContent.includes('可用 ·')
  )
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
  assert.equal((await api('runtime')).status(), 403)
  assert.equal((await api('runtime/5m')).status(), 403)
  const signIn = async () => {
    await page.fill('#username', 'demo')
    await page.fill('#key', secret)
    await page.click('#login button')
    await page.waitForSelector('#status.good')
  }
  await signIn()
  await page.click('#files')
  await page.click('#manageFolders')
  await page.waitForSelector('#saveOptions:enabled')
  assert.equal(await page.inputValue('[name=folderPath]'), fs.realpathSync(folder))
  await page.click('#addFolder')
  await page.locator('[name=folderName]').last().fill('Extra')
  await page.locator('[name=folderPath]').last().fill(fs.realpathSync(folder))
  await page.locator('.folderRow button').last().click()
  await page.click('#dismiss')
  await page.click('#security')
  assert.equal(await page.locator('#fontCredit').count(), 0)
  assert.equal(
    await page
      .locator('#devices .securityRow:last-child')
      .evaluate((el) => getComputedStyle(el).borderBottomWidth),
    '0px'
  )
  await page.click('#remoteTab')
  await page.fill('#remoteOrigin', 'https://desk.example.org')
  await page.fill('#relayHost', 'relay.example.org')
  await page.fill('#relayUser', 'relay')
  await shot('remote', '#settings')
  await page.selectOption('#remoteMode', 'proxy')
  assert.equal(await page.isVisible('#sshFields'), false)
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  await page.fill('#ingress', String(probe.address().port))
  await new Promise((resolve) => probe.close(resolve))
  await page.fill('#remoteOrigin', 'https://127.0.0.1:' + port)
  for (const action of ['start', 'stop']) {
    await page.click('#' + action + 'Remote')
    await page.fill('#currentPassword', secret)
    await page.click('#verifyAction .primary')
    await page.waitForSelector(
      action === 'start' ? '#remoteLive' : '#profileRows article:not(.selected)'
    )
    if (action === 'start')
      assert.equal(await page.textContent('#remoteAddress'), 'https://127.0.0.1:' + port + '/desk/')
  }
  assert.equal(await page.locator('#profileRows article').count(), 1)
  await page.click('#newProfile')
  await page.fill('#profileName', 'Office')
  await page.selectOption('#remoteMode', 'proxy')
  await page.fill('#remoteOrigin', 'https://backup.example.org')
  await page.click('#saveProfile')
  await page.fill('#currentPassword', secret)
  await page.click('#verifyAction .primary')
  const backup = page.locator('#profileRows article').filter({ hasText: 'Office' })
  await backup.getByText('编辑').click()
  assert.equal(await page.inputValue('#remoteOrigin'), 'https://backup.example.org')
  await page.fill('#profileName', 'Lab')
  await page.click('#saveProfile')
  await page.fill('#currentPassword', secret)
  await page.click('#verifyAction .primary')
  await page.locator('#profileRows article').filter({ hasText: 'Lab' }).getByText('删除').click()
  await page.fill('#currentPassword', secret)
  await page.click('#verifyAction .primary')
  await page.waitForFunction(() => document.querySelectorAll('#profileRows article').length === 1)
  const stats = await (await api('runtime')).json()
  assert.equal(stats.port, Number(port))
  for (const field of ['roots', 'revision', 'config', 'services', 'deviceName', 'folders'])
    assert.ok(!(field in stats))
  let polls = 0
  page.on('request', (r) => {
    if (r.url().startsWith(origin + '/desk/runtime')) polls++
  })
  await page.click('[data-page=runtime]')
  await page.waitForSelector('#metrics dd')
  assert.ok((await page.textContent('#metrics')).includes(port))
  assert.equal(await page.locator('#metrics dd').count(), 9)
  await page.waitForResponse((r) => r.url() === origin + '/desk/runtime')
  assert.ok(polls >= 2)
  await shot('status', '#settings')
  const long = page.waitForResponse((r) => r.url() === origin + '/desk/runtime/5m')
  await page.click('#longTrend')
  assert.equal((await long).status(), 200)
  await page.waitForFunction(() =>
    document.querySelector('#trendValue').textContent.includes('峰值')
  )
  await page.selectOption('#trendMetric', 'memory')
  assert.match(await page.textContent('#trendValue'), /MiB/)
  assert.equal(await page.getAttribute('#longTrend', 'aria-pressed'), 'true')
  await page.hover('#trendPlot')
  assert.match(await page.textContent('#trendValue'), /秒前/)
  const stoppedAt = polls
  await page.click('[data-page=options]')
  await page.waitForSelector('#saveOptions:enabled')
  await page.waitForTimeout(2200)
  assert.equal(polls, stoppedAt)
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
  const before = await page.evaluate(() => {
    window.persistedTerminal = document.querySelector('.xterm')
    return getComputedStyle(document.querySelector('.xterm-rows')).fontSize
  })
  await page.click('#addService')
  const items = page.locator('.serviceRow')
  await items.first().locator('[name=name]').fill('Project')
  await items.first().locator('[name=port]').fill('3000')
  await page.click('#addService')
  await items.last().locator('[name=name]').fill('Preview')
  await items.last().locator('[name=port]').fill('3000')
  await page.click('#saveOptions')
  assert.equal(await page.isVisible('#confirmAction'), false)
  await items.last().locator('[name=port]').fill('5173')
  await items.last().locator('.up').click()
  assert.equal(await items.first().locator('[name=name]').inputValue(), 'Preview')
  await items.first().locator('.remove').click()
  if (process.env.MD_SCREENSHOTS) {
    // Keep the machine-specific temporary directory out of the public screenshot.
    const input = page.locator('[name=folderPath]').first()
    const original = await input.inputValue()
    await input.fill('/srv/share')
    await input.blur()
    await shot('services', '#settings')
    await input.fill(original)
  }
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
  assert.deepEqual(saved.services, [
    { name: 'Project', host: 'localhost', port: 3000, quick: true },
  ])
  const live = await (await api('preferences')).json()
  assert.equal(live.runtime.files, false)
  assert.equal(live.pending, false)
  assert.equal((await (await api('security')).json()).idleMinutes, 25)
  assert.equal(await page.isVisible('#files'), false)
  assert.ok((await page.textContent('#status')).includes('Desk Test'))
  assert.ok(
    await page.evaluate(() => window.persistedTerminal === document.querySelector('.xterm'))
  )
  assert.notEqual(
    await page.evaluate(() => getComputedStyle(document.querySelector('.xterm-rows')).fontSize),
    before
  )
  assert.equal((await api('files-enable', { password: secret })).status(), 403)
  const configure = (config, revision) => api('configure', { config, revision, password: secret })
  for (const entry of [{ port: Number(port) }, { port: 3000 }, { port: 1234, host: '0.0.0.0' }]) {
    const result = await configure(
      { ...live.config, services: [...saved.services, { ...saved.services[0], ...entry }] },
      live.revision
    )
    assert.equal(result.status(), 422)
  }
  await page.click('#dismiss')
  const browserConfig = { ...live.config, browser: true }
  assert.equal((await configure(browserConfig, live.revision)).status(), 200)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.click('#chrome')
  await page.waitForSelector('#quick button', { timeout: 20000 })
  assert.match(await page.textContent('#quick'), /Project/)
  const fixture = require('node:http')
    .createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end('<title>Live service</title>Ready')
    })
    .listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  t.after(() => fixture.close())
  const rename = {
    ...browserConfig,
    services: [{ name: 'Docs', port: fixture.address().port, host: '127.0.0.1', quick: true }],
  }
  const save = async (config) => {
    const { revision } = await (await api('preferences')).json()
    assert.equal((await configure(config, revision)).status(), 200)
  }
  await save(rename)
  await page.waitForFunction(() => document.querySelector('#quick')?.textContent.includes('Docs'))
  assert.equal(await page.locator('#quick button').count(), 1)
  await page.click('#quick button')
  await page.waitForFunction(
    () => document.querySelector('#tabs .active button')?.textContent === 'Live service'
  )
  assert.match(await page.inputValue('#address'), /127[.]0[.]0[.]1/)

  await save(live.config)
  await page.waitForSelector('#chrome', { state: 'hidden' })
  assert.ok(
    await page.evaluate(() => window.persistedTerminal === document.querySelector('.xterm'))
  )
  await save({ ...live.config, files: true })
  assert.equal((await api('files/roots')).status(), 403)
  assert.equal((await api('files-enable', { password: secret })).status(), 204)
  const disk = path.parse(folder).root
  const revisionBefore = (await (await api('preferences')).json()).revision
  const refused = await configure(
    { ...live.config, files: true, roots: [{ name: 'Disk', path: disk }] },
    revisionBefore
  )
  assert.equal(refused.status(), 422)
  assert.equal((await (await api('preferences')).json()).revision, revisionBefore)
  assert.deepEqual(
    await (await api('files/roots')).json(),
    saved.files.roots.map((r) => r.name)
  )
  const extra = fs.realpathSync(fs.mkdtempSync(path.join(base, 'more')))
  const roots = [{ name: 'Another', path: extra }]
  await save({ ...live.config, files: true, roots })
  assert.equal((await api('files/roots')).status(), 403)
  assert.equal((await api('files-enable', { password: secret })).status(), 204)
  assert.deepEqual(await (await api('files/roots')).json(), ['Another'])
  await save({ ...live.config, roots: saved.files.roots })
  await save({ ...live.config, files: true })
  assert.equal((await api('files/roots')).status(), 403)
  await save(live.config)
  // Change terminal availability without restarting the server or signing in again.
  await save({ ...browserConfig, terminal: false })
  await page.waitForSelector('body.browserOnly')
  // The saved active tab reopens instead of the browser start page.
  await page.waitForFunction(
    () => document.querySelector('#tabs .active button')?.textContent === 'Live service',
    null,
    { timeout: 20000 }
  )
  await save(live.config)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForSelector('#status.good')
  assert.equal(await page.isVisible('#login'), false)
  const other = await client.newContext()
  const second = await other.request.post(origin + '/desk/login', {
    headers: { origin },
    data: { username: 'demo', password: secret },
  })
  assert.equal(second.status(), 200)
  await save({ ...live.config, security: { ...live.config.security, maxSessions: 1 } })
  assert.equal(
    (await other.request.post(origin + '/desk/check', { headers: { origin } })).status(),
    403
  )
  assert.equal((await api('check')).status(), 200)
  await other.close()
  await save(live.config)
  const remote = preferences(target, {
    ...saved,
    server: { ...saved.server, origin: 'https://example.org' },
  })
  const state = remote.read()
  assert.equal(state.roots, undefined)
  assert.match(remote.save({ ...state, config: { ...state.config, roots: [] } }), /主机/)
  assert.match(remote.save({ ...state, config: { ...state.config, files: true } }), /权限/)
  const local = fs.readFileSync(target.file)
  const edited = JSON.parse(local)
  edited.terminal.session = 'external'
  fs.writeFileSync(target.file, JSON.stringify(edited))
  const external = await (await api('preferences')).json()
  assert.equal(external.pending, true)
  assert.equal((await configure(live.config, external.revision)).status(), 422)
  fs.writeFileSync(target.file, local)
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
test(
  'trial ignores normal data, previews relay only, and resumes after restart',
  { timeout: 45000 },
  async (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-trial-'))
    const normal = path.join(home, 'normal')
    const env = { ...process.env, HOME: home, USERPROFILE: home, MINIDESK_HOME: normal }
    const target = paths(path.join(home, '.minidesk-trial'))
    const secret = 'Aa1!' + randomBytes(22).toString('hex')
    const script = 'scripts/trial.js'
    let server = start(script, env, /http:\/\/127\.0\.0\.1:\d+\/#\w+/)
    let client
    t.after(async () => {
      await client?.close()
      await stop(server.child)
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
    })
    const url = await server.ready
    client = await launchClient()
    const page = await client.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(url)
    await page.waitForSelector('#next:enabled')
    assert.equal(await page.textContent('#setupMode'), '本机试用')
    await page.fill('#user', 'newuser')
    for (const f of ['secret', 'repeat']) await page.fill('#' + f, secret)
    await page.click('#next')
    const port = Number(await page.inputValue('#port'))
    assert.ok(port >= 9750 && port < 9770)
    await page.uncheck('#term')
    await page.click('#next')
    await page.click('#wizard a')
    await page.waitForSelector('#username')
    assert.equal(await page.title(), 'MiniDesk · 本机试用')
    await page.fill('#username', 'newuser')
    await page.fill('#key', secret)
    await page.click('#login button')
    await page.click('#security')
    await page.click('#remoteTab')
    await page.waitForSelector('#remoteForm')
    assert.equal(await page.isVisible('#startRemote'), false)
    assert.equal(await page.inputValue('#relayListen'), '19750')
    assert.ok((await page.context().cookies()).some((c) => c.name === 'minidesk-local-' + port))
    const origin = 'http://127.0.0.1:' + port
    const api = (action, data = {}) =>
      page.request.post(origin + '/desk/' + action, { headers: { origin }, data })
    const state = await (await api('remote-status')).json()
    assert.equal(state.trial, true)
    const result = await api('remote-change', {
      revision: state.revision,
      operation: 'start',
      password: secret,
      config: { mode: 'proxy', origin: 'https://desk.example.org', ingress: 9751 },
    })
    assert.equal(result.status(), 422)
    assert.equal(fs.existsSync(path.join(target.dir, 'remote.json')), false)
    assert.equal(fs.existsSync(normal), false)
    assert.equal(load(target).server.port, port)
    await stop(server.child)
    server = start(script, env, /http:\/\/127\.0\.0\.1:\d+\/desk\//)
    assert.equal(await server.ready, origin + '/desk/')
    assert.equal(fs.existsSync(normal), false)
  }
)
