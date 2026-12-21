import type { Terminal } from '@xterm/xterm'
import { $ } from './shared.js'

export function gestures(
  t: Terminal,
  manage: (action: string, data?: object) => void,
  note: (text: string) => void,
  selectedText: () => string
) {
  const el = $('terminalViewport')
  let hold: ReturnType<typeof setTimeout> | undefined
  let anchor: number | undefined
  function cell(touch: Touch) {
    const box = el.querySelector('.xterm-screen')!.getBoundingClientRect()
    const x = Math.max(
      0,
      Math.min(t.cols - 1, Math.floor(((touch.clientX - box.left) * t.cols) / box.width))
    )
    const y = Math.max(
      0,
      Math.min(t.rows - 1, Math.floor(((touch.clientY - box.top) * t.rows) / box.height))
    )
    return { x, y, offset: y * t.cols + x }
  }
  function select(end: number) {
    if (anchor === undefined) return
    const first = Math.min(anchor, end)
    t.select(
      first % t.cols,
      t.buffer.active.viewportY + Math.floor(first / t.cols),
      Math.abs(anchor - end) + 1
    )
  }
  async function copy() {
    try {
      const text = selectedText()
      if (!text) return
      await navigator.clipboard.writeText(text)
      note('已复制')
    } catch {
      note('无法复制，请允许浏览器使用剪贴板')
    }
  }
  el.oncontextmenu = (e) => e.preventDefault()
  let start: Touch | undefined,
    second: Touch | undefined,
    lastY = 0,
    moved = false
  let lastTap = 0,
    lastX = 0,
    tapY = 0
  el.addEventListener(
    'touchstart',
    (e) => {
      clearTimeout(hold)
      anchor = undefined
      start = e.touches[0]
      second = e.touches[1]
      if (!second)
        hold = setTimeout(() => {
          if (!start) return
          anchor = cell(start).offset
          select(anchor)
        }, 480)
      lastY = start.clientY
      moved = false
      e.stopPropagation()
    },
    { capture: true, passive: true }
  )
  el.addEventListener(
    'touchmove',
    (e) => {
      if (!start) return
      e.stopPropagation()
      const finger = e.touches[0]
      const dy = lastY - finger.clientY
      if (!moved && Math.hypot(finger.clientX - start.clientX, finger.clientY - start.clientY) < 7)
        return
      clearTimeout(hold)
      moved = true
      if (anchor !== undefined) {
        e.preventDefault()
        select(cell(finger).offset)
        return
      }
      if (second || e.touches.length !== 1) return
      e.preventDefault()
      lastY = finger.clientY
      t.element?.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: finger.clientX,
          clientY: finger.clientY,
          deltaY: dy,
        })
      )
    },
    { capture: true, passive: false }
  )
  el.addEventListener(
    'touchend',
    (e) => {
      e.stopPropagation()
      if (!start) return
      e.preventDefault()
      clearTimeout(hold)
      if (anchor !== undefined) {
        anchor = undefined
        start = undefined
        void copy()
        return
      }
      const first = start
      start = undefined
      const end = e.changedTouches[0]
      if (second) {
        const dx = end.clientX - (end.identifier === second.identifier ? second : first).clientX
        const other = e.touches[0] ?? e.changedTouches[1]
        const otherDx = other
          ? other.clientX - (other.identifier === second.identifier ? second : first).clientX
          : 0
        if (
          Math.abs(dx) > 60 &&
          dx * otherDx > 2400 &&
          Math.abs(end.clientY - (end.identifier === second.identifier ? second : first).clientY) <
            Math.abs(dx)
        )
          manage(dx < 0 ? 'next' : 'previous')
        return
      }
      if (moved) return
      if (t.hasSelection()) {
        t.clearSelection()
        return
      }
      const { x, y } = cell(end)
      const now = performance.now()
      const double =
        lastTap > 0 &&
        now - lastTap < 320 &&
        Math.hypot(end.clientX - lastX, end.clientY - tapY) < 24
      lastTap = double ? 0 : now
      lastX = end.clientX
      tapY = end.clientY
      if (!double) t.focus()
      manage(double ? 'doubleTap' : 'tap', { x, y })
    },
    { capture: true, passive: false }
  )
  el.addEventListener(
    'touchcancel',
    () => {
      clearTimeout(hold)
      anchor = undefined
      start = undefined
    },
    { capture: true }
  )
}
