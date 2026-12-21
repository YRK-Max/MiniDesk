const {
  windows,
  localPath,
  isDiskRoot,
  inside,
  candidates,
  privateDirectory,
}: import('./platform.cts').API = require('./platform.cts')
const fs: typeof import('node:fs') = require('node:fs')
const os: typeof import('node:os') = require('node:os')
const path: typeof import('node:path') = require('node:path')
const { createHash }: typeof import('node:crypto') = require('node:crypto')
const { z }: typeof import('zod') = require('zod')
const defaults: Config = require('../config/default.json')
const root = path.resolve(__dirname, '..')
const label = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\x00-\x1f]+$/)
const port = z.int().min(1024).max(65535)
const absolute = z
  .string()
  .regex(/^(?:\/|[A-Za-z]:[\\/])/)
  .refine((s) => localPath(s), '需要本机绝对路径')
const executable = absolute.nullable()
const feature = { enabled: z.boolean(), executable }
const schema = z.strictObject({
  deviceName: label,
  server: z.strictObject({ port, origin: z.string().nullable() }),
  terminal: z.strictObject({
    ...feature,
    session: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
    socket: z
      .string()
      .regex(/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/)
      .optional(),
    fontSize: z.int().min(10).max(32),
  }),
  browser: z.strictObject(feature),
  files: z.strictObject({
    enabled: z.boolean(),
    roots: z.array(z.strictObject({ name: label, path: absolute })).max(32),
  }),
  security: z.strictObject({
    idleMinutes: z.int().min(1).max(1440),
    sessionHours: z.int().min(1).max(168),
    maxSessions: z.int().min(1).max(10),
  }),
  services: z
    .array(
      z.strictObject({
        name: label,
        port: z.int().min(1).max(65535),
        host: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/),
        quick: z.boolean(),
      })
    )
    .max(64),
})
function paths(home = process.env.MINIDESK_HOME || path.join(os.homedir(), '.minidesk')) {
  if (!localPath(home)) throw Error('MINIDESK_HOME 必须为绝对路径')
  const dir = path.resolve(home)
  if (
    inside(root, dir) ||
    inside(dir, root) ||
    dir === path.parse(dir).root ||
    inside(dir, os.homedir())
  )
    throw Error('请选择源码目录之外的专用数据目录')
  return {
    dir,
    file: path.join(dir, 'config.json'),
    database: path.join(dir, 'security.sqlite'),
    profile: path.join(dir, 'chrome'),
    socket: 'minidesk-' + createHash('sha256').update(dir).digest('hex').slice(0, 12),
  }
}
export type Config = import('zod').infer<typeof schema>
export type Paths = ReturnType<typeof paths>
function directory(target: Paths) {
  const created = fs.mkdirSync(target.dir, { mode: 0o700, recursive: true })
  const s = fs.lstatSync(target.dir)
  if (!s.isDirectory() || (!windows && (s.uid !== process.getuid?.() || s.mode & 0o077)))
    throw Error('数据目录必须由当前用户拥有且权限为 700')
  if (windows) privateDirectory(target.dir, !!created)
  for (const file of [target.database, target.file, target.profile]) {
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
      throw Error('运行数据不能使用符号链接')
  }
}
function findTool(name: string, override?: string | null) {
  const choices = override ? [override] : candidates(name)
  return choices.find((p) => {
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return fs.statSync(p).isFile()
    } catch {
      return false
    }
  })
}
function validate(value: unknown, target = paths(), fromDisk = false) {
  const parsed = schema.safeParse(value)
  if (!parsed.success)
    throw Error(
      '配置错误 ' + parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')
    )
  const c = parsed.data
  if (!c.terminal.enabled && !c.browser.enabled) throw Error('至少启用终端或浏览器之一')
  const local = 'http://127.0.0.1:' + c.server.port
  if (c.server.origin !== null) {
    let url
    try {
      url = new URL(c.server.origin)
    } catch {}
    if (!url || url.protocol !== 'https:' || url.origin !== c.server.origin)
      throw Error('server.origin 应为 https://域名（无路径或末尾斜线），本机模式请使用 null')
  }
  if (fromDisk) {
    // Previously allowed disk roots must not prevent startup or remain accessible.
    const roots = c.files.roots.filter((r) => !isDiskRoot(r.path))
    if (roots.length !== c.files.roots.length) {
      c.files.roots = roots
      if (!roots.length) c.files.enabled = false
    }
  }
  if (c.files.enabled && !c.files.roots.length) throw Error('启用文件下载必须指定授权目录')
  for (const entry of c.files.roots) {
    const p = path.resolve(entry.path)
    if (isDiskRoot(p)) throw Error('不能授权磁盘根目录，请选择具体的子目录。')
    if (
      inside(p, os.homedir()) ||
      [root, target.dir].some((protectedDir) => inside(protectedDir, p) || inside(p, protectedDir))
    )
      throw Error('不能直接授权整个主目录、源码或运行数据目录')
  }
  if (
    new Set(c.services.map((s) => s.port)).size !== c.services.length ||
    c.services.some((s) => s.port === c.server.port)
  )
    throw Error('快捷服务端口重复或与 MiniDesk 冲突')
  return { ...c, origin: c.server.origin || local }
}
function load(target = paths()) {
  if (!fs.existsSync(target.file) || !fs.existsSync(target.database))
    throw Error('尚未初始化或数据不完整，请检查 MINIDESK_HOME 或运行 npm run setup')
  directory(target)
  const saved = JSON.parse(fs.readFileSync(target.file, 'utf8'))
  return validate(saved, target, true)
}
function tools(c: Config) {
  const list: Partial<Record<'powershell' | 'tmux' | 'chrome' | 'lsof', string | undefined>> = {}
  if (c.terminal.enabled) {
    const shell = windows ? 'powershell' : 'tmux'
    list[shell] = findTool(shell, c.terminal.executable)
  }
  if (c.browser.enabled) {
    list.chrome = findTool('chrome', c.browser.executable)
    if (!windows) list.lsof = findTool('lsof')
  }
  for (const [name, file] of Object.entries(list))
    if (!file) throw Error('未找到 ' + name + '，请安装或检查可执行文件路径')
  return list
}
const api = { paths, root, defaults, load, validate, schema, findTool, tools, directory }
export type API = typeof api
module.exports = api
