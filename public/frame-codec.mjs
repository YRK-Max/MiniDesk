// Shared by the Node encoder and the browser. Big-endian serial + six uint16 fields.
export const HEADER_BYTES = 16
/** @typedef {{left:number,top:number,width:number,height:number}} Region */
/** @param {number} w @param {number} h @param {Region} area */
function check(w, h, area) {
  const { left, top, width, height } = area
  if (
    ![w, h, left, top, width, height].every((n) => Number.isInteger(n) && n >= 0 && n <= 65535) ||
    !width ||
    !height ||
    left + width > w ||
    top + height > h
  )
    throw new RangeError('Invalid frame bounds')
}
/** @param {number} id @param {number} w @param {number} h @param {Region} area */
export function encodeHeader(id, w, h, area) {
  check(w, h, area)
  const bytes = new Uint8Array(HEADER_BYTES)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, id)
  ;[w, h, area.left, area.top, area.width, area.height].forEach((n, i) =>
    view.setUint16(4 + i * 2, n)
  )
  return bytes
}
/** @param {ArrayBuffer} data */
export function decodeHeader(data) {
  if (data.byteLength <= HEADER_BYTES) throw new RangeError('Missing frame payload')
  const view = new DataView(data, 0, HEADER_BYTES)
  const [w, h, left, top, width, height] = Array.from({ length: 6 }, (_, i) =>
    view.getUint16(4 + 2 * i)
  )
  check(w, h, { left, top, width, height })
  return { id: view.getUint32(0), w, h, x: left, y: top, width, height }
}

// A zero canvas width distinguishes an ordered group from a legacy patch.
/** @param {Uint8Array[]} parts */
export function packFrame(parts) {
  if (parts.length === 1) return parts[0]
  if (parts.length < 2 || parts.length > 4) throw RangeError('Invalid patch count')
  const bytes = new Uint8Array(parts.reduce((sum, item) => sum + item.length + 4, 8))
  const view = new DataView(bytes.buffer)
  bytes.set(parts[0].subarray(0, 4))
  view.setUint16(6, parts.length)
  let at = 8
  for (const part of parts) {
    view.setUint32(at, part.length)
    bytes.set(part, at + 4)
    at += part.length + 4
  }
  return bytes
}
/** @param {ArrayBuffer} data */
export function unpackFrame(data) {
  const v = new DataView(data)
  if (v.getUint16(4) !== 0) return [data]
  const count = v.getUint16(6)
  if (count < 2 || count > 4) throw RangeError('Invalid patch count')
  const parts = []
  let at = 8,
    w = 0,
    h = 0
  for (let i = 0; i < count; i++) {
    const end = at + 4 + v.getUint32(at)
    if (end > data.byteLength) throw RangeError('Truncated patch')
    const part = data.slice(at + 4, end)
    const header = decodeHeader(part)
    if (header.id !== v.getUint32(0) || (i && (header.w !== w || header.h !== h)))
      throw RangeError('Inconsistent patch')
    w = header.w
    h = header.h
    parts.push(part)
    at = end
  }
  if (at !== data.byteLength) throw RangeError('Trailing frame data')
  return parts
}
