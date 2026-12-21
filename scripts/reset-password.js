const { parseArgs } = require('node:util')
const { paths, load } = require('../src/config.cts')
const { credentials } = require('../src/security/password.cts')
const { openStore } = require('../src/security/store.cts')
const { run, newPassword } = require('./common')
run(async () => {
  const target = paths()
  load(target)
  const { values: v } = parseArgs({ options: { 'password-stdin': { type: 'boolean' } } })
  const { db, audit } = openStore(target.database)
  try {
    const account = credentials(db)
    console.log('重置本机账号 ' + account.username + '，所有会话将下线')
    const next = await newPassword(v['password-stdin'])
    await account.change(next)
    db.exec('DELETE FROM failures')
    audit('本机密码重置', { source: 'local', device: 'CLI' })
    console.log('密码已重置')
  } finally {
    db.close()
  }
})
