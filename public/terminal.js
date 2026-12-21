import { bindHistory } from './history.js'
import { $, post, socket, send } from './shared.js'
let t,
  fit,
  conn,
  retry,
  notice,
  stopped = false
function note(text) {
  $('note').textContent = text
  clearTimeout(notice)
  notice = setTimeout(() => ($('note').textContent = ''), 4500)
}
const dimensions = () => send(conn, { type: 'resize', cols: t.cols, rows: t.rows })
let device, historyBar
function connect() {
  if (stopped) return
  const status = $('status')
  status.textContent = '正在连接…'
  status.className = ''
  conn = socket('term')
  conn.binaryType = 'arraybuffer'
  conn.onopen = () => {
    t.reset()
    fit.fit()
    dimensions()
    historyBar?.refresh()
    status.className = 'good'
    status.textContent = device
    t.focus()
  }
  conn.onmessage = (e) => {
    if (typeof e.data === 'string') t.write(e.data)
    else historyBar?.update(JSON.parse(new TextDecoder().decode(e.data)))
  }
  conn.onclose = async (e) => {
    historyBar?.reset()
    if (stopped) return
    status.className = ''
    if (e.code === 4001 || e.code === 4004) {
      document.documentElement.classList.add('covered')
      return location.reload()
    }
    if (e.code === 4000) {
      status.textContent = '终端连接已结束，点击重连'
      status.onclick = () => {
        status.onclick = null
        connect()
      }
      return
    }
    status.textContent = '连接断开，正在重试'
    try {
      if ((await post('check')).status === 403) return location.reload()
    } catch {}
    retry = setTimeout(connect, 2500)
  }
}
export function updateDisplay(workspace) {
  device = workspace.deviceName
  document.title = 'MiniDesk · ' + device
  $('tmuxKeys').hidden = workspace.terminalName !== 'tmux'
  $('files').hidden = !workspace.files
  $('chrome').hidden = !workspace.browser
  const status = $('status')
  if (!workspace.terminal) status.className = 'good'
  if (status.classList.contains('good')) status.textContent = device
  status.title = device
  if (t && t.options.fontSize !== workspace.fontSize) {
    t.options.fontSize = workspace.fontSize
    fit.fit()
    dimensions()
  }
}
export function start(workspace) {
  updateDisplay(workspace)
  $('login').hidden = true
  for (const el of document.querySelectorAll('header,main,footer')) el.hidden = false
  if (!workspace.terminal) {
    document.body.classList.add('browserOnly')
    $('chrome').click()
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
  clearTimeout(retry)
  historyBar?.reset()
  conn?.close()
}

// xterm also replaces individual rows on selection and focus changes.
// Some tmux versions use the same color for the pane border and nearby text.
// xterm then combines both into a single span. Preserve the original text for selection.
function bindPaneLines(host) {
  const rows = host.querySelector('.xterm-rows')
  if (!rows) return
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const cell of record.addedNodes) {
        if (
          cell.nodeName !== 'SPAN' ||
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
