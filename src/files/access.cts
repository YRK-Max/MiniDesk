export type Entry = Awaited<ReturnType<typeof inspect>>
export type Root = import('../config.cts').Config['files']['roots'][number]
function fileError(error: unknown) {
  const code =
    error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : ''
  const status =
    error instanceof Error && 'status' in error && typeof error.status === 'number'
      ? error.status
      : undefined
  return { code, status }
}
const { isDiskRoot }: import('../platform.cts').API = require('../platform.cts')
const fs: typeof import('node:fs/promises') = require('node:fs/promises')
const { constants }: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')

function reject(status = 403): never {
  throw Object.assign(Error('File request rejected'), { status })
}
// Apply the same policy to direct requests, directory listings and ZIP members.
function allowed(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.isWellFormed() &&
    !(
      process.platform === 'win32' &&
      (/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?: *\.|$)/i.test(name) ||
        /[<>"|?*]/.test(name))
    ) &&
    !/^[.]|[\\/:\x00-\x1f\x7f]|[. ]$/.test(name) &&
    !/^(?:node_modules|MiniDesk|Library|id_(?:rsa|ed25519|ecdsa|dsa).*|key\.sha256|credentials.*|secrets?.*|cookies|login data|local state|.*\.(?:key|pem|p8|p12|pfx|ppk|kdbx|keychain-db|sqlite3?|db|env|photoslibrary)(?:-wal|-shm|-journal)?)$/i.test(
      name.normalize('NFKC')
    )
  )
}
async function inspect(root: string, parts: unknown) {
  if (
    !root ||
    isDiskRoot(root) ||
    !Array.isArray(parts) ||
    parts.length > 64 ||
    !parts.every(allowed)
  )
    reject()
  let file = root
  let stat = await fs.lstat(file)
  if (!stat.isDirectory()) reject()
  for (const name of parts) {
    file = path.join(file, name)
    stat = await fs.lstat(file)
    if (process.platform === 'win32' && (await fs.realpath(file)) !== file) reject()
    if (!stat.isDirectory() && !(stat.isFile() && stat.nlink === 1)) reject()
  }
  return {
    root,
    parts,
    file,
    dir: stat.isDirectory(),
    size: stat.size,
    mtime: stat.mtimeMs,
    dev: stat.dev,
    ino: stat.ino,
  }
}
async function openChecked(item: Entry) {
  const handle = await fs.open(
    item.file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  try {
    const stat = await handle.stat()
    const current = await inspect(item.root, item.parts)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.ino !== item.ino ||
      stat.dev !== item.dev ||
      stat.size !== item.size ||
      stat.mtimeMs !== item.mtime ||
      current.ino !== stat.ino ||
      current.dev !== stat.dev
    )
      reject(409)
    return handle
  } catch (err) {
    await handle.close()
    throw err
  }
}
// Check access from the service account without listing file names.
async function checkRoots(roots: Root[]) {
  let available = 0
  for (const { path: root, name } of roots) {
    try {
      await inspect(root, [])
      const dir = await fs.opendir(root)
      await dir.close()
      available++
    } catch (e) {
      const { code, status } = fileError(e)
      console.error('MiniDesk file root unavailable', name, code || status)
    }
  }
  console.error('MiniDesk file roots ready', available, '/', roots.length)
}
const api = { allowed, inspect, openChecked, reject, checkRoots, fileError }
export type API = typeof api
module.exports = api
