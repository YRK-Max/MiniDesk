import type { Timer } from './shared.js'
import type { Workspace } from '../src/auth.cts'
import type { PaneState } from '../src/tmux-scroll.cts'
import type { SessionReply } from '../src/tmux-sessions.cts'
declare const Terminal: typeof import('@xterm/xterm').Terminal
declare const FitAddon: typeof import('@xterm/addon-fit')
declare const UnicodeGraphemesAddon: typeof import('@xterm/addon-unicode-graphemes')
import { bindHistory } from './history.js'
import { $, socket, send } from './shared.js'
let t: import('@xterm/xterm').Terminal,
  fit: import('@xterm/addon-fit').FitAddon,
  conn: WebSocket | undefined,
  retry: Timer | undefined,
  notice: Timer | undefined,
  stopped = false
function note(text: string) {
  $('note').textContent = text
  clearTimeout(notice)
  notice = setTimeout(() => ($('note').textContent = ''), 4500)
}
let activeSession = '',
  sessions: ReturnType<typeof import('./sessions.js').bindSessions> | undefined
const dimensions = () =>
  send(conn, { type: 'resize', cols: t.cols, rows: t.rows, resume: activeSession })
async function showSessions() {
  try {
    const { bindSessions } = await import('./sessions.js')
    if (stopped || conn?.readyState !== 1) return note('请先连接终端')
    sessions ??= bindSessions(t, (m) => send(conn, m))
    sessions.open()
  } catch {
    note('会话管理加载失败，请刷新页面')
  }
}
let device: string,
  historyBar: ReturnType<typeof bindHistory> | undefined,
  reconnecting = false,
  failures = 0
