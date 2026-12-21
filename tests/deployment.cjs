// Exercise the installed app through HTTP and WebSocket, including a fresh data directory.
const assert = require('node:assert/strict')
const { execFileSync, spawn, spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const { setTimeout: delay } = require('node:timers/promises')
const { WebSocket } = require('ws')
const { paths, findTool } = require('../src/config.cts')
const { windows } = require('../src/platform.cts')
const background = process.argv.includes('--agent')

async function ready(origin, wanted) {
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(origin + '/desk/', {
      method: 'GET',
      signal: AbortSignal.timeout(1000),
    }).then(
      async (r) => {
        await r.body?.cancel()
        return r.ok
      },
      () => false
    )
    if (ok === wanted) return
    await delay(200)
  }
  throw Error(wanted ? 'Server failed to start' : 'Server failed to stop')
}
async function command(origin, cookie, line, marker) {
  const ws = new WebSocket(origin.replace('http', 'ws') + '/desk/term', {
    origin,
    headers: { cookie },
    handshakeTimeout: 5000,
  })
  const input = (text) => ws.send(JSON.stringify({ type: 'input', text }))
  try {
    await once(ws, 'open')
    await new Promise((resolve, reject) => {
      let output = '',
        started = false
      const timer = setTimeout(() => reject(Error('Terminal response timed out')), 15000)
      ws.once('close', () => {
        clearTimeout(timer)
        reject(Error('Terminal disconnected'))
      })
      ws.on('error', reject)
      ws.on('message', (data) => {
        const chunk = data.toString()
        if (chunk.includes('\x1b[6n')) input('\x1b[1;1R')
        if (!started) {
          started = true
          input(line + '\r')
        }
        output += chunk
        if (output.includes(marker)) {
          clearTimeout(timer)
          resolve()
        }
      })
      ws.send(JSON.stringify({ type: 'resize', cols: 120, rows: 30 }))
    })
  } finally {
    ws.terminate()
  }
}
async function run() {
  const probe = net.createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = String(probe.address().port)
  await new Promise((resolve) => probe.close(resolve))
  const origin = 'http://127.0.0.1:' + port
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'md-deploy-'))
  const target = paths(path.join(base, 'Test 数据'))
  const env = { ...process.env, MINIDESK_HOME: target.dir }
  const cli = (args, input) =>
    execFileSync(process.execPath, args, {
      env,
      input,
      timeout: 45000,
      stdio: ['pipe', 'inherit', 'inherit'],
    })
  const agent = (action) => cli(['scripts/agent.js', action])
  const password = 'Aa1!' + randomBytes(20).toString('hex')
  let child,
    installing = false
  try {
    cli(['scripts/setup.js', '--username', 'demo', '--port', port, '--password-stdin'], password)
    cli(['scripts/doctor.js'])
    if (background) {
      installing = true
      agent('autostart')
    } else child = spawn(process.execPath, ['server.js'], { env, stdio: 'inherit' })
    await ready(origin, true)
    const post = (route, body = {}, cookie = '') =>
      fetch(origin + '/desk/' + route, {
        method: 'POST',
        headers: { origin, cookie },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      })
    const login = await post('login', { username: 'demo', password })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    await command(
      origin,
      cookie,
      windows ? "Write-Output ('first' + 1234)" : "md_check=1234; printf 'first%s\\n' $md_check",
      'first1234'
    )
    await delay(300)
    await command(
      origin,
      cookie,
      windows ? "Write-Output ('second' + 1234)" : "printf 'second%s\\n' $md_check",
      'second1234'
    )
    console.log(windows ? 'PowerShell reconnected' : 'tmux shell state preserved')
    if (background) {
      agent('status')
      agent('restart')
      await ready(origin, true)
      assert.equal((await post('check', {}, cookie)).status, 403)
      agent('stop')
      await ready(origin, false)
      agent('restart')
      await ready(origin, true)
    }
  } finally {
    if (installing) agent('uninstall')
    if (child && child.exitCode === null) child.kill()
    if (installing || child) await ready(origin, false)
    if (!windows) spawnSync(findTool('tmux'), ['-L', target.socket, 'kill-server'])
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
