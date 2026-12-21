const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./helper.cjs')
const { once } = require('node:events')
const { WebSocket } = require('ws')
const { createService } = require('../src/service.cts')
test('origin, login, single sign-on and logout', async (t) => {
  const origin = 'http://127.0.0.1:29577'
  const browser = {
    attach(ws) {
      ws.send('ready')
    },
    async shutdown() {},
  }
  const app = createService({
    origin,
    security: { ...(await fixture('demo-password-testA1!')), preferences: { runtime: () => ({}) } },
    browser,
    async terminal() {
      throw Error('test failure')
    },
  })
  app.server.listen(29577, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  let cookie = ''
  const post = (route, body = '', from = origin) =>
    fetch(origin + '/desk/' + route, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { origin: from, cookie },
    })
  assert.equal((await post('check')).status, 403)
  assert.equal(
    (
      await post(
        'login',
        { username: 'tester', password: 'demo-password-testA1!' },
        'http://invalid.test'
      )
    ).status,
    403
  )
  assert.equal(
    (await post('login', { username: 'wrong', password: 'demo-password-testA1!' })).status,
    403
  )
  await signIn()
  assert.equal((await post('check')).status, 200)
  const ws = new WebSocket(origin.replace('http', 'ws') + '/desk/view', {
    origin,
    headers: { cookie },
  })
  await once(ws, 'open')
  const messages = []
  ws.on('message', (data) => messages.push(String(data)))
  ws.send(JSON.stringify({ type: 'chrome' }))
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('no browser handshake')), 2500)
    ws.on('message', (data) => {
      if (String(data) === 'ready') {
        clearTimeout(timeout)
        resolve()
      }
    })
  })
  assert.equal(JSON.parse(messages[0]).type, 'services')
  const connection = await (await post('connection')).json()
  assert.equal(connection.mode, 'local')
  assert.equal(connection.preview.profile.fps, 20)
  const closed = once(ws, 'close')
  const broken = new WebSocket(origin.replace('http', 'ws') + '/desk/term', {
    origin,
    headers: { cookie },
  })
  assert.equal((await once(broken, 'close', { signal: AbortSignal.timeout(3000) }))[0], 1011)
  const report = await (await post('runtime')).json()
  assert.equal(report.errors.channel, 1)
  assert.equal(report.views, 1)
  const first = cookie
  async function signIn(password = 'demo-password-testA1!') {
    cookie = ''
    const r = await post('login', { username: 'tester', password })
    assert.equal(r.status, 200)
    cookie = r.headers.get('set-cookie').split(';')[0]
    return cookie
  }
  const second = await signIn()
  const third = await signIn()
  assert.equal((await closed)[0], 4001)
  cookie = first
  assert.equal((await post('check')).status, 403)
  cookie = third
  const info = await (await post('security')).json()
  assert.equal(info.devices.length, 2)
  assert.ok(!JSON.stringify(info).includes('demo-password-testA1!'))
  const id = info.devices.find((d) => !d.current).id
  assert.equal((await post('revoke', { id, password: 'wrong' })).status, 403)
  assert.equal((await post('revoke', { id, password: 'demo-password-testA1!' })).status, 204)
  cookie = second
  assert.equal((await post('check')).status, 403)
  cookie = third
  await post('logout')
  assert.equal((await post('check')).status, 403)
})
test('idle sockets close even when checks and output continue', async (t) => {
  const origin = 'http://127.0.0.1:29578'
  const app = createService({
    origin,
    security: {
      ...(await fixture('demo-password-testA1!')),
      idleMs: 450,
      preferences: { runtime: () => ({}) },
    },
    browser: { async shutdown() {} },
    terminal(ws) {
      const timer = setInterval(() => {
        if (ws.readyState === 1) ws.send('output')
      }, 50)
      ws.on('close', () => clearInterval(timer))
    },
  })
  app.server.listen(29578, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  const r = await fetch(origin + '/desk/login', {
    method: 'POST',
    headers: { origin },
    body: JSON.stringify({ username: 'tester', password: 'demo-password-testA1!' }),
  })
  const cookie = r.headers.get('set-cookie').split(';')[0]
  const ws = new WebSocket(origin.replace('http', 'ws') + '/desk/term', {
    origin,
    headers: { cookie },
  })
  await once(ws, 'open')
  const closed = once(ws, 'close', { signal: AbortSignal.timeout(3000) })
  const check = () =>
    fetch(origin + '/desk/runtime', { method: 'POST', headers: { origin, cookie } })
  assert.equal((await (await check()).json()).terminals, 1)
  const timer = setInterval(check, 100)
  t.after(() => clearInterval(timer))
  assert.equal((await closed)[0], 4001)
  clearInterval(timer)
  assert.equal((await check()).status, 403)
})

test('public icons use local PNGs and only the declared entries are served', async (t) => {
  const app = createService({
    origin: 'http://127.0.0.1:29577',
    security: await fixture('PublicIcon1!'),
  })
  app.server.listen(29577, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  const root = 'http://127.0.0.1:29577/desk/'
  const response = await fetch(root)
  assert.match(response.headers.get('content-security-policy'), /img-src [^;]*'self'/)
  const html = await response.text()
  for (const [name, size] of [
    ['logo', 256],
    ['favicon-32x32', 32],
    ['favicon-16x16', 16],
    ['apple-touch-icon', 180],
  ]) {
    const path = 'favicon/' + name + '.png'
    assert.ok(html.includes('href="/desk/' + path + '"'))
    const icon = await fetch(root + path)
    assert.equal(icon.status, 200)
    assert.equal(icon.headers.get('content-type'), 'image/png')
    const png = Buffer.from(await icon.arrayBuffer())
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }
  for (const path of ['favicon/other.png', 'find.js', 'sessions.js'])
    assert.equal((await fetch(root + path)).status, 403)
})
