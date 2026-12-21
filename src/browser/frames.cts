import type { Metrics } from '../metrics.cts'
type FrameSocket = {
  readyState: number
  once(event: 'close', fn: () => void): void
  send(data: Buffer): void
  close(code: number): void
}
const sharp: typeof import('sharp') = require('sharp')
const {
  encodeHeader,
}: typeof import('../../public/frame-codec.mjs') = require('../../public/frame-codec.mjs')

// Compare aligned strips against the last delivered source, not the previous capture.
function rect(a: Buffer, b: Buffer | null, w: number, h: number) {
  if (!b || b.length !== a.length) return { left: 0, top: 0, width: w, height: h }
  let x1 = w,
    y1 = h,
    x2 = 0,
    y2 = 0
  const stride = w * 3
  for (let y = 0; y < h; y++) {
    const start = y * stride
    if (a.compare(b, start, start + stride, start, start + stride) === 0) continue
    y1 = Math.min(y1, y)
    y2 = y + 1
    for (let x = 0; x < w; x += 32) {
      const l = start + x * 3,
        r = start + Math.min(w, x + 32) * 3
      if (a.compare(b, l, r, l, r) !== 0) {
        x1 = Math.min(x1, x)
        break
      }
    }
    for (let x = w; x > 0; x -= 32) {
      const l = start + Math.max(0, x - 32) * 3,
        r = start + x * 3
      if (a.compare(b, l, r, l, r) !== 0) {
        x2 = Math.max(x2, x)
        break
      }
    }
  }
  return y2 ? { left: x1, top: y1, width: x2 - x1, height: y2 - y1 } : null
}
function stream(socket: FrameSocket, metrics: Metrics) {
  let newest: Buffer | null = null,
    latest: Buffer | null = null,
    base: Buffer | null = null
  let quiet: NodeJS.Timeout | undefined, timeout: NodeJS.Timeout | undefined
  let busy = false,
    waiting = false,
    serial = 0,
    stamp = 0,
    dirty = false
  let epoch = 0,
    lastMotion = 0,
    scale = 0.65,
    stopped = false
  const finish = () => {
    stopped = true
    clearTimeout(quiet)
    clearTimeout(timeout)
    base = latest = null
  }
  socket.once('close', finish)
  async function flush() {
    if (stopped || busy || waiting || !latest) return
    busy = true
    const src = latest,
      version = epoch
    latest = null
    try {
      const { data, info } = await sharp(src)
        .removeAlpha()
        .toColourspace('srgb')
        .raw()
        .toBuffer({ resolveWithObject: true })
      if (version !== epoch) return
      const { width: w, height: h } = info
      const still = Date.now() - lastMotion >= 420
      const area = rect(data, dirty && still ? null : base, w, h)
      if (!area) return
      const large = area.width * area.height > w * h * 0.28
      const fast = large && !still
      let out = sharp(data, { raw: { width: w, height: h, channels: 3 } }).extract(area)
      if (fast)
        out = out.resize({ width: Math.max(1, Math.round(area.width * scale)), kernel: 'linear' })
      const encoded = await out.webp({ quality: fast ? 48 : 83, effort: 0 }).toBuffer()
      if (version !== epoch || stopped || socket.readyState !== 1) return
      serial = (serial + 1) >>> 0
      const header = encodeHeader(serial, w, h, area)
      base = data
      if (fast) dirty = true
      if (still && large) dirty = false
      waiting = true
      stamp = performance.now()
      socket.send(Buffer.concat([header, encoded]))
      metrics.sent(header.length + encoded.length)
      timeout = setTimeout(() => {
        metrics.failure('timeout')
        socket.close(4002)
      }, 15000)
      if (dirty) {
        clearTimeout(quiet)
        quiet = setTimeout(() => {
          if (!stopped && dirty && newest === src && !latest) {
            latest = src
            flush()
          }
        }, 450)
      }
    } catch (e) {
      metrics.failure('encoding')
      console.error('Preview encode', e instanceof Error ? e.name : 'Unknown')
      socket.close(1011)
    } finally {
      busy = false
      if (!waiting && latest) setImmediate(flush)
    }
  }
  return {
    startupFailed() {
      metrics.failure('channel')
    },
    reset() {
      epoch++
      clearTimeout(quiet)
      newest = latest = base = null
      lastMotion = 0
      dirty = false
    },
    push(buf: Buffer) {
      if (stopped) return
      if (latest) metrics.skipped()
      newest = latest = buf
      flush()
    },
    motion() {
      lastMotion = Date.now()
    },
    ack(id: number) {
      if (!waiting || id !== serial) return
      const ms = performance.now() - stamp
      metrics.acknowledged(ms)
      scale = Math.min(0.85, Math.max(0.38, scale * (ms > 160 ? 0.85 : ms < 80 ? 1.06 : 1)))
      clearTimeout(timeout)
      waiting = false
      flush()
    },
  }
}
module.exports = { stream, rect }
