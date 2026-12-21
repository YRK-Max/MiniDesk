import type { Page, Download, FileChooser } from 'playwright-core'
type Options = {
  socket: { bufferedAmount: number }
  alive: () => boolean
  send: import('./messages.cts').Sender<'choose' | 'download' | 'saved' | 'chunk'>
  warn: (text: string) => void
  getPage: () => Page | null | undefined
}
type Transfer = {
  type: 'file' | 'save'
  id: unknown
  data?: unknown
  last?: unknown
  mime?: unknown
  name?: unknown
}
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path')
const MAX = 20 * 1024 * 1024
function createTransfers({ socket, alive, send, warn, getPage }: Options) {
  let chooser: { f: FileChooser; id: number; page: Page | null | undefined } | null = null,
    upload: { name: string; parts: Buffer[]; size: number } | null = null,
    download: { id: number; d: Download; filename?: string } | null = null,
    sequence = 0
  function pick(f: FileChooser) {
    chooser = { f, id: ++sequence, page: getPage() }
    upload = null
    send('choose', { id: sequence })
  }
  async function offer(d: Download) {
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
      download.filename = filename
      send('download', { id, name: d.suggestedFilename(), size: stat.size })
    } catch {
      if (alive()) warn('下载未完成')
    }
  }

  async function handle(m: Transfer, p: Page) {
    if (
      m.type === 'file' &&
      chooser &&
      chooser.id === m.id &&
      typeof m.data === 'string' &&
      chooser.page === p
    ) {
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
    } else if (m.type === 'save' && download && download.id === m.id && download.filename) {
      const { filename, d } = download
      download = null
      try {
        const stream = fs.createReadStream(filename, { highWaterMark: 49152 })
        for await (const chunk of stream) {
          if (!alive()) break
          send('chunk', { data: chunk.toString('base64') })
          while (alive() && socket.bufferedAmount > 524288)
            await new Promise((r) => setTimeout(r, 20))
        }
        send('saved', { name: d.suggestedFilename() })
      } finally {
        d.delete().catch(() => {})
      }
    }
  }

  function close() {
    download?.d.delete().catch(() => {})
    chooser = upload = download = null
  }
  return { pick, offer, handle, close }
}
const api = { createTransfers }
export type API = typeof api
module.exports = api
