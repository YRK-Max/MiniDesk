import { decodeHeader, HEADER_BYTES, unpackFrame } from './frame-codec.mjs'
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
  const parts = unpackFrame(data)
  const patches = []
  try {
    for (const part of parts) {
      const header = decodeHeader(part)
      const img = await decodeFrame(
        new Blob([new Uint8Array(part, HEADER_BYTES)], { type: 'image/webp' })
      )
      patches.push({ header, img })
      if (!active()) return
    }
    const { id, w, h } = patches[0].header
    if (screenEl.width !== w || screenEl.height !== h) {
      screenEl.width = w
      screenEl.height = h
    }
    const context = screenEl.getContext('2d')
    if (!context) throw Error('Canvas unavailable')
    for (const {
      header: { x, y, width, height },
      img,
    } of patches)
      context.drawImage(img, x, y, width, height)
    return id
  } finally {
    for (const { img } of patches) if ('close' in img) img.close()
  }
}
