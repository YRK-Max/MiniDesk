const { paths, load, tools } = require('./config')
const { createService } = require('./service')
const { createBrowser } = require('./browser')
const { terminal } = require('./terminal')
const { openStore } = require('./security/store')

async function main(target = paths(), { trial = false, onReady } = {}) {
  process.umask(0o077)
  if (process.getuid?.() === 0) throw Error('请用普通用户启动，禁止 root')
  const c = load(target),
    bin = tools(c)
  if (trial && c.server.origin) throw Error('试用模式仅允许本机访问。')
  const fileRoots = c.files.enabled ? c.files.roots : []
  const { preferences, checkFolders } = require('./preferences')
  checkFolders(c)
  const font = require('node:path').join(target.dir, 'MiSans-Regular.woff2')
  const fs = require('node:fs')
  const miSans = fs.existsSync(font) && fs.lstatSync(font).isFile() ? fs.readFileSync(font) : null
  const services = c.services.slice()
  function modules(config, programs) {
    return {
      terminal: config.terminal.enabled
        ? (ws) =>
            terminal(ws, {
              executable: programs.powershell || programs.tmux,
              session: config.terminal.session,
              socket: trial ? target.socket : (config.terminal.socket ?? target.socket),
            })
        : null,
      browser: config.browser.enabled
        ? (previousShutdown) =>
            createBrowser(target.profile, {
              previousShutdown,
              services,
              reservedPorts: [config.server.port],
              ...programs,
            })
        : null,
      fileRoots: config.files.enabled ? config.files.roots : [],
    }
  }
  const initial = modules(c, bin)
  const remote = c.server.origin
    ? null
    : require('./remote').createRemote(target.dir, c.server.port, { trial })
  const app = createService({
    dataDir: target.dir,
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
    await require('node:events').once(app.server, 'listening')
  } catch (error) {
    await app.stop()
    throw error
  }
  console.log('MiniDesk ' + c.origin + '/desk/')
  if (fileRoots.length) require('./files/access').checkRoots(fileRoots)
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
module.exports = { main }
