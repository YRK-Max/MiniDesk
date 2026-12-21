'use strict'
const {
  windows,
  powershell,
}: {
  windows: boolean
  powershell: (command: string, env: Record<string, string>, async: true) => Promise<string>
} = require('../platform')
function headless(platform = process.platform, env = process.env) {
  return platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY
}
function checkListeners(listeners: string[], port: number) {
  if (
    !listeners.length ||
    listeners.some((line) => line !== 'n127.0.0.1:' + port && line !== 'n[::1]:' + port)
  )
    throw Error('Chrome 控制接口未限定在本机')
}
const { chromium }: typeof import('playwright-core') = require('playwright-core')
const { spawn, execFile }: typeof import('node:child_process') = require('node:child_process')
const { promisify }: typeof import('node:util') = require('node:util')
const runFile = promisify(execFile)
const net: typeof import('node:net') = require('node:net')
const { setTimeout: delay }: typeof import('node:timers/promises') = require('node:timers/promises')

async function reservePort() {
  const server = net.createServer()
  await new Promise<void>((res, rej) => server.once('error', rej).listen(0, '127.0.0.1', res))
  const address = server.address()
  await new Promise((res) => server.close(res))
  if (!address || typeof address === 'string') throw Error('Chrome 端口不可用')
  return address.port
}
async function startChrome(profile: string, { chrome, lsof }: { chrome: string; lsof: string }) {
  const port = await reservePort()
  const proc = spawn(
    chrome,
    [
      '--user-data-dir=' + profile,
      ...(headless() ? ['--headless=new'] : []),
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
  let browser: import('playwright-core').Browser | undefined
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
    let endpoint: string | undefined
    for (let i = 0; i < 100 && running(); i++) {
      try {
        const info: { webSocketDebuggerUrl?: unknown } = await (
          await fetch(root + '/json/version', {
            signal: AbortSignal.timeout(500),
            redirect: 'error',
          })
        ).json()
        if (
          typeof info.webSocketDebuggerUrl === 'string' &&
          info.webSocketDebuggerUrl.startsWith('ws://127.0.0.1:' + port + '/devtools/browser/')
        ) {
          endpoint = info.webSocketDebuggerUrl
          break
        }
      } catch {}
      await delay(100)
    }
    if (!endpoint || !running()) throw Error('专用 Chrome 未能启动')
    // Only connect to the loopback socket belonging to this dedicated Chrome.
    const listeners = windows
      ? (
          await powershell(
            `
 Get-NetTCPConnection -State Listen -OwningProcess ([int]$env:MD_PID) -LocalPort ([int]$env:MD_PORT) |
 ForEach-Object { $_.LocalAddress }
 `,
            { MD_PID: String(proc.pid), MD_PORT: String(port) },
            true
          )
        )
          .split(/\r?\n/)
          .map((ip) => 'n' + (ip === '::1' ? '[::1]' : ip) + ':' + port)
      : (
          await runFile(
            lsof,
            ['-nP', '-a', '-p', String(proc.pid), '-iTCP:' + port, '-sTCP:LISTEN', '-Fn'],
            { encoding: 'utf8', timeout: 3000 }
          )
        ).stdout
          .split('\n')
          .filter((line) => line.startsWith('n'))
    if (!running()) throw Error('专用 Chrome 已退出')
    checkListeners(listeners, port)
    browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 })
    const ctx = browser.contexts()[0]
    if (!ctx) throw Error('Chrome 连接失败')
    return { ctx, port, close }
  } catch (e) {
    await close()
    throw e
  }
}
const api = { startChrome, headless, checkListeners }
export type API = typeof api
module.exports = api
