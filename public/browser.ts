import type { Timer } from './shared.js'
import type { BrowserEvent } from '../src/browser/messages.cts'
import { $, q, socket, send } from './shared.js'
import { focus } from './terminal.js'
import { bindInput } from './input.js'
import { bindNavigation } from './navigation.js'
import { bindTransfers } from './transfers.js'
import { drawFrame } from './screen.js'
export type Controls = {
  chromeSend: typeof chromeSend
  toast: typeof toast
  getView: () => WebSocket | null
}
let view: WebSocket | null = null,
  toastTimer: Timer | undefined,
  resizeTimer: Timer | undefined
const qualityPicker = $('qualityMode', 'select')
try {
  const saved = localStorage.getItem('minidesk.quality')
  if (saved && ['auto', 'clear', 'smooth', 'save'].includes(saved)) qualityPicker.value = saved
} catch {}
qualityPicker.onchange = () => {
  try {
    localStorage.setItem('minidesk.quality', qualityPicker.value)
  } catch {}
  chromeSend('quality', { mode: qualityPicker.value })
}
const screenEl = $('screen', 'canvas'),
  pane = q('aside'),
  divider = $('divider'),
  stage = $('stage')
export function closeView() {
  if (view) {
    view.onclose = null
    view.close()
    view = null
  }
  screenEl.width = 0
  screenEl.hidden = true
}
function openView() {
  const target = '浏览器'
  closeView()
  $('msg').hidden = false
  $('msg').textContent = '正在加载 ' + target + ' …'
  let loaded = false,
    opened = false,
    failure = ''
  const v = (view = socket('view'))
  v.binaryType = 'arraybuffer'
  v.onopen = () => {
    opened = true
    openChrome()
  }
  // Patches depend on prior frames. Decode complete frames in WebSocket order.
  let drawing = Promise.resolve()
  v.onmessage = (e) => {
    if (view !== v) return
    if (typeof e.data === 'string') return chromeMessage(JSON.parse(e.data))
    drawing = drawing.then(async () => {
      if (view !== v || failure) return
      try {
        const id = await drawFrame(screenEl, e.data, () => view === v)
        if (id === undefined) return
        $('msg').hidden = true
        screenEl.hidden = false
        if (!loaded) chromeSend('resize', dimensionsChrome())
        loaded = true
        send(v, { type: 'ack', id })
      } catch (err) {
        failure = '画面解码失败（' + (err instanceof Error ? err.name : 'Error') + '）'
        v.close()
      }
    })
  }
  v.onclose = (e) => {
    if (view !== v) return
    if (e.code === 4004 && webMode) {
      $('chrome', 'button').hidden = true
      panel()
      return
    }
    resetChrome()
    $('castStatus', 'button').textContent = '重连'
    const phase = !opened ? '预览连接未建立' : loaded ? '画面传输中断' : '未收到首帧'
    const why =
      failure ||
      {
        4003: '已在其他窗口打开 Chrome',
        4010: 'Chrome 已停止，请点击重连',
        4001: '登录已过期',
        4002: '画面确认超时',
        1011: '画面编码失败',
        1008: '端口被拒绝',
      }[e.code] ||
      phase
    $('msg').hidden = false
    screenEl.hidden = true
    $('msg').textContent = target + ' · ' + why + '（' + e.code + '）'
  }
}
let webMode = false
function panel() {
  closeView()
  resetChrome()
  webMode = !webMode
  pane.hidden = divider.hidden = !webMode
  $('chrome', 'button').classList.toggle('on', webMode)
  $('browserBar').hidden = !webMode
  screenEl.classList.add('web')
  if (webMode) openView()
  else focus()
}
$('chrome', 'button').onclick = $('hideChrome', 'button').onclick = panel
$('castStatus', 'button').onclick = () => {
  resetChrome()
  openView()
}
divider.onpointerdown = (e) => {
  divider.setPointerCapture(e.pointerId)
  divider.onpointermove = (e) =>
    (pane.style.width = Math.max(300, Math.min(innerWidth - 350, innerWidth - e.clientX)) + 'px')
}
divider.onlostpointercapture = () => (divider.onpointermove = null)
const addr = $('address', 'input'),
  ime = $('ime', 'textarea'),
  menu = $('menu')

const getView = () => view
const nav = bindNavigation({
  addr,
  toast,
  chromeSend,
  focusWeb,
  dimensionsChrome,
  getView,
  reconnect: () => $('castStatus', 'button').click(),
})
const input = bindInput({
  screenEl,
  stage,
  addr,
  ime,
  menu,
  chromeSend,
  toast,
  focusWeb,
  getView,
  getTab: nav.getTab,
  isOpen: () => webMode,
})
const transfers = bindTransfers({ chromeSend, toast, getView })
function chromeSend(type: string, data: object = {}) {
  if (webMode) send(view, { type, ...data })
}
function toast(text: string) {
  clearTimeout(toastTimer)
  $('toast').textContent = text
  $('toast').hidden = false
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4000)
}
function resetChrome() {
  $('castStatus', 'button').textContent = '连接中'
  document.body.classList.remove('wide')
  $('full', 'button').textContent = '全屏'
  for (const name of ['transfer', 'searchHelp', 'toast', 'menu', 'ime', 'welcome'])
    $(name).hidden = true
  ime.value = addr.value = ''
  nav.reset()
  input.reset()
  transfers.reset()
}
function dimensionsChrome() {
  return { width: stage.clientWidth, height: stage.clientHeight }
}
function openChrome() {
  chromeSend('chrome', { ...dimensionsChrome(), protocol: 2, quality: qualityPicker.value })
}
new ResizeObserver(() => {
  clearTimeout(resizeTimer)
  if (webMode && !screenEl.hidden)
    resizeTimer = setTimeout(() => chromeSend('resize', dimensionsChrome()), 160)
}).observe(stage)
$('full', 'button').onclick = () => {
  $('full', 'button').textContent = document.body.classList.toggle('wide') ? '分屏' : '全屏'
}
function focusWeb() {
  if (!screenEl.hidden) {
    ime.hidden = false
    ime.focus({ preventScroll: true })
  }
}
function chromeMessage(m: BrowserEvent) {
  switch (m.type) {
    case 'services':
      nav.services(m.list)
      break
    case 'tabs':
      $('castStatus', 'button').textContent = '已连接'
      nav.tabs(m)
      break
    case 'notice':
      toast(m.text)
      break
    case 'copy':
      navigator.clipboard
        .writeText(m.text)
        .then(() => toast('已复制'))
        .catch(() => prompt('请按 Ctrl+C 复制', m.text))
      break
    case 'link':
      input.setLink(m.href)
      break
    case 'dialog': {
      const msg = '来自远程网页的消息\n' + m.text
      let ok = true,
        value: string | null = ''
      if (m.kind === 'alert') alert(msg)
      else if (m.kind === 'prompt') {
        value = prompt(msg, m.value)
        ok = value !== null
      } else ok = confirm(msg)
      chromeSend('dialogReply', { ok, value })
      break
    }
    default:
      transfers.receive(m)
  }
}
