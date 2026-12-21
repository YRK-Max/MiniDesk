const { openStore } = require('../src/security/store.cts')
const { initialize, readAccount } = require('../src/security/password.cts')
async function fixture(password, file) {
  const store = openStore(file)
  if (!readAccount(store.db)) await initialize(store.db, 'tester', password)
  return { store }
}
async function launchClient() {
  const executablePath = require('../src/config.cts').findTool('chrome')
  if (!executablePath) throw Error('Tests require Chrome or Chromium')
  return require('playwright-core').chromium.launch({ executablePath })
}
module.exports = { fixture, launchClient }
