import type { Controls } from './browser.js'
type PointerData = {
  clientX: number
  clientY: number
  detail?: number
  deltaX?: number
  deltaY?: number
}
import { $, send } from './shared.js'
export function bindInput({
  screenEl,
  stage,
  addr,
  ime,
  menu,
  chromeSend,
  toast,
  focusWeb,
  getView,
  getTab,
  isOpen,
}: Controls & {
  screenEl: HTMLCanvasElement
  stage: HTMLElement
  addr: HTMLInputElement
  ime: HTMLTextAreaElement
  menu: HTMLElement
  focusWeb: () => void
  getTab: () => number | null | undefined
  isOpen: () => boolean
}) {
  let pressing = false,
    composing = false,
    link = ''
  function pointer(e: PointerData, type: string) {
    const r = screenEl.getBoundingClientRect()
    send(getView(), {
      type,
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
      dy: e.deltaY,
      dx: e.deltaX,
      count: e.detail,
    })
  }
  let wheelBatch:
    | (PointerData & {
        view: WebSocket | null
        tab: number | null | undefined
        deltaX: number
        deltaY: number
      })
    | null = null
  screenEl.onwheel = (e) => {
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? screenEl.clientHeight : 1
    if (!wheelBatch) {
      const batch = (wheelBatch = {
        clientX: e.clientX,
        clientY: e.clientY,
        view: getView(),
        tab: getTab(),
        deltaX: 0,
        deltaY: 0,
      })
      requestAnimationFrame(() => {
        wheelBatch = null
        if (getView() === batch.view && getTab() === batch.tab && !screenEl.hidden)
          pointer(batch, 'wheel')
      })
    }
    wheelBatch.clientX = e.clientX
    wheelBatch.clientY = e.clientY
    wheelBatch.deltaX += e.deltaX * unit
    wheelBatch.deltaY += e.deltaY * unit
  }
  screenEl.onmousedown = (e) => {
    if (!isOpen() || e.button !== 0) return
    e.preventDefault()
    pressing = true
    const rect = stage.getBoundingClientRect()
    ime.style.left = e.clientX - rect.left + 'px'
    ime.style.top = e.clientY - rect.top + 'px'
    focusWeb()
    pointer(e, 'down')
  }
  let hoverAt = 0
  document.addEventListener('mousemove', (e) => {
    if (!isOpen() || screenEl.hidden || (!pressing && e.target !== screenEl)) return
    if (performance.now() - hoverAt < 30) return
    hoverAt = performance.now()
    pointer(e, 'move')
  })
  document.addEventListener('mouseup', (e) => {
    if (isOpen() && pressing && e.button === 0) {
      pressing = false
      pointer(e, 'up')
    }
  })
  window.addEventListener('blur', () => {
    if (pressing) {
      pressing = false
      chromeSend('release')
    }
  })
  screenEl.oncontextmenu = (e) => {
    if (!isOpen()) return
    e.preventDefault()
    pointer(e, 'menu')
    const rect = stage.getBoundingClientRect()
    $('openLink', 'button').hidden = true
    menu.hidden = false
    menu.style.left = Math.max(0, Math.min(rect.width - 160, e.clientX - rect.left)) + 'px'
    menu.style.top = Math.max(0, Math.min(rect.height - 165, e.clientY - rect.top)) + 'px'
  }
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Node) || !menu.contains(e.target)) menu.hidden = true
  })
  $('openLink', 'button').onclick = () => {
    menu.hidden = true
    chromeSend('newTab', { value: link })
  }
  $('copyText', 'button').onclick = () => {
    menu.hidden = true
    chromeSend('copy')
    focusWeb()
  }
  $('selectText', 'button').onclick = () => {
    menu.hidden = true
    chromeSend('press', { key: 'Meta+a' })
    focusWeb()
  }
  $('pasteText', 'button').onclick = async () => {
    menu.hidden = true
    focusWeb()
    try {
      insert(await navigator.clipboard.readText())
    } catch {
      toast('请按 Ctrl+V 粘贴')
    }
  }
  function insert(text: string) {
    if (text.length > 24000) return toast('单次输入最多 24000 个字符')
    if (text) chromeSend('inputText', { text })
  }
  ime.onpaste = (e) => {
    e.preventDefault()
    insert(e.clipboardData?.getData('text/plain') ?? '')
  }
  ime.addEventListener('compositionstart', () => {
    composing = true
  })
  ime.addEventListener('compositionend', (e) => {
    composing = false
    insert(e.data)
    ime.value = ''
  })
  ime.oninput = (e) => {
    if (!(e instanceof InputEvent)) return
    if (composing || e.isComposing) return
    if (!/composition/i.test(e.inputType)) insert(ime.value)
    ime.value = ''
  }
  ime.onkeydown = (e) => {
    if (
      e.isComposing ||
      composing ||
      e.keyCode === 229 ||
      ['Meta', 'Shift', 'Control', 'Alt', 'Dead', 'Process'].includes(e.key)
    )
      return
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase()
    if (mod && k === 'v') return
    if (!mod && !e.altKey && e.key.length === 1) return
    e.preventDefault()
    if (mod && k === 'c') return chromeSend('copy')
    if (mod && k === 'l') {
      addr.focus()
      return
    }
    if (e.key === 'Escape') menu.hidden = true
    const key =
      (mod ? (e.key === 'Enter' ? 'Control+' : 'Meta+') : '') +
      (e.altKey ? 'Alt+' : '') +
      (e.shiftKey ? 'Shift+' : '') +
      e.key
    chromeSend('press', { key })
  }

  return {
    reset() {
      pressing = composing = false
      link = ''
    },
    setLink(href: string) {
      link = href
      $('openLink', 'button').hidden = !link
    },
  }
}
