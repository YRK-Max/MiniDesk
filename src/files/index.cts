import type { DownloadJob } from './listing.cts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Session, API as AuthAPI } from '../auth.cts'
import type { Root } from './access.cts'
type Auth = Pick<ReturnType<AuthAPI['createAuth']>, 'get' | 'valid' | 'audit'>
const { randomBytes }: typeof import('node:crypto') = require('node:crypto')
const { body, respond }: import('../http.cts').API = require('../http.cts')
const { reject, fileError }: import('./access.cts').API = require('./access.cts')
const { scan }: import('./scan.cts').API = require('./scan.cts')
const { download }: import('./download.cts').API = require('./download.cts')
const { bucket }: import('../security/limits.cts').API = require('../security/limits.cts')

function createFiles(auth: Auth, roots: Root[]) {
  const active = new Map<ServerResponse, Session>()
  let stopping = false
  function revoke(session: Session) {
    for (const [res, s] of active) if (s === session) res.destroy()
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (stopping) return respond(res, 503)
    const session = auth.get(req)
    if (!session) return respond(res, 401)
    if (!session.filesEnabled) return respond(res, 403)
    const state = (session.files ??= { jobs: new Map<string, DownloadJob>(), limit: bucket(3, 12) })
    if (!state.limit()) return respond(res, 429)
    for (const [key, job] of state.jobs) if (job.until < Date.now()) state.jobs.delete(key)
    if ([...active.values()].filter((s) => s === session).length >= 3) return respond(res, 429)
    active.set(res, session)
    let transfer = false,
      bytes = 0,
      ok = false
    try {
      if (req.method === 'GET') {
        const id = (req.url ?? '').slice('/desk/download/'.length)
        const job = state.jobs.get(id)
        if (!job) return reject(404)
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
      if (
        !data ||
        typeof data.root !== 'number' ||
        !Number.isInteger(data.root) ||
        !roots[data.root]
      )
        return reject(400)
      if (req.url !== '/desk/files/list' && req.url !== '/desk/files/prepare') return reject(404)
      const result = await scan(
        {
          root: roots[data.root].path,
          parts: data.parts,
          prepare: req.url === '/desk/files/prepare',
          names: data.names,
        },
        res
      )
      if (!auth.valid(session) || res.destroyed) return
      if ('entries' in result) return respond(res, 200, result.entries)
      const { job } = result
      while (state.jobs.size >= 8) {
        const first = state.jobs.keys().next()
        if (first.done) break
        state.jobs.delete(first.value)
      }
      const id = randomBytes(24).toString('hex')
      state.jobs.set(id, { ...job, until: Date.now() + 15 * 60000 })
      respond(res, 200, { url: 'download/' + id, name: job.name })
    } catch (e) {
      if (res.destroyed) return
      if (res.headersSent) return res.destroy()
      const { status, code } = fileError(e)
      respond(
        res,
        status || { ENOENT: 404, EACCES: 403, EPERM: 403, ELOOP: 403, ENOTDIR: 404 }[code] || 500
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
const api = { createFiles }
export type API = typeof api
module.exports = api
