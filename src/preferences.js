const fs = require('node:fs')
const { randomUUID, createHash } = require('node:crypto')
const { z } = require('zod')
const { schema, load, validate, tools } = require('./config')
const { terminalName } = require('./platform')
const editable = z.strictObject({
  deviceName: schema.shape.deviceName,
  fontSize: schema.shape.terminal.shape.fontSize,
  terminal: z.boolean(),
  browser: z.boolean(),
  files: z.boolean(),
  security: schema.shape.security,
})
function summarize(c) {
  return {
    deviceName: c.deviceName,
    fontSize: c.terminal.fontSize,
    terminal: c.terminal.enabled,
    browser: c.browser.enabled,
    files: c.files.enabled,
    security: c.security,
  }
}
function checkFolders(c) {
  if (!c.files.enabled) return
  for (const entry of c.files.roots) {
    const real = fs.realpathSync(entry.path)
    if (real !== entry.path || !fs.statSync(real).isDirectory())
      throw Error('请使用实际目录的规范路径')
    fs.accessSync(real, fs.constants.R_OK)
  }
}
const version = (c) => createHash('sha256').update(JSON.stringify(c)).digest('hex')
function preferences(target, active) {
  function read() {
    const saved = load(target)
    return {
      revision: version(saved),
      config: summarize(saved),
      pending: version(active) !== version(saved),
      folders: saved.files.roots.map((r) => r.name),
      remote: !!active.server.origin,
      runtime: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        version: require('../package.json').version,
        uptime: Math.floor(process.uptime()),
        memory: Math.round(process.memoryUsage.rss() / 1048576),
        port: active.server.port,
        terminal: active.terminal.enabled ? terminalName : null,
        browser: active.browser.enabled,
        files: active.files.enabled,
      },
    }
  }
  function save({ revision, config }) {
    const parsed = editable.safeParse(config)
    if (!parsed.success) return '请检查设备名称、字号与登录限制。'
    const c = load(target)
    if (version(c) !== revision) return '配置已被修改，请重新打开设置。'
    const next = parsed.data
    if (
      active.server.origin &&
      ['terminal', 'browser', 'files'].some((key) => next[key] && !c[key].enabled)
    )
      return '新增访问权限请在主机上配置。'
    c.deviceName = next.deviceName
    c.terminal.fontSize = next.fontSize
    for (const name of ['terminal', 'browser', 'files']) c[name].enabled = next[name]
    c.security = next.security
    delete c.origin
    try {
      validate(c, target)
      tools(c)
      checkFolders(c)
    } catch (e) {
      return e.code ? '请检查主机目录权限。' : e.message
    }
    const tmp = target.file + '.' + randomUUID()
    try {
      fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, target.file)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  return { read, save }
}
module.exports = { preferences, checkFolders }
