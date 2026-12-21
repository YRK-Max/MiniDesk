import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Job } from './listing.cts'
const { pipeline }: typeof import('node:stream/promises') = require('node:stream/promises')
const { archive }: import('./archive.cts').API = require('./archive.cts')
const { openChecked, reject }: import('./access.cts').API = require('./access.cts')

function range(header: string | undefined, size: number) {
  if (!header) return { start: 0, end: size - 1 }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return reject(416)
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start > end || start >= size) return reject(416)
  return { start, end }
}
async function download(req: IncomingMessage, res: ServerResponse, job: Job) {
  const { items, zip, name } = job
  let stream,
    bytes = 0
  if (zip) {
    stream = archive(items)
  } else {
    const item = items[0],
      size = item.size
    const etag = '"' + [item.dev, item.ino, size, item.mtime].join('-') + '"'
    const partial =
      req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === etag)
    let span
    try {
      span = range(partial ? req.headers.range : undefined, size)
    } catch (e) {
      res.setHeader('Content-Range', 'bytes */' + size)
      throw e
    }
    const handle = await openChecked(item)
    if (res.destroyed) {
      await handle.close()
      return 0
    }
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('ETag', etag)
    res.setHeader('Content-Length', span.end - span.start + 1)
    if (partial) {
      res.statusCode = 206
      res.setHeader('Content-Range', 'bytes ' + span.start + '-' + span.end + '/' + size)
    }
    stream = handle.createReadStream(size ? span : {})
  }
  res.setHeader('Content-Type', zip ? 'application/zip' : 'application/octet-stream')
  res.setHeader(
    'Content-Disposition',
    "attachment; filename*=UTF-8''" +
      encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))
  )
  res.setHeader('X-Accel-Buffering', 'no')
  stream.on('data', (chunk: Buffer) => {
    bytes += chunk.length
  })
  await pipeline(stream, res)
  return bytes
}
const api = { download, range }
export type API = typeof api
module.exports = api
