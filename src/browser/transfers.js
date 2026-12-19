const fs = require('node:fs'),
  path = require('node:path')
const MAX = 20 * 1024 * 1024
function createTransfers({ socket, alive, send, warn, getPage }) {
  let chooser,
    upload,
    download,
    sequence = 0
  function pick(f) {
    chooser = { f, id: ++sequence, page: getPage() }
    upload = null
    send('choose', { id: sequence })
  }
  async function offer(d) {
    const id = ++sequence
    if (download) download.d.delete().catch(() => {})
    download = { id, d }
    try {
      const filename = await d.path(),
        stat = await fs.promises.stat(filename)
      if (!alive() || download?.id !== id) return
      if (stat.size > MAX) {
        await d.delete()
        return warn('文件超过 20 MB，已取消传输')
      }
      Object.assign(download, { filename, size: stat.size })
      send('download', { id, name: d.suggestedFilename(), size: stat.size })
    } catch {
      if (alive()) warn('下载未完成')
    }
  }

  async function handle(m, p) {
    if (m.type === 'file' && chooser?.id === m.id && chooser.page === p) {
      if (!upload)
        upload = { name: path.basename(String(m.name)).slice(0, 180), parts: [], size: 0 }
      const buf = Buffer.from(m.data, 'base64')
      upload.size += buf.length
      if (upload.size > MAX) {
        upload = null
        chooser = null
        return warn('文件不能超过 20 MB')
      }
      upload.parts.push(buf)
      if (m.last) {
        const file = upload,
          f = chooser.f
        upload = null
        chooser = null
        await f.setFiles(
          {
            name: file.name,
            mimeType: String(m.mime || 'application/octet-stream'),
            buffer: Buffer.concat(file.parts),
          },
          { timeout: 8000 }
        )
        warn('已选择文件')
      }
    } else if (m.type === 'save' && download?.id === m.id && download.filename) {
      const item = download
      download = null
      try {
        const stream = fs.createReadStream(item.filename, { highWaterMark: 49152 })
        for await (const chunk of stream) {
          if (!alive()) break
          send('chunk', { data: chunk.toString('base64') })
          while (alive() && socket.bufferedAmount > 524288)
            await new Promise((r) => setTimeout(r, 20))
        }
        send('saved', { name: item.d.suggestedFilename() })
      } finally {
        item.d.delete().catch(() => {})
      }
    }
  }

  function close() {
    download?.d.delete().catch(() => {})
    chooser = upload = download = null
  }
  return { pick, offer, handle, close }
}
module.exports = { createTransfers }
