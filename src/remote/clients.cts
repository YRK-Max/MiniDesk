const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { createHash }: typeof import('node:crypto') = require('node:crypto')
const { promisify }: typeof import('node:util') = require('node:util')
const { execFile }: typeof import('node:child_process') = require('node:child_process')
const run = promisify(execFile)
const { findTool }: import('../config.cts').API = require('../config.cts')
const { windows }: import('../platform.cts').API = require('../platform.cts')
const releases: Record<
  'cloudflared' | 'frp',
  { version: string; files: Record<string, string> }
> = require('./releases.json')
const binary = { ssh: 'ssh', cloudflare: 'cloudflared', frp: 'frpc' }
const local = (dir: string, name: string) => path.join(dir, 'bin', name + (windows ? '.exe' : ''))
function locate(dir: string, mode: keyof typeof binary) {
  const name = binary[mode]
  if (!name) return
  if (mode !== 'ssh' && fs.existsSync(local(dir, name))) return local(dir, name)
  if (!windows) return findTool(name)
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
  if (mode === 'ssh') return findTool(name, path.join(system, 'OpenSSH', 'ssh.exe'))
  for (const folder of (process.env.PATH || '').split(';')) {
    if (!path.isAbsolute(folder)) continue
    const file = findTool(name, path.join(folder, name + '.exe'))
    if (file) return file
  }
}
async function install(dir: string, mode: keyof typeof binary) {
  if (!['cloudflare', 'frp'].includes(mode)) throw Error('请先在主机安装 OpenSSH 客户端')
  const name = binary[mode],
    cloud = mode === 'cloudflare',
    repo = cloud ? 'cloudflare/cloudflared' : 'fatedier/frp'
  const release = releases[cloud ? 'cloudflared' : 'frp']
  const os = windows ? 'windows' : process.platform,
    arch = process.arch === 'x64' ? 'amd64' : process.arch
  const asset = Object.keys(release.files).find((f) => f.includes(os + (cloud ? '-' : '_') + arch))
  if (!asset) throw Error('当前平台请手动安装 ' + name)
  const url = 'https://github.com/' + repo + '/releases/download/' + release.version + '/' + asset
  const dest = local(dir, name),
    folder = path.dirname(dest)
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(folder).isDirectory()) throw Error('客户端目录异常')
  const work = fs.mkdtempSync(path.join(folder, 'install-'))
  const archive = path.join(work, asset)
  const tool = (key: string) =>
    windows
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', key + '.exe')
      : '/usr/bin/' + key
  try {
    await run(
      tool('curl'),
      [
        '--disable',
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        '--max-time',
        '120',
        '--max-filesize',
        '134217728',
        '--fail',
        '--silent',
        '--location',
        '--output',
        archive,
        url,
      ],
      { timeout: 125000 }
    )
    if (
      createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== release.files[asset]
    )
      throw Error('checksum')
    let file = archive
    if (!cloud || os === 'darwin') {
      await run(tool('tar'), ['-xf', archive, '-C', work], { timeout: 20000 })
      file = cloud
        ? path.join(work, name)
        : path.join(work, asset.replace(/\.(tar\.gz|zip)$/, ''), path.basename(dest))
    }
    if (!fs.lstatSync(file).isFile()) throw Error('missing binary')
    fs.chmodSync(file, 0o700)
    fs.renameSync(file, dest)
    return dest
  } catch {
    throw Error('客户端安装失败，请检查 curl、tar 和 GitHub 连接，或手动安装 ' + name)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
const api = { locate, install }
export type API = typeof api
module.exports = api
