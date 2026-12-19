const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || 0)))
const wheelDelta = (n) => Math.max(-2400, Math.min(2400, Number(n) || 0))

function hostKey(key, platform = process.platform) {
  return platform === 'darwin' ? key : key.replace(/^Meta[+]/, 'Control+')
}
function createInput({ frames, capture, warn, send }) {
  let held = false
  function release(p) {
    if (held && p) p.mouse.up().catch(() => {})
    held = false
  }
  async function handle(m, p) {
    if (m.type === 'inputText' && typeof m.text === 'string') {
      await p.keyboard.insertText(m.text)
    } else if (m.type === 'press' && typeof m.key === 'string' && m.key.length <= 32) {
      await p.keyboard.press(hostKey(m.key))
    } else if (m.type === 'copy') {
      for (const frame of p.frames()) {
        const text = await frame
          .evaluate(() => {
            if (!document.hasFocus()) return ''
            const e = document.activeElement
            if (e?.type === 'password') return ''
            return (
              typeof e?.selectionStart === 'number'
                ? e.value.slice(e.selectionStart, e.selectionEnd)
                : String(getSelection())
            ).slice(0, 100000)
          })
          .catch(() => '')
        if (text) return send('copy', { text })
      }
      warn('请先选中要复制的文字')
    } else if (['down', 'move', 'up', 'wheel', 'menu'].includes(m.type)) {
      const { width, height } = p.viewportSize()
      const x = clamp(m.x * width, 0, width - 1),
        y = clamp(m.y * height, 0, height - 1)
      if (m.type === 'wheel') {
        frames.motion()
        await capture.wheel({
          type: 'mouseWheel',
          x,
          y,
          deltaX: wheelDelta(m.dx),
          deltaY: wheelDelta(m.dy),
        })
      } else if (m.type === 'menu') {
        const href = await p.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.href || '',
          [x, y]
        )
        send('link', { href: /^https?:/.test(href) ? href : '' })
      } else {
        await p.mouse.move(x, y)
        if (m.type === 'down') {
          held = true
          await p.mouse.down({ clickCount: clamp(m.count, 1, 3) })
        }
        if (m.type === 'up' && held) {
          held = false
          await p.mouse.up({ clickCount: clamp(m.count, 1, 3) })
        }
      }
    }
  }
  return { handle, release }
}
module.exports = { createInput, hostKey }
