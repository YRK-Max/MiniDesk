const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { defaults, paths, directory, findTool, validate, tools } = require('../src/config')
const { openStore } = require('../src/security/store')
const { initialize } = require('../src/security/password')
const { newPassword, run, checkPort } = require('./common')

async function install(target, c, username, password) {
  directory(target)
  const temp = fs.mkdtempSync(path.join(target.dir, '.setup-'))
  const file = path.join(temp, 'config.json'),
    dbPath = path.join(temp, 'security.sqlite')
  try {
    const { db } = openStore(dbPath)
    try {
      await initialize(db, username, password)
    } finally {
      db.close()
    }
    fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 })
    // Exclusive creation protects existing credentials, even with concurrent setup.
    fs.linkSync(dbPath, target.database)
    try {
      fs.linkSync(file, target.file)
    } catch (err) {
      fs.unlinkSync(target.database)
      throw err
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
async function setup() {
  const { values: v } = parseArgs({
    options: {
      username: { type: 'string' },
      port: { type: 'string' },
      'password-stdin': { type: 'boolean' },
      browser: { type: 'boolean' },
    },
  })
  const target = paths()
  if (fs.existsSync(target.file) || fs.existsSync(target.database))
    throw Error('已有配置或数据库，拒绝覆盖。修改密码请使用 npm run reset-password')
  const c = structuredClone(defaults)
  const batch = v['password-stdin']
  const { input, confirm } = require('@inquirer/prompts')
  let username = v.username
  if (batch && !username) throw Error('非交互安装需指定 --username')
  console.log('MiniDesk · 单用户初始化\n数据目录 ' + target.dir)
  if (!batch) {
    c.deviceName = await input({ message: '设备名称', default: c.deviceName })
    username =
      username ||
      (await input({
        message: '登录用户名',
        validate: (s) => /^[a-zA-Z0-9_.-]{1,48}$/.test(s) || '仅支持字母、数字、点、下划线或短横线',
      }))
  }
  c.server.port = Number(
    v.port ??
      (batch ? c.server.port : await input({ message: '本机端口', default: String(c.server.port) }))
  )
  c.browser.enabled =
    v.browser ??
    (!batch &&
      !!findTool('chrome') &&
      (await confirm({ message: '启用独立远程 Chrome？', default: false })))
  if (!batch && c.browser.enabled)
    c.terminal.enabled = await confirm({
      message: '启用 ' + require('../src/platform').terminalName + ' 终端？',
      default: true,
    })
  if (!batch && (await confirm({ message: '开放一个只读下载目录？', default: false }))) {
    const folder = fs.realpathSync(await input({ message: '文件夹的完整路径' }))
    if (!fs.statSync(folder).isDirectory()) throw Error('需要目录')
    c.files = { enabled: true, roots: [{ name: path.basename(folder), path: folder }] }
  }
  const checked = validate(c, target)
  tools(checked)
  await checkPort(c.server.port)
  const password = await newPassword(batch)
  await install(target, c, username, password)
  if (
    !batch &&
    require('./agent').available() &&
    (await confirm({ message: '现在启动并在登录系统 时自动运行？', default: false }))
  ) {
    try {
      await require('./agent').manage('autostart')
    } catch (e) {
      throw Error('账号和配置已创建。后台启动失败，可运行 npm start 前台启动。' + e.message)
    }
    console.log('打开 ' + checked.origin + '/desk/')
  } else console.log('初始化完成。运行 npm start 后打开 ' + checked.origin + '/desk/')
}
if (require.main === module) run(setup)
module.exports = { install }
