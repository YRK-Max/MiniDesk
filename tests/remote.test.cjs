const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { once } = require('node:events')
const { fixture } = require('./helper.cjs')
const { createService } = require('../src/service.cts')
const { createRemote } = require('../src/remote/index.cts')
const { parse, credentials } = require('../src/remote/config.cts')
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
  assert.equal((await edge('connection')).statusCode, 403)
  assert.deepEqual(JSON.parse((await edge('connection', session)).body), {
    mode: 'proxy',
    terminal: false,
    verified: false,
    preview: null,
  })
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
test('legacy import, staged edits, restore, credential isolation and deletion', async (t) => {
  const dir = temp(t)
  const { profiles } = require('../src/remote/profiles.cts')
  const file = path.join(dir, 'remote.json')
  const config = { ...base, mode: 'cloudflare' }
  const first = 'a'.repeat(44),
    second = 'b'.repeat(44)
  credentials(dir, config, first)
  fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 })
  let store = profiles(dir, 8750)
  store.load()
  assert.deepEqual(store.active.config, config)
  const id = store.active.id
  const edited = store.save({
    id,
    name: 'Updated',
    config: { ...config, ingress: 8752 },
    token: second,
  })
  const newFile = path.join(dir, 'tunnel-' + edited.secret, 'minidesk-cloudflare.token')
  assert.equal(fs.readFileSync(newFile, 'utf8'), second)
  store = profiles(dir, 8750)
  store.load()
  assert.equal(store.active.config.ingress, 8751)
  assert.equal(store.find(id).config.ingress, 8752)
  assert.throws(() => store.remove(id))
  store.discard(id)
  assert.equal(fs.existsSync(newFile), false)
  assert.equal(store.find(id).config.ingress, 8751)
  const frp = { ...base, mode: 'frp', host: 'relay.example.org', port: 7000, relayPort: 18750 }
  const f = store.save({ name: 'FRP', config: frp, token: second })
  assert.throws(() => store.save({ id: f.id, config: { ...frp, host: 'other.example.org' } }))
  const changed = store.save({ id: f.id, config: { ...frp, ingress: 8754 } })
  const text = fs.readFileSync(
    path.join(dir, 'tunnel-' + changed.secret, 'minidesk-frpc.toml'),
    'utf8'
  )
  assert.ok(text.includes(second) && text.includes('localPort = 8754'))
  assert.ok(!fs.readFileSync(file, 'utf8').includes(second))
  assert.throws(() => store.save({ name: 'FRP', config: frp, token: first }))
  store.activate(null)
  store.remove(id)
  store.remove(f.id)
  assert.deepEqual(fs.readdirSync(dir), ['remote.json'])
})

test('source check distinguishes an unchanged marker from proxy-supplied addresses', async (t) => {
  const source = require('../src/security/source.cts').createSource(true)
  let rewrite = () => {}
  const proxy = http.createServer((req, res) => {
    rewrite(req.headers)
    source.observe(req)
    res.end()
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  t.after(() => proxy.close())
  const check = () => source.check('http://127.0.0.1:' + proxy.address().port, 0)
  assert.match(await check(), /原样转发/)
  assert.equal(source.verified(), false)
  for (const header of ['x-real-ip', 'x-forwarded-for']) {
    rewrite = (h) => {
      h[header] = header === 'x-real-ip' ? '198.51.100.5' : h[header] + ', 198.51.100.5'
    }
    assert.equal(await check(), undefined)
    assert.equal(source.verified(), true)
    assert.equal(
      source.get({ headers: { [header]: '198.51.100.7' }, socket: { remoteAddress: '127.0.0.1' } })
        .source,
      '198.51.100.7'
    )
  }
  rewrite = (h) => {
    h['x-real-ip'] = '127.0.0.1'
  }
  assert.match(await check(), /回环地址/)
  assert.equal(source.verified(), false)
})
