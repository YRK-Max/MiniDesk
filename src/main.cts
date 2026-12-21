import type { Config } from './config.cts'
import type { Modules } from './service.cts'
const path: typeof import('node:path') = require('node:path')
const { once }: typeof import('node:events') = require('node:events')
const { checkRoots }: import('./files/access.cts').API = require('./files/access.cts')
const { createRemote }: import('./remote/index.cts').API = require('./remote/index.cts')
const { paths, load, tools }: import('./config.cts').API = require('./config.cts')
const { createService }: import('./service.cts').API = require('./service.cts')
const { createBrowser }: import('./browser/index.cts').API = require('./browser/index.cts')
const { terminal }: import('./terminal.cts').API = require('./terminal.cts')
const { openStore }: import('./security/store.cts').API = require('./security/store.cts')

async function main(
  target = paths(),
  { trial = false, onReady }: { trial?: boolean; onReady?: (url: string) => void } = {}
) {
  process.umask(0o077)
  if (process.getuid?.() === 0) throw Error('请用普通用户启动，禁止 root')
  const c = load(target),
    bin = tools(c)
  if (trial && c.server.origin) throw Error('试用模式仅允许本机访问。')
  const fileRoots = c.files.enabled ? c.files.roots : []
  const {
    preferences,
    checkFolders,
  }: import('./preferences.cts').API = require('./preferences.cts')
  checkFolders(c)
  const font = path.join(target.dir, 'MiSans-Regular.woff2')
  const fs: typeof import('node:fs') = require('node:fs')
  const miSans = fs.existsSync(font) && fs.lstatSync(font).isFile() ? fs.readFileSync(font) : null
  const services = c.services.slice()
  function modules(config: Config, programs: ReturnType<typeof tools>): Modules {
    const executable = programs.powershell || programs.tmux
    const chrome = programs.chrome
    const lsof = programs.lsof
    if (config.terminal.enabled && !executable) throw Error('终端程序不可用')
    if (config.browser.enabled && !chrome) throw Error('Chrome 不可用')
    return {
      terminal:
        config.terminal.enabled && executable
          ? (ws) =>
              terminal(ws, {
                executable,
                session: config.terminal.session,
                socket: trial ? target.socket : (config.terminal.socket ?? target.socket),
              })
          : null,
      browser:
        config.browser.enabled && chrome
          ? (previousShutdown) =>
              createBrowser(target.profile, {
                previousShutdown,
                services,
                reservedPorts: [config.server.port],
                chrome,
                lsof,
              })
          : null,
      fileRoots: config.files.enabled ? config.files.roots : [],
    }
  }
  const initial = modules(c, bin)
  const remote = c.server.origin ? null : createRemote(target.dir, c.server.port, { trial })
  const app = createService({
    trial,
    remote,
    miSans,
    origin: c.origin,
    services,
    deviceName: c.deviceName,
    fontSize: c.terminal.fontSize,
    security: {
      preferences: preferences(target, c, (next, programs, session) =>
        app.update(next, modules(next, programs), session)
      ),
      store: openStore(target.database),
      idleMs: c.security.idleMinutes * 60000,
      ttlMs: c.security.sessionHours * 3600000,
      maxSessions: c.security.maxSessions,
    },
    fileRoots,
    terminal: initial.terminal,
    browser: initial.browser?.(),
  })
  try {
    app.server.listen(c.server.port, '127.0.0.1')
    await once(app.server, 'listening')
  } catch (error) {
    await app.stop()
    throw error
  }
  console.log('MiniDesk ' + c.origin + '/desk/')
  if (fileRoots.length) checkRoots(fileRoots)
  app.checkProxy()
  if (remote) await app.startRemote()
  onReady?.(c.origin + '/desk/')
  let stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(1), 7000).unref()
    await app.stop()
    process.exit(0)
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
const api = { main }
export type API = typeof api
module.exports = api
