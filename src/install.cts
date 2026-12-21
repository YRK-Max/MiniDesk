import type { Paths, Config } from './config.cts'
const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { directory }: import('./config.cts').API = require('./config.cts')
const { openStore }: import('./security/store.cts').API = require('./security/store.cts')
const { initialize }: import('./security/password.cts').API = require('./security/password.cts')
async function install(target: Paths, c: Config, username: string, password: string) {
  directory(target)
  const temp = fs.mkdtempSync(path.join(target.dir, '.setup-'))
  const file = path.join(temp, 'config.json'),
    dbPath = path.join(temp, 'security.sqlite')
  try {
    const { db } = openStore(dbPath)
    try {
      await initialize(db, username, password)
    } finally {
      db.close()
    }
    fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 })
    // Exclusive creation protects existing credentials, even with concurrent setup.
    fs.linkSync(dbPath, target.database)
    try {
      fs.linkSync(file, target.file)
    } catch (err) {
      fs.unlinkSync(target.database)
      throw err
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
const api = { install }
export type API = typeof api
module.exports = api
