const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')
const { paths, directory } = require('../src/config.cts')
const { main } = require('../src/main.cts')
const { wizard } = require('./web-setup')
function openLocal(url) {
  if (!process.argv.includes('--open')) return
  const [exe, ...args] =
    process.platform === 'darwin'
      ? ['/usr/bin/open']
      : process.platform === 'win32'
        ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
        : ['xdg-open']
  execFile(exe, [...args, url], (err) => {
    if (err) console.error('请在本机浏览器打开上方链接。')
  })
}
async function trial() {
  const target = paths(path.join(os.homedir(), '.minidesk-trial'))
  process.env.MINIDESK_HOME = target.dir
  directory(target)
  const marker = path.join(target.dir, '.trial')
  if (!fs.readdirSync(target.dir).length)
    fs.writeFileSync(marker, 'MiniDesk trial\n', { flag: 'wx', mode: 0o600 })
  if (
    !fs.existsSync(marker) ||
    !fs.lstatSync(marker).isFile() ||
    fs.readFileSync(marker, 'utf8') !== 'MiniDesk trial\n'
  )
    throw Error('试用目录已有其他数据，已停止。')
  console.log('本机试用 · 按 Ctrl+C 停止，重新运行保留试用配置。\n' + target.dir)
  const options = { trial: true, onReady: openLocal }
  if (fs.existsSync(target.file) || fs.existsSync(target.database)) return main(target, options)
  return wizard(target, options)
}
module.exports = { trial }
if (require.main === module) require('./common').run(trial)
