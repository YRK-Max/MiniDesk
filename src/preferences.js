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
  services: schema.shape.services.optional(),
})
function summarize(c) {
  return {
    deviceName: c.deviceName,
    fontSize: c.terminal.fontSize,
    terminal: c.terminal.enabled,
    browser: c.browser.enabled,
    files: c.files.enabled,
    security: c.security,
    services: c.services,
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
function preferences(target, active, apply) {
  function read(viaRemote = false) {
    const saved = load(target)
    return {
      revision: version(saved),
      config: summarize(saved),
      pending: version(active) !== version(saved),
      folders: saved.files.roots.map((r) => r.name),
      remote: viaRemote || !!active.server.origin,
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
  function save({ revision, config }, session) {
    const parsed = editable.safeParse(config)
    if (!parsed.success)
      return parsed.error.issues.some((i) => i.path[0] === 'services')
        ? '请检查服务名、主机名和端口，最多可保存 64 项。'
        : '请检查设备名称、字号与登录限制。'
    const c = load(target)
    if (version(c) !== revision) return '配置已被修改，请重新打开设置。'
    const next = parsed.data
    if (
      (active.server.origin || session?.edge) &&
      ['terminal', 'browser', 'files'].some((key) => next[key] && !c[key].enabled)
    )
      return '新增访问权限请在主机上配置。'
    if (apply && version(active) !== revision) return '主机配置已在外部修改，请先重启 MiniDesk。'
    if (next.services) {
      const { address } = require('./browser/address').createAddress({ services: next.services })
      if (next.services.some((entry) => !address(String(entry.port))))
        return '快捷服务包含无效或不可用的主机地址。'
      c.services = next.services
    }
    c.deviceName = next.deviceName
    c.terminal.fontSize = next.fontSize
    for (const name of ['terminal', 'browser', 'files']) c[name].enabled = next[name]
    c.security = next.security
    delete c.origin
    let checked, bin
    try {
      checked = validate(c, target)
      bin = tools(checked)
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
    if (apply) {
      apply(checked, bin, session)
      active = checked
    }
  }
  return { read, save }
}
module.exports = { preferences, checkFolders }
