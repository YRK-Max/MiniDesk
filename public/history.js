import { $ } from './shared.js'

export function bindHistory(t, host, send) {
  const rail = $('historyRail'),
    thumb = $('historyThumb')
  let state, drag, timer, repeat, seekTimer
  function refresh() {
    clearTimeout(timer)
    timer = setTimeout(() => send({}), 160)
  }
  const clamp = (v) => Math.min(1, Math.max(0, v))
  function render() {
    if (!state) return
    const app = drag ? drag.app : state.app
    const ratio = state.rows / (state.rows + state.history)
    const height = Math.min(rail.clientHeight, app ? 40 : Math.max(28, rail.clientHeight * ratio))
    const position = drag?.position ?? (app ? 0.5 : 1 - state.offset / (state.history || 1))
    thumb.style.height = height + 'px'
    thumb.style.transform =
      'translateY(' + Math.round((rail.clientHeight - height) * position) + 'px)'
    rail.setAttribute('aria-valuenow', Math.round(position * 100))
    rail.title = app
      ? '上下拖动加速滚动应用，松开停止。按住 Alt 拖动可查看 tmux 历史。'
      : state.history
        ? '拖动查看当前窗格历史，拖到底部返回实时输出'
        : '当前窗格暂无历史'
    rail.classList.toggle('appScroll', app)
  }
  function update(value) {
    state = value
    rail.hidden = false
    if (drag && (drag.pane !== state.pane || (drag.app && !state.app))) finish()
    render()
  }
  // Full-screen mouse applications own their scrollback and expose no absolute length.
  // Feed wheel events through xterm at the active pane, never send arrow keys to the shell.
  function wheel() {
    if (!drag?.app || !state.app || t.modes.mouseTrackingMode === 'none') return
    if (document.hidden) return finish()
    const distance = drag.position * 2 - 1
    const rect = host.querySelector('.xterm-screen').getBoundingClientRect()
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
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return
    const travel = rail.clientHeight - thumb.offsetHeight
    drag.position = clamp(
      (e.clientY - rail.getBoundingClientRect().top - drag.grab) / Math.max(1, travel)
    )
    if (!drag.app && !seekTimer)
      seekTimer = setTimeout(() => {
        seekTimer = null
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
    seekTimer = null
    if (!drag.app && state.pane === drag.pane) send({ pane: drag.pane, fraction: drag.position })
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
  rail.onkeydown = (e) => {
    if (!state) return
    const step = {
      ArrowUp: 1,
      ArrowDown: -1,
      PageUp: state.rows,
      PageDown: -state.rows,
      Home: state.history,
      End: -state.history,
    }[e.key]
    if (!Number.isFinite(step)) return
    e.preventDefault()
    send({ pane: state.pane, fraction: clamp(1 - (state.offset + step) / (state.history || 1)) })
  }
  rail.onpointerenter = () => send({})
  host.addEventListener('wheel', refresh, { passive: true })
  t.onResize(refresh)
  t.onKey(refresh)
  host.addEventListener('mouseup', refresh)
  new ResizeObserver(render).observe(rail)
  function reset() {
    state = null
    drag = null
    clearInterval(repeat)
    clearTimeout(timer)
    clearTimeout(seekTimer)
    seekTimer = null
    rail.hidden = true
    rail.classList.remove('dragging')
  }
  return { update, refresh, reset }
}
