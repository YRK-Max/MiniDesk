import type { Entry } from './access.cts'
type Cancelled = () => boolean
export type Member = Entry & { relative: string }
export type DownloadJob = Job & { until: number }
export type Job = Awaited<ReturnType<typeof prepare>>
const fs: typeof import('node:fs/promises') = require('node:fs/promises')
const { inspect, allowed, reject, fileError }: import('./access.cts').API = require('./access.cts')
async function children(parent: Entry, budget: { left: number; cancelled?: Cancelled }) {
  if (!parent.dir) return reject()
  const entries = []
  const dir = await fs.opendir(parent.file)
  for await (const entry of dir) {
    if (--budget.left < 0) return reject(413)
    if (budget.cancelled?.()) return reject(409)
    if (!allowed(entry.name) || entry.isSymbolicLink()) continue
    try {
      entries.push(await inspect(parent.root, [...parent.parts, entry.name]))
    } catch (e) {
      const { status, code } = fileError(e)
      if (status !== 403 && !['ENOENT', 'EACCES', 'EPERM'].includes(code)) throw e
    }
  }
  return entries
}
async function list(parent: Entry, cancelled?: Cancelled) {
  const entries = await children(parent, { left: 10000, cancelled })
  return entries.map(({ parts, dir, size, mtime }) => ({
    name: parts[parts.length - 1],
    dir,
    size: dir ? 0 : size,
    mtime,
  }))
}
async function prepare(parent: Entry, names: unknown, cancelled?: Cancelled) {
  if (
    !parent.dir ||
    !Array.isArray(names) ||
    !names.length ||
    names.length > 500 ||
    new Set(names).size !== names.length
  )
    return reject(400)
  if (!names.every(allowed)) return reject()
  const items: Member[] = [],
    budget = { left: 10000 - names.length, cancelled }
  async function add(item: Entry): Promise<void> {
    items.push({ ...item, relative: item.parts.slice(parent.parts.length).join('/') })
    if (item.dir) for (const sub of await children(item, budget)) await add(sub)
  }
  for (const name of names) await add(await inspect(parent.root, [...parent.parts, name]))
  const zip = names.length > 1 || items[0].dir
  const name = names.length === 1 ? names[0] + (zip ? '.zip' : '') : 'MiniDesk.zip'
  return { items, zip, name }
}
export type ListedFile = Awaited<ReturnType<typeof list>>[number]
const api = { list, prepare }
export type API = typeof api
module.exports = api
