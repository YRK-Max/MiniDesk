import type { Quality } from './quality.cts'
export type Job = {
  src: Uint8Array
  epoch: number
  serial: number
  motion: boolean
  restore: boolean
  profile: Quality
}
export type Result = { packet: Uint8Array | null; dirty: boolean }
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

function createEncoder(now = () => performance.now()) {
  let lastScaled = -Infinity
  let base: Buffer | null = null,
    epoch = -1,
    width = 0,
    height = 0,
    dirty = false
  return async function encode({
    src,
    epoch: version,
    serial,
    motion,
    restore,
    profile,
  }: Job): Promise<Result> {
    const { data, info } = await sharp(src)
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width: w, height: h } = info
    if (version !== epoch || w !== width || h !== height) {
      epoch = version
      width = w
      height = h
      base = null
      dirty = false
    }
    let area = rect(data, dirty && restore ? null : base, w, h)
    const fast = !!area && motion && !restore && area.width * area.height > w * h * 0.28
    // A blinking caret or duplicate Chrome frames may prevent the quiet timer firing.
    if (dirty && !fast && now() - lastScaled >= 450) area = { left: 0, top: 0, width: w, height: h }
    if (!area) return { packet: null, dirty }
    let out = sharp(data, { raw: { width: w, height: h, channels: 3 } }).extract(area)
    if (fast)
      out = out.resize({
        width: Math.max(1, Math.round(area.width * profile.scale)),
        kernel: 'linear',
      })
    const encoded = await out.webp({ quality: fast ? profile.quality : 83, effort: 0 }).toBuffer()
    const header = encodeHeader(serial, w, h, area)
    const packet = new Uint8Array(header.length + encoded.length)
    packet.set(header)
    packet.set(encoded, header.length)
    base = data
    if (fast) {
      dirty = true
      lastScaled = now()
    } else if (area.width === w && area.height === h) dirty = false
    return { packet, dirty }
  }
}
export type API = { createEncoder: typeof createEncoder }
module.exports = { createEncoder, rect }
