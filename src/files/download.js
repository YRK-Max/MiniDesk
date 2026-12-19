const { pipeline } = require('node:stream/promises')
const { archive } = require('./archive')
const { openChecked, reject } = require('./access')

function range(header, size) {
  if (!header) return { start: 0, end: size - 1 }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) reject(416)
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start > end || start >= size) reject(416)
  return { start, end }
}
async function download(req, res, job) {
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
      span = range(partial && req.headers.range, size)
    } catch (e) {
      res.setHeader('Content-Range', 'bytes */' + size)
      throw e
    }
    const handle = await openChecked(item)
    if (res.destroyed) {
      await handle.close()
      return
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
  stream.on('data', (chunk) => {
    bytes += chunk.length
  })
  await pipeline(stream, res)
  return bytes
}
module.exports = { download, range }
