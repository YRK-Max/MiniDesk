import type { ServerResponse } from 'node:http'
import type { Job, ListedFile } from './listing.cts'
const { fork }: typeof import('node:child_process') = require('node:child_process')
const { inspect, fileError, reject }: import('./access.cts').API = require('./access.cts')
const { list, prepare }: import('./listing.cts').API = require('./listing.cts')
const { log }: import('../log.cts').API = require('../log.cts')

type Query = { root: string; parts: unknown; prepare: boolean; names?: unknown }
type Result = { entries: ListedFile[] } | { job: Job }
type Failure = { code: string; status?: number }

if (require.main === module && process.send) {
  process.once('message', async (query: Query) => {
    let result: Result | Failure
    try {
      const parent = await inspect(query.root, query.parts)
      result = query.prepare
        ? { job: await prepare(parent, query.names) }
        : { entries: await list(parent) }
    } catch (error) {
      result = fileError(error)
    }
    process.send!(result, () => process.disconnect())
  })
}

// macOS can suspend opendir until someone answers a privacy prompt.
// Worker threads share libuv's filesystem pool, so use a separate process.
let running = 0
async function scan(query: Query, res: ServerResponse, timeout = 12000): Promise<Result> {
  if (running >= 3) reject(429)
  if (res.destroyed) reject(409)
  const child = fork(__filename, [], { stdio: 'ignore', execArgv: [] })
  running++
  child.once('close', () => running--)
  return new Promise((resolve, fail) => {
    let done = false
    function finish(result: Result | Failure) {
      if (done) return
      done = true
      clearTimeout(timer)
      res.off('close', cancel)
      if ('code' in result) {
        child.kill('SIGKILL')
        fail(Object.assign(Error('Directory scan failed'), result))
      } else resolve(result)
    }
    const cancel = () => finish({ code: 'ECANCELED', status: 409 })
    const timer = setTimeout(() => {
      log.failure('files.scan_timeout')
      finish({ code: 'ETIMEDOUT', status: 504 })
    }, timeout)
    res.once('close', cancel)
    child.once('message', finish)
    child.once('error', (error) => finish(fileError(error)))
    child.once('exit', () => finish({ code: 'EIO' }))
    child.send(query, (error) => {
      if (error) finish(fileError(error))
    })
  })
}
const api = { scan }
export type API = typeof api
module.exports = api
