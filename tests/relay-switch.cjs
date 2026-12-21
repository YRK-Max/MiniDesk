// Local TLS loopback targets only. No public DNS, service credentials or persistent key files.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const tls = require('node:tls')
const net = require('node:net')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const { createRemote } = require('../src/remote/index.cts')

if (process.argv[2] !== '--child') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-relay-'))
  try {
    fs.writeFileSync(
      path.join(dir, 'openssl.cnf'),
      '[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1\n'
    )
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-config',
        'openssl.cnf',
        '-keyout',
        'key.pem',
        '-out',
        'cert.pem',
      ],
      { cwd: dir, stdio: 'pipe' }
    )
    execFileSync(process.execPath, [__filename, '--child', dir], {
      env: { ...process.env, NODE_EXTRA_CA_CERTS: path.join(dir, 'cert.pem') },
      timeout: 60000,
      stdio: 'inherit',
    })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
} else
  run(process.argv[3]).catch((e) => {
    console.error(e)
    process.exitCode = 1
  })

async function run(dir) {
  const peers = [],
    sockets = new Set()
  const app = http.createServer((req, res) => res.end('workspace'))
  let remote
  const tlsOptions = {
    key: fs.readFileSync(path.join(dir, 'key.pem')),
    cert: fs.readFileSync(path.join(dir, 'cert.pem')),
  }
  async function listen(s) {
    s.listen(0, '127.0.0.1')
    await once(s, 'listening')
    return s.address().port
  }
  async function target(ingress) {
    const peer = tls.createServer(tlsOptions, (s) => {
      sockets.add(s)
      s.on('close', () => sockets.delete(s))
      const upstream = net.connect(ingress, '127.0.0.1')
      upstream.on('error', () => s.destroy())
      s.on('error', () => upstream.destroy())
      s.on('close', () => upstream.destroy())
      s.pipe(upstream).pipe(s)
    })
    peers.push(peer)
    return { mode: 'proxy', origin: 'https://127.0.0.1:' + (await listen(peer)), ingress }
  }
  async function free() {
    const s = net.createServer(),
      port = await listen(s)
    await new Promise((resolve) => s.close(resolve))
    return port
  }
  const status = () => remote.status()
  const request = (operation, data) =>
    remote.change({ operation, revision: status().revision, ...data })
  const action = async (op, data) => assert.equal(await request(op, data), undefined)
  const finish = async () => {
    for (let i = 0; i < 350 && status().job; i++) await wait(60)
    assert.ok(!status().job)
  }
  const get = async (c) => fetch(c.origin + '/desk/', { signal: AbortSignal.timeout(3000) })
  const start = async () => {
    remote = createRemote(dir, 8750)
    await remote.bind(app, () => {})
  }
  try {
    const a = await target(await free())
    fs.writeFileSync(path.join(dir, 'remote.json'), JSON.stringify(a), { mode: 0o600, flag: 'wx' })
    await start()
    assert.equal(await (await get(a)).text(), 'workspace')
    const first = status().runningId
    const b = await target(await free())
    await action('save', { name: 'B', config: b })
    const id = status().profiles[1].id
    await action('probe', { id })
    await finish()
    assert.equal(status().profiles[1].check.ws, true)
    assert.equal(status().runningId, first)
    await action('switch', { id })
    assert.match(await request('delete', { id }), /状态/)
    while (status().job && !status().job.phase.includes('复核')) await wait(30)
    assert.equal((await get(b)).status, 403)
    assert.equal((await get(a)).status, 200)
    await finish()
    assert.equal(status().runningId, id)
    assert.equal((await get(b)).status, 200)
    await remote.stop()
    await start()
    assert.equal(status().runningId, id)
    const bad = { ...b, origin: 'https://127.0.0.1:' + (await free()) }
    await action('save', { id, config: bad })
    assert.equal(status().profiles[1].pending, true)
    assert.match(await request('switch', { id }), /确认/)
    await action('switch', { id, allowPause: true })
    await finish()
    assert.equal(status().config.origin, b.origin)
    assert.equal((await get(b)).status, 200)
    assert.match(status().error, /HTTPS/)
    await remote.stop()
    await start()
    assert.equal(status().config.origin, b.origin)
    assert.equal(status().profiles[1].pending, true)
    await action('discard', { id })
    const c = await target(b.ingress)
    await action('save', { name: 'C', config: c })
    const cid = status().profiles[2].id
    await action('probe', { id: cid, allowPause: true })
    await finish()
    assert.equal(status().profiles[2].check.ws, true)
    assert.equal((await get(b)).status, 200)
    await action('switch', { id: cid, allowPause: true })
    await finish()
    assert.equal(status().runningId, cid)
    assert.equal((await get(c)).status, 200)
    const unstable = await target(await free())
    await action('save', { name: 'unstable', config: unstable })
    await action('switch', { id: status().profiles.at(-1).id })
    while (status().job && !status().job.phase.includes('确认切换')) await wait(30)
    assert.equal((await get(unstable)).status, 200)
    peers.at(-1).close()
    sockets.forEach((s) => s.destroy())
    await finish()
    assert.match(status().error, /HTTPS/)
    assert.equal(status().runningId, cid)
    assert.equal((await get(c)).status, 200)
    await action('switch', { id: first })
    await remote.stop()
    await start()
    assert.equal(status().runningId, cid)
    assert.equal((await get(c)).status, 200)
    console.log(
      'HTTPS/WSS preflight, probe isolation, hot switch, conflict rollback, shutdown and restart passed'
    )
  } finally {
    await remote?.stop()
    peers.forEach((s) => s.close())
    sockets.forEach((s) => s.destroy())
  }
}
