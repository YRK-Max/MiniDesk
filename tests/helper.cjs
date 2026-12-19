const { openStore } = require('../src/security/store')
const { initialize, readAccount } = require('../src/security/password')
async function fixture(password, file) {
  const store = openStore(file)
  if (!readAccount(store.db)) await initialize(store.db, 'tester', password)
  return { store }
}
module.exports = { fixture }
