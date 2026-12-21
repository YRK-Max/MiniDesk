const { randomBytes } = require('node:crypto')
const { body, respond } = require('../http')
const { inspect, reject } = require('./access')
const { list, prepare } = require('./listing')
const { download } = require('./download')
const { bucket } = require('../security/limits')

function createFiles(auth, roots, dataDir) {
  const active = new Map()
  let stopping = false
  function revoke(session) {
    for (const [res, s] of active) if (s === session) res.destroy()
  }
  async function handle(req, res) {
    if (stopping) return respond(res, 503)
    const session = auth.get(req)
    if (!session) return respond(res, 401)
    if (!session.filesEnabled) return respond(res, 403)
    const state = (session.files ??= { jobs: new Map(), limit: bucket(3, 12) })
    if (!state.limit()) return respond(res, 429)
    for (const [key, job] of state.jobs) if (job.until < Date.now()) state.jobs.delete(key)
    if ([...active.values()].filter((s) => s === session).length >= 3) return respond(res, 429)
    active.set(res, session)
    let transfer = false,
      bytes = 0,
      ok = false
    try {
      if (req.method === 'GET') {
        const id = req.url.slice('/desk/download/'.length)
        const job = state.jobs.get(id)
        if (!job) reject(404)
        transfer = true
        if (job.zip) state.jobs.delete(id)
        bytes = await download(req, res, job)
        ok = res.writableFinished
        return
      }
      if (req.url === '/desk/files/roots')
        return respond(
          res,
          200,
          roots.map((r) => r.name)
        )
      const data = await body(req, 65536)
      if (!data || !Number.isInteger(data.root) || !roots[data.root]) reject(400)
      const parent = await inspect(roots[data.root].path, data.parts, { dataDir })
      if (req.url === '/desk/files/list')
        return respond(res, 200, await list(parent, () => res.destroyed))
      if (req.url !== '/desk/files/prepare') reject(404)
      const job = await prepare(parent, data.names, () => res.destroyed)
      if (!auth.valid(session) || res.destroyed) return
      while (state.jobs.size >= 8) state.jobs.delete(state.jobs.keys().next().value)
      const id = randomBytes(24).toString('hex')
      state.jobs.set(id, { ...job, until: Date.now() + 15 * 60000 })
      respond(res, 200, { url: 'download/' + id, name: job.name })
    } catch (e) {
      if (res.destroyed) return
      if (res.headersSent) return res.destroy()
      respond(
        res,
        e.status ||
          { ENOENT: 404, EACCES: 403, EPERM: 403, ELOOP: 403, ENOTDIR: 404 }[e.code] ||
          500
      )
    } finally {
      active.delete(res)
      if (transfer && !stopping)
        auth.audit(ok ? '文件下载完成 · ' + bytes + ' 字节' : '文件下载中断或失败', session)
    }
  }
  return {
    handle,
    revoke,
    stop() {
      stopping = true
      for (const res of active.keys()) res.destroy()
    },
  }
}
module.exports = { createFiles }
