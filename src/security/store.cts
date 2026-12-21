const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { DatabaseSync }: typeof import('node:sqlite') = require('node:sqlite')

function openStore(file = ':memory:') {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.closeSync(fs.openSync(file, 'a', 0o600))
  }
  const db = new DatabaseSync(file)
  db.exec(`
 PRAGMA busy_timeout=3000;
 PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS account(
  id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, salt BLOB NOT NULL,
  digest BLOB NOT NULL, updated INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, at INTEGER, action TEXT, source TEXT, device TEXT);
 CREATE TABLE IF NOT EXISTS failures(source TEXT PRIMARY KEY, count INTEGER, last INTEGER, until INTEGER);
 `)
  function audit(action: string, { source, device }: { source: string; device: string }) {
    const now = Date.now()
    db.prepare('INSERT INTO events(at,action,source,device) VALUES(?,?,?,?)').run(
      now,
      action,
      source,
      device
    )
    db.prepare('DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events)-1000 OR at < ?').run(
      now - 30 * 86400000
    )
  }
  return { db, audit }
}
const api = { openStore }
export type API = typeof api
module.exports = api
