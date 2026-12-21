import type { Config, Paths, API as ConfigAPI } from './config.cts'
import type { Session } from './auth.cts'
type Loaded = ReturnType<ConfigAPI['load']>
type Programs = ReturnType<ConfigAPI['tools']>
const features = ['terminal', 'browser', 'files'] as const
const fs: typeof import('node:fs') = require('node:fs')
const { randomUUID, createHash }: typeof import('node:crypto') = require('node:crypto')
const { z }: typeof import('zod') = require('zod')
const { schema, load, validate, tools }: import('./config.cts').API = require('./config.cts')
const { runtimeInfo }: import('./metrics.cts').API = require('./metrics.cts')
const editable = z.strictObject({
  deviceName: schema.shape.deviceName,
  fontSize: schema.shape.terminal.shape.fontSize,
  terminal: z.boolean(),
  browser: z.boolean(),
  files: z.boolean(),
  security: schema.shape.security,
  services: schema.shape.services.optional(),
  roots: schema.shape.files.shape.roots.optional(),
  keepRoots: z.array(z.int().min(0).max(31)).max(32).optional(),
})
function summarize(c: Config) {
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
function checkFolders(c: Pick<Config, 'files'>) {
  if (!c.files.enabled) return
  for (const entry of c.files.roots) {
    const real = fs.realpathSync(entry.path)
    if (real !== entry.path || !fs.statSync(real).isDirectory())
      throw Error('请使用实际目录的规范路径')
    fs.accessSync(real, fs.constants.R_OK)
  }
}
const version = (c: Config) => createHash('sha256').update(JSON.stringify(c)).digest('hex')
function preferences(
  target: Paths,
  active: Loaded,
  apply?: (next: Loaded, programs: Programs, session: Session) => void
) {
  const runtime = () => runtimeInfo(active)
  function read(viaRemote = false) {
    const saved = load(target)
    const remote = viaRemote || !!active.server.origin
    return {
      revision: version(saved),
      config: summarize(saved),
      pending: version(active) !== version(saved),
      folders: saved.files.roots.map((r) => r.name),
      remote,
      roots: remote ? undefined : saved.files.roots,
      runtime: runtime(),
    }
  }
  function save({ revision, config }: Record<string, unknown>, session: Session) {
    const parsed = editable.safeParse(config)
    if (
      !parsed.success &&
      parsed.error.issues.some((i) => i.path[0] === 'roots' || i.path[0] === 'keepRoots')
    )
      return '请检查目录名称和绝对路径，最多可授权 32 个目录。'
    if (!parsed.success)
      return parsed.error.issues.some((i) => i.path[0] === 'services')
        ? '请检查服务名、主机名和端口，最多可保存 64 项。'
        : '请检查设备名称、字号与登录限制。'
    const loaded = load(target)
    if (version(loaded) !== revision) return '配置已被修改，请重新打开设置。'
    const { origin: _origin, ...c } = loaded
    const next = parsed.data
    if (
      (active.server.origin || session?.edge) &&
      features.some((key) => next[key] && !c[key].enabled)
    )
      return '新增访问权限请在主机上配置。'
    if (apply && version(active) !== revision) return '主机配置已在外部修改，请先重启 MiniDesk。'
    if (next.roots) {
      if (active.server.origin || session?.edge || next.keepRoots)
        return '新增或编辑目录请在主机上操作。'
      const roots = next.roots
      const distinct = (key: 'name' | 'path') =>
        new Set(roots.map((r) => r[key].normalize())).size === roots.length
      if (!distinct('name') || !distinct('path')) return '请勿重复添加目录名称或路径。'
      c.files.roots = next.roots
    }
    const keep = next.keepRoots
    if (keep) {
      if (keep.some((i) => i >= c.files.roots.length)) return '请刷新目录列表。'
      c.files.roots = c.files.roots.filter((_, i) => keep.includes(i))
    }
    if (next.services) {
      const {
        createAddress,
      }: import('./browser/address.cts').API = require('./browser/address.cts')
      const { address } = createAddress({
        services: next.services,
      })
      if (next.services.some((entry) => !address(String(entry.port))))
        return '快捷服务包含无效或不可用的主机地址。'
      c.services = next.services
    }
    c.deviceName = next.deviceName
    c.terminal.fontSize = next.fontSize
    for (const name of features) c[name].enabled = next[name]
    c.security = next.security
    let checked, bin
    try {
      checked = validate(c, target)
      bin = tools(checked)
      checkFolders(next.roots ? { files: { enabled: true, roots: c.files.roots } } : c)
    } catch (e) {
      return e instanceof Error && !('code' in e) ? e.message : '请检查主机目录权限。'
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
  return { read, save, runtime }
}
export type Preferences = ReturnType<ReturnType<typeof preferences>['read']>
const api = { preferences, checkFolders }
export type API = typeof api
module.exports = api
