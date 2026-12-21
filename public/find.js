import { $ } from './shared.js'
// Keep matches only while the dialog is open. No search history is persisted.
export function bindFind(t, tmux, transmit) {
  const panel = $('findPanel'),
    input = $('findText'),
    list = $('findResults'),
    status = $('findCount')
  let sequence = 0,
    timer
  const clear = () => {
    ++sequence
    clearTimeout(timer)
    list.replaceChildren()
    status.textContent = ''
    input.value = ''
  }
  const open = () => {
    if (panel.open) return
    panel.showModal()
    status.textContent = tmux ? '当前窗格 · 最近 5000 行历史与可见内容' : '当前终端缓冲区'
    input.focus()
  }
  function show(data) {
    if (data.id !== sequence || !panel.open) return
    clearTimeout(timer)
    const hits = data.matches
    status.textContent =
      data.error ||
      (hits.length
        ? (data.more ? '最近 100' : hits.length) + ' 条匹配 · 点击定位'
        : '未找到匹配内容')
    for (const hit of hits) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = hit.text
      b.onclick = () => {
        if (tmux) transmit({ type: 'scroll', pane: data.pane, fraction: hit.fraction })
        else t.scrollToLine(Math.max(0, hit.row - Math.floor(t.rows / 2)))
        panel.close()
      }
      list.append(b)
    }
  }
  $('findForm').onsubmit = (e) => {
    e.preventDefault()
    const query = input.value
    if (!query.trim()) return
    list.replaceChildren()
    const id = ++sequence
    if (tmux) {
      clearTimeout(timer)
      status.textContent = '搜索中…'
      timer = setTimeout(() => {
        if (id === sequence) status.textContent = '未收到结果，请检查终端连接后重试。'
      }, 5000)
      transmit({ type: 'find', query, id })
    } else {
      const buffer = t.buffer.active,
        matches = []
      for (let row = buffer.length - 1; row >= 0; row--) {
        const text = buffer.getLine(row)?.translateToString(true)
        if (!text?.toLowerCase().includes(query.toLowerCase())) continue
        if (matches.length === 100) return show({ id, matches, more: true })
        matches.push({ row, text })
      }
      show({ id, matches })
    }
  }
  $('closeFind').onclick = () => panel.close()
  panel.onclose = () => {
    clear()
    t.focus()
  }
  $('findTerminal').onclick = open
  return {
    open,
    show,
    reset() {
      if (panel.open) panel.close()
      clear()
    },
  }
}
