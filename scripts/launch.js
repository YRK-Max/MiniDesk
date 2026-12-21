// This entry point runs before project dependencies are installed.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
process.chdir(path.join(__dirname, '..'))
try {
  if (process.getuid?.() === 0) throw Error('请使用普通用户启动')
  if (typeof require('node:crypto').argon2 !== 'function')
    throw Error('需要 Node.js 24.24 或更新版本')
  const stamp = 'node_modules/.minidesk-install'
  const id = createHash('sha256')
    .update(fs.readFileSync('package-lock.json'))
    .update([process.platform, process.arch, process.versions.modules].join('-'))
    .digest('hex')
  if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== id) {
    console.log('根据锁文件安装 MiniDesk 依赖…')
    execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--no-audit', '--no-fund'], {
      stdio: 'inherit',
    })
    fs.writeFileSync(stamp, id)
  }
  if (process.argv.includes('--trial')) {
    require('./common').run(require('./trial').trial)
    return
  }
  const target = require('../src/config.cts').paths()
  if (fs.existsSync(target.file) || fs.existsSync(target.database)) require('../server')
  else require('./common').run(() => require('./web-setup').wizard(target))
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
