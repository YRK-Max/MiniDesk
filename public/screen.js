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

// The 16-byte big-endian header is written by src/browser/frames.js.
export async function drawFrame(screenEl, data, active) {
  const header = new DataView(data, 0, 16)
  const id = header.getUint32(0)
  const [w, h, x, y, width, height] = Array.from({ length: 6 }, (_, i) =>
    header.getUint16(4 + 2 * i)
  )
  const img = await decodeFrame(new Blob([new Uint8Array(data, 16)], { type: 'image/webp' }))
  if (!active()) {
    img.close?.()
    return
  }
  if (screenEl.width !== w || screenEl.height !== h) {
    screenEl.width = w
    screenEl.height = h
  }
  screenEl.getContext('2d').drawImage(img, x, y, width, height)
  img.close?.()

  return id
}
