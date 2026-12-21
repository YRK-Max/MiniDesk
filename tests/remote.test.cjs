const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { once } = require('node:events')
const { fixture } = require('./helper.cjs')
const { createService } = require('../src/service')
const { createRemote } = require('../src/remote')
const { parse, credentials } = require('../src/remote/config')
const base = { ingress: 8751, origin: 'https://desk.example.org' }
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-remote-'))
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }))
  return dir
}
test('strict relay configuration and separate credentials', (t) => {
  const dir = temp(t)
  const ssh = {
    ...base,
    mode: 'ssh',
    host: 'relay.example.org',
    user: 'relay',
    key: 'id_ed25519',
    port: 22,
    relayPort: 18750,
  }
  assert.deepEqual(parse(ssh, 8750), ssh)
  for (const patch of [
    { key: '../secret' },
    { knownHosts: '../secret' },
    { knownHosts: 'hosts -o' },
    { host: '-oProxyCommand' },
    { origin: 'http://example.org' },
    { origin: base.origin + '/desk/' },
    { ingress: 8750 },
    { port: 18750 },
    { command: 'other' },
  ])
    assert.throws(() => parse({ ...ssh, ...patch }, 8750))
  const token = 'x'.repeat(45)
  credentials(dir, { mode: 'cloudflare' }, token)
  const file = path.join(dir, 'minidesk-cloudflare.token')
  assert.equal(fs.readFileSync(file, 'utf8'), token)
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  credentials(dir, { ...ssh, mode: 'frp' }, token)
  assert.match(fs.readFileSync(path.join(dir, 'minidesk-frpc.toml'), 'utf8'), /useSystemCa = true/)
  assert.throws(() => credentials(dir, { mode: 'frp' }, token + '\n[extra]'))
})
async function free() {
  const listener = http.createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise((resolve) => listener.close(resolve))
  return port
}
test('local password protects the ingress, cookies and controls stay isolated', async (t) => {
  const dir = temp(t),
    password = 'demo-password-testA1!',
    account = { username: 'tester', password }
  const port = await free(),
    origin = 'http://127.0.0.1:' + port
  const remote = createRemote(dir, port)
  const app = createService({ origin, remote, security: await fixture(password) })
  app.server.listen(port, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  await app.startRemote()
  const ingress = await free()
  const config = { ...base, mode: 'proxy', ingress }
  let cookie = ''
  const local = (route, data = {}) =>
    fetch(origin + '/desk/' + route, {
      method: 'POST',
      headers: { origin, cookie },
      body: JSON.stringify(data),
    })
  const edge = (route, cookie = '', host = 'desk.example.org') =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: ingress,
          path: '/desk/' + route,
          method: 'POST',
          headers: { origin: base.origin, cookie, host },
        },
        (res) => {
          const parts = []
          res.on('data', (chunk) => parts.push(chunk))
          res.on('end', () => {
            res.body = Buffer.concat(parts).toString()
            resolve(res)
          })
        }
      )
      req.on('error', reject)
      req.end(JSON.stringify(account))
    })
  assert.equal((await local('remote-status')).status, 403)
  cookie = (await local('login', account)).headers.get('set-cookie').split(';')[0]
  const change = { password, config, operation: 'start', revision: remote.status().revision }
  assert.equal((await local('remote-change', { ...change, password: 'incorrect' })).status, 403)
  assert.equal((await local('remote-change', change)).status, 204)
  assert.equal((await edge('login', '', 'invalid.example.org')).statusCode, 403)
  assert.equal((await edge('check', cookie)).statusCode, 403)
  const login = await edge('login')
  assert.equal(login.statusCode, 200)
  const raw = login.headers['set-cookie'][0]
  assert.match(raw, /^__Host-minidesk=.*Secure/)
  const session = raw.split(';')[0]
  assert.equal((await edge('check', session)).statusCode, 200)
  const summary = JSON.parse((await edge('remote-summary', session)).body)
  assert.equal(summary.readOnly, true)
  assert.deepEqual(summary.config, { mode: 'proxy', origin: base.origin })
  assert.equal(summary.localPort, String(port))
  for (const route of ['remote-status', 'remote-change', 'remote-test'])
    assert.equal((await edge(route, session)).statusCode, 403)
  assert.equal((await local('remote-change', { ...change, operation: 'stop' })).status, 422)
  assert.equal(
    (
      await local('remote-change', {
        password,
        operation: 'stop',
        revision: remote.status().revision,
      })
    ).status,
    204
  )
  assert.equal(remote.status().saved, false)
  assert.equal((await local('check')).status, 200)
})
