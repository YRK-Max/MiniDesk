import type { DatabaseSync } from 'node:sqlite'
type Account = { username: string; salt: Uint8Array; digest: Uint8Array; updated: number }
const crypto: typeof import('node:crypto') = require('node:crypto')
const { promisify }: typeof import('node:util') = require('node:util')
const derive = promisify(crypto.argon2)
const digest = (password: string, salt: Uint8Array) =>
  derive('argon2id', {
    message: Buffer.from(password),
    nonce: salt,
    parallelism: 1,
    tagLength: 32,
    memory: 65536,
    passes: 3,
  })
const {
  validPassword,
  passwordHint,
}: typeof import('../../public/password-policy.mjs') = require('../../public/password-policy.mjs')
function readAccount(db: DatabaseSync) {
  return db.prepare('SELECT * FROM account WHERE id=1').get() as Account | undefined
}
async function initialize(db: DatabaseSync, username: string, password: string) {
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
function credentials(db: DatabaseSync) {
  const stored = readAccount(db)
  if (!stored) throw Error('账号未初始化，请检查数据目录')
  const account = stored
  function current() {
    return readAccount(db)?.updated === account.updated
  }
  async function verify(name: string, password: string) {
    const hash = await digest(password, account.salt)
    return crypto.timingSafeEqual(hash, account.digest) && name === account.username && current()
  }
  async function change(password: string) {
    if (!validPassword(password)) throw Error(passwordHint)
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
const api = { credentials, initialize, readAccount, validPassword, passwordHint }
export type API = typeof api
module.exports = api
