const path: typeof import('node:path') = require('node:path')
const fs: typeof import('node:fs') = require('node:fs')
const os: typeof import('node:os') = require('node:os')
const { randomUUID }: typeof import('node:crypto') = require('node:crypto')
const { z }: typeof import('zod') = require('zod')
const { windows }: import('../platform.cts').API = require('../platform.cts')
const { locate }: import('./clients.cts').API = require('./clients.cts')
const host = z
  .string()
  .max(253)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/)
const port = z.int().min(1).max(65535)
const common = {
  origin: z
    .string()
    .max(300)
    .refine((s) => {
      try {
        const u = new URL(s)
        return u.protocol === 'https:' && s === u.origin && host.safeParse(u.hostname).success
      } catch {
        return false
      }
    }),
  ingress: port.min(1024),
}
const sshFile = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/)
const relay = { ...common, host, port, relayPort: port.min(1024) }
const schema = z.discriminatedUnion('mode', [
  z.strictObject({ ...common, mode: z.literal('proxy') }),
  z.strictObject({ ...common, mode: z.literal('cloudflare') }),
  z.strictObject({ ...relay, mode: z.literal('frp') }),
  z.strictObject({
    ...relay,
    mode: z.literal('ssh'),
    user: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/),
    key: sshFile,
    knownHosts: sshFile.optional(),
  }),
])
export type RemoteConfig = import('zod').infer<typeof schema>
function parse(value: unknown, local: number) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw Error('请检查 HTTPS 域名、端口、主机名和账号格式，域名不含路径。')
  const c = parsed.data
  if (c.ingress === local) throw Error('转发入口不能占用本机登录端口。')
  if ('relayPort' in c && c.relayPort === c.port) throw Error('中转端口与连接端口不能重复。')
  return c
}
function writePrivate(file: string, text: string | Buffer) {
  const tmp = file + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
function privateFile(file: string) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || (!windows && (stat.uid !== process.getuid?.() || stat.mode & 0o077)))
    throw Error('请检查文件所有权和权限。')
  return file
}
function credentials(dir: string, c: RemoteConfig, token: unknown) {
  if (c.mode === 'cloudflare') {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_+/=-]{32,8192}$/.test(token))
      throw Error('请填写 Cloudflare Tunnel Token。')
    writePrivate(path.join(dir, 'minidesk-cloudflare.token'), token)
  }
  if (c.mode === 'frp') {
    if (
      typeof token !== 'string' ||
      token.length < 16 ||
      token.length > 512 ||
      /[\x00-\x1f\x7f]/.test(token)
    )
      throw Error('FRP Token 需要 16–512 个字符。')
    const data = `serverAddr = "${c.host}"
serverPort = ${c.port}
auth.method = "token"
auth.token = ${JSON.stringify(token)}
transport.tls.enable = true
transport.tls.useSystemCa = true
transport.tls.serverName = "${c.host}"
[[proxies]]
name = "minidesk-${c.relayPort}"
type = "tcp"
localIP = "127.0.0.1"
localPort = ${c.ingress}
remotePort = ${c.relayPort}
`
    writePrivate(path.join(dir, 'minidesk-frpc.toml'), data)
  }
}
function command(dir: string, c: RemoteConfig, secretDir = dir): [string, string[]] | null {
  if (c.mode === 'proxy') return null
  const exe = locate(dir, c.mode)
  if (!exe) throw Error('未找到隧道客户端，请先安装。')
  if (c.mode === 'ssh') {
    const hostOptions = []
    if (c.knownHosts) {
      const file = fs.lstatSync(path.join(os.homedir(), '.ssh', c.knownHosts))
      if (!file.isFile() || (!windows && (file.uid !== process.getuid?.() || file.mode & 0o022)))
        throw Error('请检查 SSH 主机指纹文件及权限。')
      hostOptions.push('-o', 'UserKnownHostsFile=~/.ssh/' + c.knownHosts)
    }
    const key = path.join(os.homedir(), '.ssh', c.key)
    try {
      privateFile(key)
    } catch {
      throw Error('请检查 ~/.ssh 下的密钥文件名及权限。')
    }
    return [
      exe,
      [
        '-F',
        os.devNull,
        '-NT',
        ...hostOptions,
        '-o',
        'BatchMode=yes',
        '-o',
        'IdentitiesOnly=yes',
        '-o',
        'StrictHostKeyChecking=yes',
        '-o',
        'ConnectTimeout=12',
        '-o',
        'ExitOnForwardFailure=yes',
        '-o',
        'ServerAliveInterval=25',
        '-o',
        'ServerAliveCountMax=3',
        '-i',
        key,
        '-p',
        String(c.port),
        '-R',
        '127.0.0.1:' + c.relayPort + ':127.0.0.1:' + c.ingress,
        c.user + '@' + c.host,
      ],
    ]
  }
  if (c.mode === 'cloudflare')
    return [
      exe,
      [
        'tunnel',
        '--no-autoupdate',
        'run',
        '--token-file',
        privateFile(path.join(secretDir, 'minidesk-cloudflare.token')),
      ],
    ]
  return [exe, ['-c', privateFile(path.join(secretDir, 'minidesk-frpc.toml'))]]
}
const api = { parse, credentials, command, writePrivate, privateFile }
export type API = typeof api
module.exports = api
