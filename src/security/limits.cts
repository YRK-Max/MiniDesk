type Failure = { count: number; last: number; until: number }
const DAY = 86400000
// Count failed verifications, never requests rejected during a cooldown.
function penalty(count: number) {
  if (count >= 20) return DAY
  if (count >= 10) return 30 * 60000
  if (count >= 6) return 5 * 60000
  return count >= 4 ? (count - 3) * 2000 : 0
}
function createLimits(db: import('node:sqlite').DatabaseSync) {
  let globalFailures = 0,
    last = 0,
    busy = false
  const bySource = db.prepare('SELECT * FROM failures WHERE source=?')
  function retry(source: string, now: number) {
    const record = bySource.get(source) as Failure | undefined
    const delay = globalFailures >= 4 ? Math.min(10000, 500 * (globalFailures - 3)) : 0
    return Math.max(0, (record?.until || 0) - now, last + delay - now, busy ? 1000 : 0)
  }
  function failed(source: string, now: number) {
    if (now - last > 60000) globalFailures = 0
    globalFailures++
    last = now
    const old = bySource.get(source) as Failure | undefined
    const count = (old && now - old.last < DAY ? old.count : 0) + 1
    // A tunnel without a verified forwarded address is shared by everyone.
    const until = now + (source === 'unknown' ? 0 : penalty(count))
    db.prepare('INSERT OR REPLACE INTO failures(source,count,last,until) VALUES(?,?,?,?)').run(
      source,
      count,
      now,
      until
    )
    db.prepare('DELETE FROM failures WHERE last<?').run(now - DAY)
    return until - now
  }
  function clear(source: string) {
    db.prepare('DELETE FROM failures WHERE source=?').run(source)
  }
  function success(source: string) {
    clear(source)
    globalFailures = 0
  }
  function blocked() {
    return db
      .prepare(
        'SELECT source,count,until FROM failures WHERE until>? ORDER BY until DESC LIMIT 100'
      )
      .all(Date.now())
  }
  return {
    retry,
    failed,
    success,
    clear,
    blocked,
    setBusy(value: boolean) {
      busy = value
    },
  }
}
function bucket(rate: number, burst: number) {
  let available = burst,
    at = Date.now()
  return (cost = 1) => {
    const now = Date.now()
    available = Math.min(burst, available + (Math.max(0, now - at) * rate) / 1000)
    at = now
    if (available < cost) return false
    available -= cost
    return true
  }
}
const api = { createLimits, penalty, bucket }
export type API = typeof api
module.exports = api
