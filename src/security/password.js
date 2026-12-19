const crypto = require('node:crypto')
const { promisify } = require('node:util')
const derive = promisify(crypto.argon2)
const digest = (password, salt) =>
  derive('argon2id', {
    message: Buffer.from(password),
    nonce: salt,
    parallelism: 1,
    tagLength: 32,
    memory: 65536,
    passes: 3,
  })
function validPassword(value) {
  return (
    typeof value === 'string' && value.length >= 15 && value.length <= 128 && value === value.trim()
  )
}
function readAccount(db) {
  return db.prepare('SELECT * FROM account WHERE id=1').get()
}
async function initialize(db, username, password) {
  if (!/^[a-zA-Z0-9_.-]{1,48}$/.test(username) || !validPassword(password))
    throw Error('用户名或密码格式不正确')
  const salt = crypto.randomBytes(16)
  const hash = await digest(password, salt)
  db.prepare('INSERT INTO account(id,username,salt,digest,updated) VALUES(1,?,?,?,?)').run(
    username,
    salt,
    hash,
    Date.now()
  )
}
function credentials(db) {
  const account = readAccount(db)
  if (!account) throw Error('账号未初始化，请检查数据目录')
  function current() {
    return readAccount(db)?.updated === account.updated
  }
  async function verify(name, password) {
    const hash = await digest(password, account.salt)
    return crypto.timingSafeEqual(hash, account.digest) && name === account.username && current()
  }
  async function change(password) {
    if (!validPassword(password)) throw Error('新密码必须为 15–128 个字符，首尾不能包含空格')
    const salt = crypto.randomBytes(16),
      hash = await digest(password, salt)
    const updated = Math.max(Date.now(), account.updated + 1)
    const result = db
      .prepare('UPDATE account SET salt=?,digest=?,updated=? WHERE id=1 AND updated=?')
      .run(salt, hash, updated, account.updated)
    if (!result.changes) throw Error('凭据已更改，请重试')
    Object.assign(account, { salt, digest: hash, updated })
  }
  return { username: account.username, verify, change, current }
}
module.exports = { credentials, initialize, readAccount, validPassword }
