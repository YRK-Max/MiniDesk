import type { Member } from './listing.cts'
const { Readable }: typeof import('node:stream') = require('node:stream')
const { ZipFile }: typeof import('yazl') = require('yazl')
const { openChecked }: import('./access.cts').API = require('./access.cts')
function archive(items: Member[]) {
  const zip = new ZipFile(),
    output = zip.outputStream
  if (!(output instanceof Readable)) throw Error('Invalid archive stream')
  let current: import('node:stream').Readable | undefined
  zip.on('error', (e) => output.destroy(e))
  output.once('close', () => current?.destroy())
  for (const item of items) {
    const meta = { mtime: new Date(item.mtime) }
    if (item.dir) {
      zip.addEmptyDirectory(item.relative, meta)
      continue
    }
    zip.addReadStreamLazy(
      item.relative,
      { ...meta, size: item.size, compressionLevel: 1 },
      (cb) => {
        if (output.destroyed) return
        openChecked(item)
          .then((handle) => {
            if (output.destroyed) return handle.close()
            current = handle.createReadStream()
            current.once('error', (e) => output.destroy(e))
            cb(null, current)
          })
          .catch((e) => output.destroy(e))
      }
    )
  }
  zip.end()
  return output
}
const api = { archive }
export type API = typeof api
module.exports = api
