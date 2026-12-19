'use strict'
const { chromium } = require('playwright-core')
const { spawn, execFileSync } = require('node:child_process')
const net = require('node:net')
const { setTimeout: delay } = require('node:timers/promises')

async function reservePort() {
  const server = net.createServer()
  await new Promise((res, rej) => server.once('error', rej).listen(0, '127.0.0.1', res))
  const port = server.address().port
  await new Promise((res) => server.close(res))
  return port
}
async function startChrome(profile, { chrome, lsof }) {
  const port = await reservePort()
  const proc = spawn(
    chrome,
    [
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1180,830',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=' + port,
      'about:blank',
    ],
    { stdio: 'ignore' }
  )
  let failed = false
  proc.once('error', () => {
    failed = true
  })
  const done = new Promise((resolve) => proc.once('exit', resolve))
  const running = () => !failed && proc.exitCode === null && proc.signalCode === null
  let browser
  async function close() {
    if (!running()) return
    if (browser?.isConnected()) {
      try {
        const s = await browser.newBrowserCDPSession()
        await s.send('Browser.close')
      } catch {}
    }
    if (running()) await Promise.race([done, delay(1600)])
    if (running()) {
      proc.kill('SIGTERM')
      await Promise.race([done, delay(2000)])
    }
  }
  try {
    const root = 'http://127.0.0.1:' + port
    let endpoint
    for (let i = 0; i < 100 && running(); i++) {
      try {
        const info = await (
          await fetch(root + '/json/version', {
            signal: AbortSignal.timeout(500),
            redirect: 'error',
          })
        ).json()
        if (
          info.webSocketDebuggerUrl?.startsWith('ws://127.0.0.1:' + port + '/devtools/browser/')
        ) {
          endpoint = info.webSocketDebuggerUrl
          break
        }
      } catch {}
      await delay(100)
    }
    if (!endpoint || !running()) throw Error('专用 Chrome 未能启动')
    // Only connect to the loopback socket belonging to this dedicated Chrome.
    const listeners = execFileSync(
      lsof,
      ['-nP', '-a', '-p', String(proc.pid), '-iTCP:' + port, '-sTCP:LISTEN', '-Fn'],
      { encoding: 'utf8', timeout: 3000 }
    )
      .split('\n')
      .filter((line) => line.startsWith('n'))
    if (
      !listeners.length ||
      listeners.some((line) => line !== 'n127.0.0.1:' + port && line !== 'n[::1]:' + port)
    )
      throw Error('Chrome 控制接口未限定在本机')
    browser = await chromium.connectOverCDP(endpoint, { timeout: 10000, acceptDownloads: true })
    const ctx = browser.contexts()[0]
    if (!ctx) throw Error('Chrome 连接失败')
    return { ctx, port, close }
  } catch (e) {
    await close()
    throw e
  }
}
module.exports = { startChrome }
