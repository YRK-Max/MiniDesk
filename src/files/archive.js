const { ZipFile } = require('yazl')
const { openChecked } = require('./access')
function archive(items) {
  const zip = new ZipFile(),
    output = zip.outputStream
  let current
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
          .catch(cb)
      }
    )
  }
  zip.end()
  return output
}
module.exports = { archive }