function retryNow() {
  if (stopped || !reconnecting || document.hidden || !navigator.onLine) return
  clearTimeout(retry)
  reconnecting = false
  connect()
}
function resume() {
  if (reconnecting && !document.hidden) retryNow()
}
function connect() {
  if (stopped) return
  const status = $('status')
  clearTimeout(retry)
  status.onclick = null
  status.textContent = '正在连接…'
  status.className = ''
  const active = (conn = socket('term'))
  const deadline = setTimeout(() => {
    if (active.readyState === 0) active.close()
  }, 12000)
  conn.binaryType = 'arraybuffer'
  conn.onopen = () => {
    clearTimeout(deadline)
    if (conn !== active || stopped) return active.close()
    const resumed = failures > 0
    failures = 0
    t.reset()
    fit.fit()
    dimensions()
    historyBar?.refresh()
    status.className = 'good'
    status.textContent = device
    if (resumed) note(historyBar ? '终端已重新连接' : '已建立新的终端连接')
    if (!resumed || document.activeElement === document.body) t.focus()
  }
  conn.onmessage = (e) => {
    if (typeof e.data === 'string') t.write(e.data)
    else {
      const message: SessionReply | PaneState = JSON.parse(new TextDecoder().decode(e.data))
      if ('type' in message) {
        if (message.items) {
          activeSession = message.items.find((i) => i.id === message.current)?.name || ''
          historyBar?.reset()
          historyBar?.refresh()
        }
        sessions?.show(message)
      } else historyBar?.update(message)
    }
  }
  conn.onclose = (e) => {
    clearTimeout(deadline)
    if (conn !== active) return
    if ($('sessionPanel', 'dialog').open) $('sessionPanel', 'dialog').close()
    historyBar?.reset()
    if (stopped) return
    status.className = ''
    if (e.code === 4001 || e.code === 4004) {
      document.documentElement.classList.add('covered')
      return location.reload()
    }
    if (e.code === 4000) {
      activeSession = ''
      status.textContent = '终端连接已结束，点击重连'
      status.onclick = () => {
        status.onclick = null
        connect()
      }
      return
    }
    failures++
    reconnecting = true
    status.textContent = navigator.onLine ? '连接断开，点击重试' : '网络离线'
    status.onclick = retryNow
    const delay = Math.min(15000, 750 * 2 ** Math.min(5, failures - 1))
    retry = setTimeout(retryNow, delay)
    fetch('check', { method: 'POST', signal: AbortSignal.timeout(5000) })
      .then((r) => {
        if (r.status === 403 && active === conn && !stopped) location.reload()
      })
      .catch(() => {})
  }
}
export function updateDisplay(workspace: Workspace) {
  device = workspace.deviceName
  document.title = 'MiniDesk · ' + device
  $('tmuxKeys').hidden = workspace.terminalName !== 'tmux'
  $('files', 'button').hidden = !workspace.files
  $('chrome', 'button').hidden = !workspace.browser
  const status = $('status')
  if (!workspace.terminal) status.className = 'good'
  if (status.classList.contains('good')) status.textContent = device
  status.title = device + ' · 点击查看连接质量'
  if (t && t.options.fontSize !== workspace.fontSize) {
    t.options.fontSize = workspace.fontSize
    fit.fit()
    dimensions()
  }
}
export function start(workspace: Workspace) {
  updateDisplay(workspace)
  $('login', 'form').hidden = true
  for (const el of document.querySelectorAll<HTMLElement>('header,main,footer')) el.hidden = false
  if (!workspace.terminal) {
    document.body.classList.add('browserOnly')
    $('chrome', 'button').click()
    return
  }
  if (workspace.miSans) {
    document.fonts.add(new FontFace('MiSans', 'url(terminal-font.woff2)'))
  }
  const host = $('terminalViewport')
  // FitAddon measures its parent, so keep the padding outside this viewport.
  const family = getComputedStyle(host).fontFamily
  const font = workspace.fontSize + 'px "JetBrainsMono NF"'
  const ready = document.fonts.check(font, 'M')
  t = new Terminal({
    macOptionClickForcesSelection: true,
    altClickMovesCursor: false,
    allowProposedApi: true,
    cursorBlink: true,
    fontSize: workspace.fontSize,
    fontFamily: ready ? family : 'monospace',
    lineHeight: 1.16,
    scrollback: 5000,
    theme: {
      background: '#101416',
      foreground: '#ebe9da',
      selectionBackground: '#48696d',
      cursor: '#a5f1cd',
    },
  })
  fit = new FitAddon.FitAddon()
  t.loadAddon(fit)
  t.loadAddon(new UnicodeGraphemesAddon.UnicodeGraphemesAddon())
  // Keep clicks local even when tmux requests mouse reports. Leave wheel events alone.
  let dragging = false
  const modifier = /Mac/.test(navigator.platform) ? 'altKey' : 'shiftKey'
  host.addEventListener(
    'mousedown',
    (e) => {
      dragging = e.button === 0
      if (t.modes.mouseTrackingMode !== 'none') Object.defineProperty(e, modifier, { value: true })
    },
    true
  )
  t.open(host)
  if (workspace.terminalName === 'tmux')
    historyBar = bindHistory(t, host, (data) => send(conn, { type: 'scroll', ...data }))
  $('manageSessions', 'button').onclick = showSessions
  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', resume)
  bindPaneLines(host)
  fit.fit()
  // xterm caches fallback glyph widths, even after a new CJK or icon
  // subset loads. An equivalent CSS value invalidates that cache.
  document.fonts.addEventListener('loadingdone', () => {
    if (stopped || t.options.fontFamily === 'monospace') return
    t.options.fontFamily = t.options.fontFamily === family ? family + ' ' : family
    t.refresh(0, t.rows - 1)
  })
  if (!ready)
    document.fonts
      .load(font, 'M')
      .then(() => {
        if (stopped) return
        t.options.fontFamily = family
        fit.fit()
        t.refresh(0, t.rows - 1)
      })
      .catch(() => note('字体加载失败，已使用系统等宽字体'))
  document.addEventListener('mouseup', async (e) => {
    if (!dragging || e.button !== 0) return
    dragging = false
    const text = t.getSelection()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      note('已复制 ' + text.length + ' 个字符')
    } catch {
      note('浏览器未允许自动复制，请按 Ctrl+Shift+C')
    }
  })
  // With an active IME, xterm reads the textarea after keyCode 229.
  // Let the browser commit the text but skip xterm's second keypress path.
  let imeKey = false
  t.attachCustomKeyEventHandler((e) => {
    if (!e.isComposing && e.type === 'keydown') {
      if (
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key) &&
        historyBar?.step(e.key)
      ) {
        e.preventDefault()
        return false
      }
    }
    if (e.type === 'keydown') imeKey = e.keyCode === 229 || e.isComposing
    if (e.type === 'keypress' && (imeKey || e.isComposing)) return false
    if (e.type === 'keyup') imeKey = false
    // Codex treats Ctrl+J as a line break and plain Enter as submit.
    if (
      e.key === 'Enter' &&
      (e.ctrlKey || e.shiftKey) &&
      !e.altKey &&
      !e.metaKey &&
      !e.isComposing &&
      e.keyCode !== 229
    ) {
      e.preventDefault()
      if (e.type === 'keydown' && !e.repeat) send(conn, { type: 'input', text: '\n' })
      return false
    }
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyC' && t.hasSelection()) {
      if (e.type === 'keydown')
        navigator.clipboard
          .writeText(t.getSelection())
          .then(() => note('已复制'))
          .catch(() => note('请使用浏览器复制菜单'))
      return false
    }
    return true
  })
  t.onData((text) => send(conn, { type: 'input', text }))
  t.onResize(dimensions)
  new ResizeObserver(() => fit.fit()).observe(host)
  connect()
}
// Scroll the single-line shortcut strip with a regular mouse as well as a trackpad.
const shortcuts = $('shortcuts')
shortcuts.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.deltaX || !e.deltaY || shortcuts.scrollWidth <= shortcuts.clientWidth) return
    e.preventDefault()
    shortcuts.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1)
  },
  { passive: false }
)

export function focus() {
  t?.focus()
}
export function stop() {
  stopped = true
  window.removeEventListener('online', resume)
  document.removeEventListener('visibilitychange', resume)
  clearTimeout(retry)
  historyBar?.reset()
  conn?.close()
}

// xterm also replaces individual rows on selection and focus changes.
// Some tmux versions use the same color for the pane border and nearby text.
// xterm then combines both into a single span. Preserve the original text for selection.
function bindPaneLines(host: HTMLElement) {
  const rows = host.querySelector('.xterm-rows')
  if (!rows) return
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const cell of record.addedNodes) {
        if (
          !(cell instanceof HTMLSpanElement) ||
          cell.childElementCount ||
          cell.classList.contains('paneLine')
        )
          continue
        const text = cell.textContent
        if (!text.includes('│')) continue
        if (text === '│') {
          cell.classList.add('paneLine')
          continue
        }
        const parts = text.split('│')
        const content = document.createDocumentFragment()
        content.append(parts[0])
        for (const part of parts.slice(1)) {
          const rule = document.createElement('span')
          rule.className = 'paneLine'
          rule.textContent = '│'
          content.append(rule, part)
        }
        cell.replaceChildren(content)
      }
    }
  })
  observer.observe(rows, { childList: true, subtree: true })
}
