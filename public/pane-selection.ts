import type { Terminal } from '@xterm/xterm'
import type { PaneBounds } from '../src/tmux-scroll.cts'

// xterm selects a continuous range across the whole screen. Intersect that
// range with the pane under the initial pointer, even for a backwards drag.
export function bindPaneSelection(t: Terminal, host: HTMLElement, refresh: () => void) {
  const screen = host.querySelector<HTMLElement>('.xterm-screen')!
  let panes: PaneBounds[] = []
  let origin: { x: number; y: number } | undefined
  let pane: PaneBounds | undefined
  let column = false
  function clip() {
    const point = origin
    pane =
      point && panes.length > 1
        ? panes.find(
            (p) => point.x >= p.left && point.x < p.right && point.y >= p.top && point.y < p.bottom
          )
        : undefined
    if (!pane) {
      screen.style.removeProperty('--pane-clip')
      screen.classList.remove('paneSelection')
      return
    }
    const { left, right, top, bottom } = pane
    const inset = [top / t.rows, 1 - right / t.cols, 1 - bottom / t.rows, left / t.cols]
      .map((v) => v * 100 + '%')
      .join(' ')
    screen.style.setProperty('--pane-clip', 'inset(' + inset + ')')
    screen.classList.add('paneSelection')
  }
  function start(point: MouseEvent | Touch) {
    const rect = screen.getBoundingClientRect()
    origin = {
      x: Math.floor(((point.clientX - rect.left) * t.cols) / rect.width),
      y: Math.floor(((point.clientY - rect.top) * t.rows) / rect.height),
    }
    column = point instanceof MouseEvent && point.altKey && !/Mac/.test(navigator.platform)
    clip()
    refresh()
  }
  host.addEventListener(
    'mousedown',
    (e) => {
      if (e.button === 0) start(e)
    },
    true
  )
  host.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) start(e.touches[0])
    },
    { capture: true, passive: true }
  )
  t.onResize(() => {
    origin = undefined
    clip()
  })
  function text() {
    const range = t.getSelectionPosition()
    if (!pane || !range) return t.getSelection()
    const { start, end } = range
    const buffer = t.buffer.active
    const first = Math.max(start.y, buffer.viewportY + pane.top)
    const last = Math.min(end.y, buffer.viewportY + pane.bottom - 1)
    const lines: string[] = []
    for (let y = first; y <= last; y++) {
      const line = buffer.getLine(y)
      if (!line) continue
      let left = Math.max(
        pane.left,
        column ? Math.min(start.x, end.x) : y === start.y ? start.x : 0
      )
      const right = Math.min(
        pane.right,
        column ? Math.max(start.x, end.x) : y === end.y ? end.x : t.cols
      )
      if (left >= right) continue
      if (left > pane.left && line.getCell(left)?.getWidth() === 0) left--
      const part = line
        .translateToString(false, left, right)
        .replace(/\u00a0/g, ' ')
        .replace(/ +$/, '')
      if (line.isWrapped && pane.left === 0 && pane.right === t.cols && lines.length && !column)
        lines[lines.length - 1] += part
      else lines.push(part)
    }
    return lines.join(/Win/.test(navigator.platform) ? '\r\n' : '\n')
  }
  host.addEventListener(
    'copy',
    (e) => {
      if (!pane || !t.hasSelection() || !e.clipboardData) return
      e.preventDefault()
      e.stopImmediatePropagation()
      e.clipboardData.setData('text/plain', text())
    },
    true
  )
  return {
    text,
    update(next: PaneBounds[]) {
      panes = next
      if (!next.length) origin = undefined
      clip()
    },
  }
}
