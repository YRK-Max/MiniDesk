import type { Terminal } from '@xterm/xterm'
import type { Scroll, PaneState } from '../src/tmux-scroll.cts'
import type { Timer } from './shared.js'
type Drag = { id: number; position: number; pane: string; app: boolean; grab: number }
import { bindPaneSelection } from './pane-selection.js'
import { $ } from './shared.js'

export function bindHistory(
  t: Terminal,
  host: HTMLElement,
  send: (data: Omit<Scroll, 'type'>) => void
) {
  const selection = bindPaneSelection(t, host, () => send({}))
  const rail = $('historyRail'),
    thumb = $('historyThumb')
  let state: PaneState | null = null,
    drag: Drag | null = null,
    timer: Timer | undefined,
    repeat: Timer | undefined,
    seekTimer: Timer | undefined
  function refresh() {
    clearTimeout(timer)
    timer = setTimeout(() => send({}), 160)
  }
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  function render() {
    if (!state) return
    const app = drag ? drag.app : state.app
    const ratio = state.rows / (state.rows + state.history)
    const height = Math.min(rail.clientHeight, app ? 40 : Math.max(28, rail.clientHeight * ratio))
    const position = drag?.position ?? (app ? 0.5 : 1 - state.offset / (state.history || 1))
    thumb.style.height = height + 'px'
    thumb.style.transform =
      'translateY(' + Math.round((rail.clientHeight - height) * position) + 'px)'
    rail.setAttribute('aria-valuenow', String(Math.round(position * 100)))
    rail.title = app
      ? '上下拖动加速滚动应用，松开停止。按住 Alt 拖动可查看 tmux 历史。'
      : state.history
        ? '拖动查看当前窗格历史，拖到底部返回实时输出'
        : '当前窗格暂无历史'
    rail.classList.toggle('appScroll', app)
  }
  function update(value: PaneState) {
    state = value
    selection.update(value.panes)
    rail.hidden = false
    if (drag && (drag.pane !== state.pane || (drag.app && !state.app))) finish()
    render()
  }
  // Full-screen mouse applications own their scrollback and expose no absolute length.
  // Feed wheel events through xterm at the active pane, never send arrow keys to the shell.
  function wheel() {
    if (!drag?.app || !state?.app || t.modes.mouseTrackingMode === 'none') return
    if (document.hidden) return finish()
    const distance = drag.position * 2 - 1
    const rect = host.querySelector('.xterm-screen')?.getBoundingClientRect()
    if (!rect || !t.element) return
    for (let i = 0; i < Math.round(Math.abs(distance) * 5); i++)
      t.element.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaMode: 1,
          deltaY: Math.sign(distance),
          clientX: rect.left + (state.x * rect.width) / t.cols,
          clientY: rect.top + (state.y * rect.height) / t.rows,
        })
      )
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return
    const travel = rail.clientHeight - thumb.offsetHeight
    drag.position = clamp(
      (e.clientY - rail.getBoundingClientRect().top - drag.grab) / Math.max(1, travel)
    )
    if (!drag.app && !seekTimer)
      seekTimer = setTimeout(() => {
        seekTimer = undefined
        if (drag && !drag.app) send({ pane: drag.pane, fraction: drag.position })
      }, 50)
    render()
  }
  rail.onpointerdown = (e) => {
    if (!state || drag || e.button !== 0) return
    e.preventDefault()
    rail.setPointerCapture(e.pointerId)
    drag = {
      id: e.pointerId,
      position: 0,
      pane: state.pane,
      app: state.app && !e.altKey,
      grab:
        e.target === thumb ? e.clientY - thumb.getBoundingClientRect().top : thumb.offsetHeight / 2,
    }
    rail.classList.add('dragging')
    move(e)
    if (drag.app) {
      wheel()
      repeat = setInterval(wheel, 70)
    }
  }
  function finish() {
    if (!drag) return
    clearInterval(repeat)
    clearTimeout(seekTimer)
    seekTimer = undefined
    if (!drag.app && state?.pane === drag.pane) send({ pane: drag.pane, fraction: drag.position })
    drag = null
    rail.classList.remove('dragging')
    render()
    refresh()
    t.focus()
  }
  rail.onpointermove = move
  rail.onlostpointercapture = finish
  rail.onpointercancel = finish
  rail.onpointerup = finish
  window.addEventListener('blur', finish)
  function scrollLines(amount: number) {
    if (!state || !state.history) return
    state.offset = Math.min(state.history, Math.max(0, state.offset + amount))
    send({ pane: state.pane, fraction: 1 - state.offset / state.history })
    render()
  }
  function step(key: string) {
    if (!state || state.app || !state.history) return false
    const amounts: Record<string, number> = {
      ArrowUp: 1,
      ArrowDown: -1,
      PageUp: state.rows - 1,
      PageDown: 1 - state.rows,
      Home: state.history,
      End: -state.history,
    }
    const amount = amounts[key]
    if (!Number.isFinite(amount)) return false
    scrollLines(amount)
    return true
  }
  rail.onkeydown = (e) => {
    if (step(e.key)) e.preventDefault()
  }
  rail.onpointerenter = () => send({})
  // Preserve application mouse reporting. Accumulate high precision trackpad
  // deltas and issue a single seek per animation frame for shell history.
  let pending = 0,
    scheduled = 0,
    activePane: string | undefined
  host.addEventListener(
    'wheel',
    (e) => {
      refresh()
      if (
        !state?.history ||
        state.app ||
        state.alternate ||
        drag ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.metaKey ||
        !e.deltaY
      )
        return
      if (state.mode && state.mode !== 'copy-mode') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (activePane !== state.pane) {
        activePane = state.pane
        pending = 0
      }
      const unit =
        e.deltaMode === 1
          ? 1
          : e.deltaMode === 2
            ? state.rows
            : 1 / Math.max(1, host.clientHeight / t.rows)
      pending -= e.deltaY * unit
      if (!scheduled)
        scheduled = requestAnimationFrame(() => {
          scheduled = 0
          if (!state || activePane !== state.pane || state.app || state.alternate || drag) {
            pending = 0
            return
          }
          const lines = Math.trunc(pending)
          pending -= lines
          if (lines && state.history) scrollLines(lines)
        })
    },
    { passive: false, capture: true }
  )
  t.onResize(refresh)
  t.onKey(refresh)
  host.addEventListener('mouseup', refresh)
  new ResizeObserver(render).observe(rail)
  function reset() {
    cancelAnimationFrame(scheduled)
    scheduled = pending = 0
    state = null
    selection.update([])
    drag = null
    clearInterval(repeat)
    clearTimeout(timer)
    clearTimeout(seekTimer)
    seekTimer = undefined
    rail.hidden = true
    rail.classList.remove('dragging')
  }
  return { update, refresh, reset, step, selectedText: selection.text }
}
