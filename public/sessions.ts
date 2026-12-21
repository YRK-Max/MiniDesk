import type { Terminal } from '@xterm/xterm'
import type { SessionRequest, SessionReply } from '../src/tmux-sessions.cts'
import { $ } from './shared.js'
export function bindSessions(t: Terminal, transmit: (msg: SessionRequest) => void) {
  const panel = $('sessionPanel', 'dialog'),
    list = $('sessionList'),
    error = $('sessionError'),
    name = $('sessionName', 'input'),
    submit = $('saveSession', 'button')
  let rename: string | null = null
  function reset() {
    name.value = ''
    rename = null
    submit.textContent = '创建并切换'
    error.textContent = ''
  }
  function command(
    op: NonNullable<SessionReply['op']>,
    extra: { id?: string | null; name?: string } = {}
  ) {
    error.textContent = '正在处理…'
    transmit({ type: 'sessions', op, ...extra })
  }
  function open() {
    if (panel.open) return
    list.replaceChildren()
    reset()
    panel.showModal()
    command('list')
  }
  function show(data: SessionReply) {
    if (data.error) {
      error.textContent = data.error
      return
    }
    list.replaceChildren()
    reset()
    if (data.op === 'switch' || data.op === 'create') {
      panel.close()
      return
    }
    for (const item of data.items ?? []) {
      const row = document.createElement('div'),
        pick = document.createElement('button')
      pick.textContent = (item.name || '主会话') + (item.id === data.current ? ' · 当前' : '')
      pick.disabled = item.id === data.current
      pick.onclick = () => command('switch', { id: item.id })
      row.append(pick)
      if (item.name) {
        const edit = document.createElement('button')
        edit.textContent = '重命名'
        edit.onclick = () => {
          rename = item.id
          name.value = item.name
          submit.textContent = '保存名称'
          name.select()
        }
        row.append(edit)
      }
      list.append(row)
    }
  }
  $('sessionForm', 'form').onsubmit = (e) => {
    e.preventDefault()
    command(rename ? 'rename' : 'create', { name: name.value.trim(), id: rename })
  }
  $('cancelRename', 'button').onclick = () => {
    reset()
    command('list')
  }
  $('closeSessions', 'button').onclick = () => panel.close()
  panel.onclose = () => {
    reset()
    list.replaceChildren()
    t.focus()
  }
  return { show, open }
}
