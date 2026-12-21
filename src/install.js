const fs = require('node:fs')
const path = require('node:path')
const { directory } = require('./config')
const { openStore } = require('./security/store.cts')
const { initialize } = require('./security/password.cts')
async function install(target, c, username, password) {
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
module.exports = { install }
