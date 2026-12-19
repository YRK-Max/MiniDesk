const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { paths, load, tools, findTool, defaults } = require('../src/config')
const { readAccount } = require('../src/security/password')
const { run, checkPort } = require('./common')
run(async () => {
  const target = paths()
  console.log('Node.js ' + process.version + ' · ' + process.platform + ' ' + process.arch)
  if (process.platform !== 'darwin') console.warn('当前版本仅测试过 macOS 主机')
  if (typeof require('node:crypto').argon2 !== 'function')
    throw Error('请安装 Node.js 24.24 或更高版本')
  console.log('Chrome ' + (findTool('chrome') || '未检测到（可选）'))
  const ready = fs.existsSync(target.file) || fs.existsSync(target.database)
  const c = ready ? load(target) : defaults
  const bin = tools(c)
  if (bin.tmux) {
    console.log('tmux ' + bin.tmux)
    const proc = require('node-pty').spawn(bin.tmux, ['-V'], { env: { ...process.env, TMUX: '' } })
    await new Promise((resolve, reject) =>
      proc.onExit(({ exitCode }) => (exitCode === 0 ? resolve() : reject(Error('终端检查失败'))))
    )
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
