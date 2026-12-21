const fs = require('node:fs/promises')
const { inspect, allowed, reject } = require('./access')
async function children(parent, budget) {
  if (!parent.dir) reject()
  const entries = []
  const dir = await fs.opendir(parent.file)
  for await (const entry of dir) {
    if (--budget.left < 0) reject(413)
    if (budget.cancelled?.()) reject(409)
    if (!allowed(entry.name) || entry.isSymbolicLink()) continue
    try {
      entries.push(await inspect(parent.root, [...parent.parts, entry.name], parent))
    } catch (e) {
      if (e.status !== 403 && !['ENOENT', 'EACCES', 'EPERM'].includes(e.code)) throw e
    }
  }
  return entries
}
async function list(parent, cancelled) {
  const entries = await children(parent, { left: 10000, cancelled })
  return entries.map(({ parts, dir, size, mtime }) => ({
    name: parts.at(-1),
    dir,
    size: dir ? 0 : size,
    mtime,
  }))
}
async function prepare(parent, names, cancelled) {
  if (
    !parent.dir ||
    !Array.isArray(names) ||
    !names.length ||
    names.length > 500 ||
    new Set(names).size !== names.length
  )
    reject(400)
  const items = [],
    budget = { left: 10000 - names.length, cancelled }
  async function add(item) {
    items.push({ ...item, relative: item.parts.slice(parent.parts.length).join('/') })
    if (item.dir) for (const sub of await children(item, budget)) await add(sub)
  }
  for (const name of names) await add(await inspect(parent.root, [...parent.parts, name], parent))
  const zip = names.length > 1 || items[0].dir
  const name = names.length === 1 ? names[0] + (zip ? '.zip' : '') : 'MiniDesk.zip'
  return { items, zip, name }
}
module.exports = { list, prepare }
