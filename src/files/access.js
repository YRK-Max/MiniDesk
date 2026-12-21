const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const path = require('node:path')

function reject(status = 403) {
  throw Object.assign(Error('File request rejected'), { status })
}
// Apply the same policy to direct requests, directory listings and ZIP members.
function allowed(name) {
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
// Compare directory identities as well as names, including aliases on case-insensitive volumes.
async function diskExclusions(dataDir) {
  const config = require('../config')
  const dirs = [config.root]
  if (dataDir) dirs.push(dataDir)
  return Promise.all(
    dirs.map(async (dir) => {
      const stat = await fs.stat(dir)
      return { dev: stat.dev, ino: stat.ino }
    })
  )
}
async function inspect(root, parts, { exclusions, dataDir } = {}) {
  if (!root || !Array.isArray(parts) || parts.length > 64 || !parts.every(allowed)) reject()
  if (root === path.parse(root).root) {
    if (root === '/' && ['proc', 'sys', 'dev'].includes(parts[0])) reject()
    exclusions ??= await diskExclusions(dataDir)
  }
  let file = root
  let stat = await fs.lstat(file)
  if (!stat.isDirectory()) reject()
  for (const name of parts) {
    file = path.join(file, name)
    stat = await fs.lstat(file)
    if (exclusions?.some((dir) => dir.dev === stat.dev && dir.ino === stat.ino)) reject()
    if (process.platform === 'win32' && (await fs.realpath(file)) !== file) reject()
    if (!stat.isDirectory() && !(stat.isFile() && stat.nlink === 1)) reject()
  }
  return {
    root,
    exclusions,
    parts,
    file,
    dir: stat.isDirectory(),
    size: stat.size,
    mtime: stat.mtimeMs,
    dev: stat.dev,
    ino: stat.ino,
  }
}
async function openChecked(item) {
  const handle = await fs.open(
    item.file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  try {
    const stat = await handle.stat()
    const current = await inspect(item.root, item.parts, item)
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
async function checkRoots(roots) {
  let available = 0
  for (const { path: root, name } of roots) {
    try {
      await inspect(root, [])
      const dir = await fs.opendir(root)
      await dir.close()
      available++
    } catch (e) {
      console.error('MiniDesk file root unavailable', name, e.code || e.status)
    }
  }
  console.error('MiniDesk file roots ready', available, '/', roots.length)
}
module.exports = { allowed, inspect, openChecked, reject, checkRoots }
