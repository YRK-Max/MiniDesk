// A distinct label per data directory. Never stop unrelated Node processes.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')
const { paths, root, load, tools } = require('../src/config.cts')
const { setTimeout: delay } = require('node:timers/promises')
const { run, checkPort } = require('./common')
function plist(target) {
  const xml = (s) =>
    String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const label = 'local.' + target.socket
  const file = path.join(os.homedir(), 'Library', 'LaunchAgents', label + '.plist')
  const log = xml(path.join(target.dir, 'logs', 'service.log'))
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(path.join(root, 'server.js'))}</string></array>
<key>WorkingDirectory</key><string>${xml(root)}</string>
<key>EnvironmentVariables</key><dict>
<key>MINIDESK_HOME</key><string>${xml(target.dir)}</string>
<key>PATH</key><string>${xml(path.dirname(process.execPath))}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
</dict>
<key>StandardOutPath</key><string>${log}</string>
<key>StandardErrorPath</key><string>${log}</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>15</integer>
</dict></plist>\n`
  return { label, file, content }
}
function available() {
  return (
    process.platform === 'darwin' ||
    process.platform === 'win32' ||
    (process.platform === 'linux' && require('./systemd').available())
  )
}
async function manage(action) {
  if (!['autostart', 'restart', 'stop', 'status', 'uninstall'].includes(action))
    throw Error('未知操作')
  if (process.platform !== 'darwin') {
    if (!available()) throw Error('未检测到可用的用户后台服务，请使用 npm start')
    const target = paths()
    if (['autostart', 'restart'].includes(action)) tools(load(target))
    return require(process.platform === 'linux' ? './systemd' : './windows-task').manage(
      action,
      target
    )
  }
  const target = paths(),
    { label, file, content } = plist(target)
  const domain = 'gui/' + process.getuid(),
    job = domain + '/' + label
  const ctl = (...args) => execFileSync('/bin/launchctl', args, { stdio: 'inherit' })
  const status = spawnSync('/bin/launchctl', ['print', job], { encoding: 'utf8' })
  const loaded = status.status === 0
  if (action === 'status') {
    console.log(loaded ? status.stdout.match(/state = [^\n]+/)?.[0] || '已加载' : '未加载', label)
    return
  }
  if (['stop', 'uninstall'].includes(action)) {
    if (loaded) ctl('bootout', job)
    if (action === 'uninstall' && fs.existsSync(file)) {
      if (!fs.readFileSync(file, 'utf8').includes('<string>' + label + '</string>'))
        throw Error('发现非本应用的 plist，已保留')
      fs.unlinkSync(file)
    }
    return
  }
  if (!['autostart', 'restart'].includes(action)) throw Error('未知操作')
  const config = load(target)
  tools(config)
  if (!loaded) await checkPort(config.server.port)
  if (action === 'restart' && !fs.existsSync(file)) throw Error('请先运行 npm run autostart')
  if (action === 'autostart') {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.mkdirSync(path.join(target.dir, 'logs'), { recursive: true, mode: 0o700 })
    const temp = file + '.' + process.pid
    fs.writeFileSync(temp, content, { mode: 0o600, flag: 'wx' })
    try {
      execFileSync('/usr/bin/plutil', ['-lint', temp])
      if (loaded) ctl('bootout', job)
      fs.renameSync(temp, file)
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
  } else if (loaded) ctl('bootout', job)
  // bootout returns before launchd has necessarily released the previous label.
  for (let attempt = 0; attempt < 24; attempt++) {
    if (loaded) await delay(250)
    const result = spawnSync('/bin/launchctl', ['bootstrap', domain, file], { encoding: 'utf8' })
    if (result.status === 0) break
    if (!loaded || result.status !== 5 || attempt === 23)
      throw Error(result.stderr.trim() || '后台任务加载失败')
  }
  console.log('已提交给 launchd，运行 npm run status 查看状态')
}
if (require.main === module) run(() => manage(process.argv[2]))
module.exports = { plist, manage, available }
