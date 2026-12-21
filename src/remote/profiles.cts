const { log }: import('../log.cts').API = require('../log.cts')
import type { RemoteConfig } from './config.cts'
export type Profile = { id: string; name: string; config: RemoteConfig; secret?: string }
type State = { version: 2; profiles: Profile[]; active: Profile | null }
const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { randomUUID }: typeof import('node:crypto') = require('node:crypto')
const { z }: typeof import('zod') = require('zod')
const {
  parse,
  credentials,
  command,
  privateFile,
  writePrivate,
}: import('./config.cts').API = require('./config.cts')

const title = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[^\x00-\x1f]+$/)
const profile = z.strictObject({
  id: z.uuid(),
  name: title,
  config: z.unknown(),
  secret: z.union([z.uuid(), z.literal('legacy')]).optional(),
})
const schema = z.strictObject({
  version: z.literal(2),
  profiles: z.array(profile).max(32),
  active: profile.nullable(),
})
const secretFiles = {
  ssh: undefined,
  proxy: undefined,
  cloudflare: 'minidesk-cloudflare.token',
  frp: 'minidesk-frpc.toml',
}
const modes = {
  ssh: 'ECS / SSH',
  frp: 'FRP',
  cloudflare: 'Cloudflare Tunnel',
  proxy: '自定义反向代理',
}
function same(a: Profile | null, b: Profile) {
  return (
    a?.id === b?.id &&
    a?.secret === b?.secret &&
    JSON.stringify(a?.config) === JSON.stringify(b?.config)
  )
}
function conflicts(a: Profile | null, b: Profile) {
  if (!a) return false
  const x = a.config,
    y = b.config
  return (
    x.ingress === y.ingress ||
    ('relayPort' in x &&
      'relayPort' in y &&
      y.relayPort === x.relayPort &&
      x.host.toLowerCase() === y.host.toLowerCase()) ||
    (x.mode === 'cloudflare' && y.mode === 'cloudflare')
  )
}
function profiles(dir: string, port: number) {
  const file = path.join(dir, 'remote.json')
  let data: State = { version: 2, profiles: [], active: null }
  const directory = (id?: string) => (!id || id === 'legacy' ? dir : path.join(dir, 'tunnel-' + id))
  const entries = (state: State) =>
    state.active ? [...state.profiles, state.active] : state.profiles
  function load() {
    if (!fs.existsSync(file)) return
    const raw: unknown = JSON.parse(fs.readFileSync(privateFile(file), 'utf8'))
    if (raw && typeof raw === 'object' && !('version' in raw)) {
      const config = parse(raw, port)
      const entry = {
        id: randomUUID(),
        name: modes[config.mode],
        config,
        secret: secretFiles[config.mode] ? 'legacy' : undefined,
      }
      data = { version: 2, profiles: [entry], active: entry }
      return
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw Error('远程配置文件格式错误，请在主机检查。')
    const state = parsed.data
    const ids = new Set(state.profiles.map((p) => p.id))
    if (ids.size !== state.profiles.length || (state.active && !ids.has(state.active.id)))
      throw Error('远程配置编号不匹配。')
    const normalize = (item: import('zod').infer<typeof profile>): Profile => {
      const config = parse(item.config, port)
      if (!!item.secret !== !!secretFiles[config.mode]) throw Error('隧道凭据引用异常。')
      return { ...item, config }
    }
    data = {
      version: 2,
      profiles: state.profiles.map(normalize),
      active: state.active ? normalize(state.active) : null,
    }
  }
  function cleanup(item: Profile) {
    if (!item?.secret || entries(data).some((p) => p.secret === item.secret)) return
    const fileName = secretFiles[item.config.mode]
    if (!fileName) return
    const folder = directory(item.secret)
    try {
      if (!fs.lstatSync(folder).isDirectory()) return
      fs.rmSync(path.join(folder, fileName), { force: true })
      if (item.secret !== 'legacy') fs.rmdirSync(folder)
    } catch (e) {
      if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT'))
        log.failure('remote.cleanup_failed', e)
    }
  }
  // The active snapshot changes only after verification. Saving an edit cannot replace it.
  function commit(next: State) {
    const before = data
    writePrivate(file, JSON.stringify(next, null, 2) + '\n')
    data = next
    for (const item of entries(before)) cleanup(item)
  }
  function find(id: unknown) {
    const value = data.profiles.find((p) => p.id === id)
    if (!value) throw Error('配置已变化，请刷新后重试。')
    return value
  }
  function save({ id, name, config, token }: Record<string, unknown>) {
    const prior = id ? find(id) : null
    if (!prior && data.profiles.length >= 32) throw Error('最多保存 32 套配置。')
    const c = parse(config, port)
    const label = title.safeParse(name ?? prior?.name ?? modes[c.mode])
    if (!label.success || data.profiles.some((p) => p.id !== id && p.name === label.data))
      throw Error('请输入不重复的配置名称（1–48 个字符）。')
    const item: Profile = { id: prior?.id ?? randomUUID(), name: label.data, config: c }
    try {
      if (secretFiles[c.mode]) {
        if (!token && prior?.config.mode === c.mode) {
          if (
            c.mode === 'frp' &&
            prior.config.mode === 'frp' &&
            (prior.config.host !== c.host || prior.config.port !== c.port)
          )
            throw Error('更换 FRP 服务端需重新填写 Token。')
          if (
            c.mode === 'frp' &&
            prior.config.mode === 'frp' &&
            (c.ingress !== prior.config.ingress || c.relayPort !== prior.config.relayPort)
          ) {
            const text = fs.readFileSync(
              privateFile(path.join(directory(prior.secret), secretFiles.frp)),
              'utf8'
            )
            const line = text.match(/^auth\.token = (.+)$/m)
            if (!line) throw Error('请重新填写 FRP Token。')
            token = JSON.parse(line[1])
          } else item.secret = prior.secret
        }
        if (!item.secret) {
          const key = randomUUID()
          fs.mkdirSync(directory(key), { mode: 0o700 })
          item.secret = key
          credentials(directory(key), c, token)
        }
      }
      const list = prior
        ? data.profiles.map((p) => (p === prior ? item : p))
        : [...data.profiles, item]
      commit({ ...data, profiles: list })
      return item
    } catch (e) {
      cleanup(item)
      throw e
    }
  }
  function remove(id: unknown) {
    if (find(id).id === data.active?.id) throw Error('请先停止或切换当前入口。')
    commit({ ...data, profiles: data.profiles.filter((p) => p.id !== id) })
  }
  function discard(id: unknown) {
    const active = data.active
    if (!active || find(id).id !== active.id) throw Error('仅可撤销当前入口的待应用修改。')
    commit({
      ...data,
      profiles: data.profiles.map((p) => (p.id === id ? { ...active, name: p.name } : p)),
    })
  }
  return {
    load,
    save,
    find,
    remove,
    discard,
    get active() {
      return data.active
    },
    list: () => data.profiles,
    activate: (item: Profile | null) => commit({ ...data, active: item }),
    command: (item: Profile) => command(dir, item.config, directory(item.secret)),
  }
}
const api = { profiles, same, conflicts }
export type API = typeof api
module.exports = api
