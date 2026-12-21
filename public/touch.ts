import type { Terminal } from '@xterm/xterm'
import type { Layout, WindowInfo } from '../src/tmux-controls.cts'
import type { bindHistory } from './history.js'
import { gestures } from './touch-gestures.js'
import { $ } from './shared.js'

export function bindTouch(
  t: Terminal,
  history: ReturnType<typeof bindHistory> | undefined,
  send: (data: object) => void,
  note: (text: string) => void
) {
  const bar = $('touchKeys'),
    sheet = $('touchSheet', 'dialog'),
    ctrl = $('touchCtrl'),
    list = $('touchList')
  document.body.classList.add('touchTerminal')
  bar.hidden = false
  $('touchWindows').hidden = $('touchActions').hidden = !history
  const viewport = window.visualViewport
  function fit() {
    if (!viewport || viewport.scale !== 1) return
    document.body.style.setProperty('--touch-height', Math.round(viewport.height) + 'px')
    if (document.activeElement === t.textarea && viewport.offsetTop) window.scrollTo(0, 0)
  }
  viewport?.addEventListener('resize', fit)
  viewport?.addEventListener('scroll', fit)
  fit()
  function latch(on: boolean) {
    ctrl.setAttribute('aria-pressed', String(on))
  }
  function input(text: string) {
    if (text.length === 1 && ctrl.getAttribute('aria-pressed') === 'true') {
      latch(false)
      if (/^[a-z@\[\\\]\^_]$/i.test(text))
        text = String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31)
      else if (text === '\r') text = '\n'
    }
    send({ type: 'input', text })
    history?.refresh()
  }
  const manage = (action: string, data: object = {}) => send({ type: 'tmux', action, ...data })
  const keys: Record<string, string> = {
    esc: '\x1b',
    tab: '\t',
    c: '\x03',
    d: '\x04',
    z: '\x1a',
    l: '\x0c',
  }
  let repeat: ReturnType<typeof setTimeout> | undefined
  function release() {
    clearTimeout(repeat)
    repeat = undefined
  }
  bar.onmousedown = (e) => e.preventDefault()
  bar.oncontextmenu = (e) => e.preventDefault()
  for (const button of bar.querySelectorAll<HTMLButtonElement>('[data-dir]')) {
    const arrow = () => {
      const modified = ctrl.getAttribute('aria-pressed') === 'true'
      if (modified) latch(false)
      const prefix = modified ? '\x1b[1;5' : t.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b['
      input(prefix + button.dataset.dir)
    }
    button.onpointerdown = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return
      e.preventDefault()
      release()
      button.setPointerCapture(e.pointerId)
      arrow()
      function tick() {
        arrow()
        repeat = setTimeout(tick, 85)
      }
      repeat = setTimeout(tick, 380)
    }
    button.onclick = (e: MouseEvent) => {
      if (!e.detail) arrow()
    }
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = release
  }
  window.addEventListener('blur', release)
  document.addEventListener('visibilitychange', release)
  ctrl.onclick = () => latch(ctrl.getAttribute('aria-pressed') !== 'true')
  $('touchKeyboard').onclick = () => {
    if (document.activeElement === t.textarea) t.blur()
    else t.focus()
  }
  function show() {
    latch(false)
    t.blur()
    $('touchError').textContent = ''
    list.replaceChildren()
    sheet.showModal()
    if (history) manage('list')
  }
  $('touchManage').onclick = show
  $('touchRefresh').onclick = () => manage('list')
  $('touchDone').onclick = () => sheet.close()
  sheet.onclick = (e) => {
    if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close()
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '#touchSheet [data-key],#touchKeys [data-key]'
  )) {
    button.onclick = () => {
      const key = button.dataset.key!
      sheet.close()
      if (key === 'live') history?.step('End')
      else input(keys[key])
    }
  }
  for (const button of sheet.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    button.onclick = () => {
      manage(button.dataset.action!)
      sheet.close()
    }
  }
  function button(label: string, cls: string, click: () => void) {
    const b = document.createElement('button')
    b.className = cls
    b.textContent = label
    b.onclick = click
    return b
  }
  function render(w: WindowInfo, count: number) {
    const row = document.createElement('article')
    row.classList.toggle('current', w.active)
    const title = w.index + ' · ' + w.name
    const choose = (action: string, data: object = {}) => {
      manage(action, { window: w.id, ...data })
      sheet.close()
    }
    const edit = () => {
      const rename = button('重命名', '', () => {
        const name = prompt('窗口名称', w.name)?.trim()
        if (name) manage('rename', { window: w.id, name })
      })
      const close = button('关闭窗口', '', () => {
        if (confirm('关闭「' + title + '」？该窗口中所有窗格的进程可能终止。'))
          manage('close', { window: w.id })
      })
      close.disabled = count === 1
      row.replaceChildren(
        rename,
        close,
        button('取消', '', () => row.replaceWith(render(w, count)))
      )
    }
    const name = button('', 'windowName', () => choose('window'))
    const label = document.createElement('span'),
      program = document.createElement('small')
    label.textContent = title
    program.textContent = w.panes.find((p) => p.active)?.program || '终端'
    name.append(label, program)
    let hold: ReturnType<typeof setTimeout> | undefined
    name.oncontextmenu = (e) => e.preventDefault()
    name.onpointerdown = () => {
      hold = setTimeout(edit, 550)
    }
    name.onpointerup = name.onpointerleave = name.onpointercancel = () => clearTimeout(hold)
    const map = document.createElement('div')
    map.className = 'paneMap'
    const width = Math.max(...w.panes.map((p) => p.x + p.width))
    const height = Math.max(...w.panes.map((p) => p.y + p.height))
    const pct = (n: number) => 100 * n + '%'
    for (const [i, p] of w.panes.entries()) {
      const b = button(String(i + 1), p.active ? 'current' : '', () =>
        choose('pane', { pane: p.id })
      )
      b.setAttribute('aria-label', title + ' 窗格 ' + (i + 1) + ' ' + p.program)
      Object.assign(
        b.style,
        w.zoom
          ? {
              left: pct(i / w.panes.length),
              width: pct(1 / w.panes.length),
              top: '0',
              height: '100%',
            }
          : {
              left: pct(p.x / width),
              top: pct(p.y / height),
              width: pct(p.width / width),
              height: pct(p.height / height),
            }
      )
      map.append(b)
    }
    const more = button('•••', 'windowEdit', edit)
    more.setAttribute('aria-label', '管理 ' + title)
    row.append(name, map, more)
    return row
  }
  function update(data: Layout) {
    history?.refresh()
    if (!sheet.open) {
      if (data.error) note(data.error)
      return
    }
    $('touchError').textContent = data.error || ''
    if (data.error) return
    const zoom = sheet.querySelector('button[data-action=zoom]')!
    zoom.textContent = data.windows.some((w) => w.active && w.zoom) ? '恢复窗格' : '放大窗格'
    list.replaceChildren(...data.windows.map((w) => render(w, data.windows.length)))
  }
  if (history) gestures(t, manage, note, history.selectedText)
  function reset() {
    release()
    latch(false)
    sheet.close()
  }
  return { input, update, reset }
}
