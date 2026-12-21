import { decodeHeader, HEADER_BYTES } from './frame-codec.mjs'
/** @param {Blob} blob */
async function decodeFrame(blob) {
  try {
    return await createImageBitmap(blob)
  } catch {
    const img = new Image(),
      url = URL.createObjectURL(blob)
    try {
      img.src = url
      await img.decode()
      return img
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/** @param {HTMLCanvasElement} screenEl @param {ArrayBuffer} data @param {()=>boolean} active */
export async function drawFrame(screenEl, data, active) {
  const { id, w, h, x, y, width, height } = decodeHeader(data)
  const img = await decodeFrame(
    new Blob([new Uint8Array(data, HEADER_BYTES)], { type: 'image/webp' })
  )
  try {
    if (!active()) return
    if (screenEl.width !== w || screenEl.height !== h) {
      screenEl.width = w
      screenEl.height = h
    }
    const context = screenEl.getContext('2d')
    if (!context) throw Error('Canvas unavailable')
    context.drawImage(img, x, y, width, height)
    return id
  } finally {
    if ('close' in img) img.close()
  }
}
