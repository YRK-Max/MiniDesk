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
