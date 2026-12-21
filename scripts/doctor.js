const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { paths, load, tools, findTool, defaults } = require('../src/config.cts')
const { readAccount } = require('../src/security/password.cts')
const { run, checkPort } = require('./common')
run(async () => {
  const target = paths()
  console.log('Node.js ' + process.version + ' · ' + process.platform + ' ' + process.arch)
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    console.log('未检测到桌面，Chrome 将以无头模式运行')
  if (typeof require('node:crypto').argon2 !== 'function')
    throw Error('请安装 Node.js 24.24 或更高版本')
  const ready = fs.existsSync(target.file) || fs.existsSync(target.database)
  const c = ready ? load(target) : defaults
  const bin = tools(c)
  console.log('Chrome ' + (bin.chrome || findTool('chrome') || '未检测到（可选）'))
  if (bin.tmux || bin.powershell) {
    console.log('终端 ' + (bin.tmux || bin.powershell))
    const proc = require('node-pty').spawn(
      bin.tmux || bin.powershell,
      bin.tmux ? ['-V'] : ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'],
      { env: { ...process.env, TMUX: '' } }
    )
    proc.onData((chunk) => {
      if (chunk.includes('\x1b[6n')) proc.write('\x1b[1;1R')
    })
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(Error('终端检查超时'))
        proc.kill()
      }, 15000)
      proc.onExit(({ exitCode }) => {
        clearTimeout(timer)
        exitCode === 0 ? resolve() : reject(Error('终端检查失败'))
      })
    })
  }
  if (ready) {
    const db = new DatabaseSync(target.database, { readOnly: true })
    try {
      if (!readAccount(db)) throw Error('未找到账号')
    } finally {
      db.close()
    }
    if (c.files.enabled)
      for (const { path } of c.files.roots) {
        const dir = fs.opendirSync(path)
        dir.closeSync()
      }
    console.log('账号与配置正常 ' + target.file)
  } else console.log('尚未初始化，请运行 npm run setup')
  await checkPort(c.server.port)
  console.log('本机端口 ' + c.server.port + ' 可用')
})
