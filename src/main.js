const { paths, load, tools } = require('./config')
const { createService } = require('./service')
const { createBrowser } = require('./browser')
const { terminal } = require('./terminal')
const { openStore } = require('./security/store')

function main() {
  process.umask(0o077)
  if (process.getuid?.() === 0) throw Error('请用普通用户启动，禁止 root')
  const target = paths(),
    c = load(target),
    bin = tools(c)
  const fileRoots = c.files.enabled ? c.files.roots : []
  for (const entry of fileRoots) {
    const real = require('node:fs').realpathSync(entry.path)
    if (real !== entry.path || !require('node:fs').statSync(real).isDirectory())
      throw Error('请使用实际目录的规范路径')
  }
  const font = require('node:path').join(target.dir, 'MiSans-Regular.woff2')
  const fs = require('node:fs')
  const miSans = fs.existsSync(font) && fs.lstatSync(font).isFile() ? fs.readFileSync(font) : null
  const app = createService({
    miSans,
    origin: c.origin,
    services: c.services,
    deviceName: c.deviceName,
    fontSize: c.terminal.fontSize,
    security: {
      store: openStore(target.database),
      idleMs: c.security.idleMinutes * 60000,
      ttlMs: c.security.sessionHours * 3600000,
      maxSessions: c.security.maxSessions,
    },
    fileRoots,
    terminal: c.terminal.enabled
      ? (ws) =>
          terminal(ws, {
            executable: bin.powershell || bin.tmux,
            session: c.terminal.session,
            socket: target.socket,
          })
      : null,
    browser: c.browser.enabled
      ? createBrowser(target.profile, {
          services: c.services,
          reservedPorts: [c.server.port],
          ...bin,
        })
      : null,
  })
  app.server.on('error', (err) => {
    console.error('无法启动服务', err.code)
    process.exitCode = 1
  })
  app.server.listen(c.server.port, '127.0.0.1', () => {
    console.log('MiniDesk ' + c.origin + '/desk/')
    if (fileRoots.length) require('./files/access').checkRoots(fileRoots)
    app.checkProxy()
  })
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
try {
  main()
} catch (e) {
  console.error('MiniDesk:', e.message)
  process.exitCode = 1
}
