const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync, spawnSync } = require('node:child_process')
const { root } = require('../src/config.cts')
function unit(target) {
  const quote = (value) => JSON.stringify(value.replaceAll('%', '%%'))
  const exec = (value) => quote(value.replaceAll('$', () => '$$'))
  return `# MiniDesk ${target.socket}
[Unit]
Description=MiniDesk user workspace

[Service]
ExecStart=${exec(process.execPath)} ${exec(path.join(root, 'server.js'))}
WorkingDirectory=${root.replaceAll('%', '%%')}
Environment=${quote('MINIDESK_HOME=' + target.dir)}
Environment=${quote('PATH=' + path.dirname(process.execPath) + ':/usr/local/bin:/usr/bin:/bin:/usr/sbin:/snap/bin')}
UMask=0077
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
`
}
function manage(action, target) {
  const name = target.socket + '.service'
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  if (!path.isAbsolute(configHome)) throw Error('XDG_CONFIG_HOME 必须是绝对路径')
  const dir = path.join(configHome, 'systemd/user')
  const file = path.join(dir, name)
  const ctl = (...args) => execFileSync('systemctl', ['--user', ...args], { stdio: 'inherit' })
  const installed = fs.existsSync(file)
  if (
    installed &&
    (!fs.lstatSync(file).isFile() ||
      !fs.readFileSync(file, 'utf8').startsWith('# MiniDesk ' + target.socket + '\n'))
  )
    throw Error('已保留同名非 MiniDesk 服务')
  if (!installed && action !== 'autostart') {
    if (action === 'restart') throw Error('请先运行 npm run autostart')
    return console.log('未安装', name)
  }
  if (action === 'status')
    return ctl('show', name, '-p', 'ActiveState', '-p', 'SubState', '-p', 'UnitFileState')
  if (action === 'stop' || action === 'restart') return ctl(action, name)
  if (action === 'uninstall') {
    ctl('disable', '--now', name)
    fs.unlinkSync(file)
    return ctl('daemon-reload')
  }
  fs.mkdirSync(dir, { recursive: true })
  const tmp = file + '.' + process.pid
  fs.writeFileSync(tmp, unit(target), { flag: 'wx', mode: 0o600 })
  fs.renameSync(tmp, file)
  ctl('daemon-reload')
  ctl('enable', name)
  ctl('restart', name)
}
function available() {
  return (
    spawnSync('systemctl', ['--user', 'show-environment'], { stdio: 'ignore', timeout: 3000 })
      .status === 0
  )
}
module.exports = { unit, manage, available }
