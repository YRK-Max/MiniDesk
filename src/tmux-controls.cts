import type { Backend, TerminalSocket } from './terminal.cts'
import type { Message } from './channel.cts'
const { promisify }: typeof import('node:util') = require('node:util')
const { execFile }: typeof import('node:child_process') = require('node:child_process')
const { bucket }: import('./security/limits.cts').API = require('./security/limits.cts')
const { log }: import('./log.cts').API = require('./log.cts')
const { redact }: import('./security/redact.cts').API = require('./security/redact.cts')
const run = promisify(execFile)
class ControlError extends Error {}
export type Pane = {
  id: string
  active: boolean
  x: number
  y: number
  width: number
  height: number
  program: string
}
export type WindowInfo = {
  id: string
  index: number
  name: string
  active: boolean
  zoom: boolean
  panes: Pane[]
}
export type Layout = { type: 'layout'; windows: WindowInfo[]; error?: string }
const format = [
  'session_id',
  'window_id',
  'window_index',
  'window_active',
  'window_zoomed_flag',
  'pane_id',
  'pane_active',
  'pane_left',
  'pane_top',
  'pane_width',
  'pane_height',
  'pane_current_command',
  'window_name',
]
  .map((field) => '#{' + field + '}')
  .join('\t')

// Resolve all targets from the session chosen when this PTY started.
function controls(ws: TerminalSocket, { executable, socket, session }: Backend) {
  const limit = bucket(5, 10)
  let pending = 0
  let queue = Promise.resolve()
  async function invoke(...args: string[]) {
    if (ws.readyState !== 1) throw Error()
    // launchd may omit LANG. Without -u tmux replaces tabs and non-ASCII text with underscores.
    try {
      return (
        await run(executable, ['-u', '-L', socket, ...args], { timeout: 2000, maxBuffer: 262144 })
      ).stdout
    } catch (error) {
      if (args[0] === 'list-panes') {
        log.failure('tmux.layout_failed', error)
        throw new ControlError('无法读取终端窗口，请检查连接后重试')
      }
      if (
        error instanceof Error &&
        'stderr' in error &&
        typeof error.stderr === 'string' &&
        /no space for new pane|pane too small/i.test(error.stderr)
      )
        throw new ControlError('当前窗格空间不足，请收起键盘或旋转屏幕后再分屏')
      throw error
    }
  }
  async function inspect() {
    const rows = await invoke('list-panes', '-s', '-t', '=' + session + ':', '-F', format)
    const windows = new Map<string, WindowInfo>()
    let sid = ''
    for (const row of rows.trimEnd().split('\n')) {
      const [s, id, index, active, zoom, pane, selected, x, y, width, height, program, ...name] =
        row.split('\t')
      if (!/^\$\d+$/.test(s) || !/^@\d+$/.test(id) || !/^%\d+$/.test(pane) || (sid && sid !== s)) {
        log.failure('tmux.layout_invalid')
        throw new ControlError('无法解析终端窗口列表，请检查 tmux 版本')
      }
      sid = s
      const info: WindowInfo = windows.get(id) ?? {
        id,
        index: Number(index),
        name: redact(name.join(' ')).slice(0, 80),
        active: active === '1',
        zoom: zoom === '1',
        panes: [],
      }
      info.panes.push({
        id: pane,
        active: selected === '1',
        x: Number(x),
        y: Number(y),
        width: Number(width),
        height: Number(height),
        program: redact(program).slice(0, 48),
      })
      windows.set(id, info)
    }
    return { sid, windows: [...windows.values()] }
  }
  async function act(m: Message) {
    const { windows, sid } = await inspect()
    const current = windows.find((w) => w.active)
    if (!current) throw new ControlError('未找到当前窗口，请刷新窗口列表')
    const target = typeof m.window === 'string' ? windows.find((w) => w.id === m.window) : current
    if (!target) throw new ControlError('该窗口已关闭，请刷新窗口列表')
    const win = sid + ':' + target.id
    const pane = target.panes.find((p) => p.active)
    if (!pane) throw new ControlError('未找到当前窗格，请刷新窗口列表')
    const active = win + '.' + pane.id
    switch (m.action) {
      case 'list':
        return windows
      case 'new':
        await invoke('new-window', '-t', sid + ':', '-c', '#{pane_current_path}')
        break
      case 'splitX':
      case 'splitY':
        await invoke(
          'split-window',
          m.action === 'splitX' ? '-h' : '-v',
          '-t',
          active,
          '-c',
          '#{pane_current_path}'
        )
        break
      case 'nextPane':
        await invoke('select-pane', '-t', win + '.+')
        break
      case 'zoom':
        await invoke('resize-pane', '-Z', '-t', active)
        break
      case 'previous':
      case 'next':
        await invoke(m.action === 'next' ? 'next-window' : 'previous-window', '-t', sid)
        break
      case 'window':
        await invoke('select-window', '-t', win)
        break
      case 'pane':
      case 'tap':
      case 'doubleTap': {
        const picked =
          m.action === 'pane'
            ? target.panes.find((p) => p.id === m.pane)
            : target.zoom
              ? pane
              : target.panes.find(
                  (p) =>
                    typeof m.x === 'number' &&
                    typeof m.y === 'number' &&
                    m.x >= p.x &&
                    m.x < p.x + p.width &&
                    m.y >= p.y &&
                    m.y < p.y + p.height
                )
        if (!picked) return windows
        const dest = win + '.' + picked.id
        if (!target.active) await invoke('select-window', '-t', win)
        if (!picked.active) await invoke('select-pane', '-t', dest)
        if (m.action === 'doubleTap') await invoke('resize-pane', '-Z', '-t', dest)
        break
      }
      case 'rename':
        if (
          typeof m.window !== 'string' ||
          typeof m.name !== 'string' ||
          !m.name.trim() ||
          m.name.length > 48 ||
          /[;\x00-\x1f\x7f]/.test(m.name)
        )
          throw new ControlError('窗口名需为 1 至 48 个字符，不能包含分号或控制字符')
        await invoke('rename-window', '-t', win, '--', m.name.trim())
        break
      case 'close':
        if (typeof m.window !== 'string') throw Error()
        if (windows.length <= 1) throw new ControlError('请保留最后一个窗口')
        await invoke('kill-window', '-t', win)
        break
      default:
        throw Error()
    }
    return (await inspect()).windows
  }
  function reply(windows: WindowInfo[], error?: string) {
    if (ws.readyState === 1)
      ws.send(Buffer.from(JSON.stringify({ type: 'layout', windows, error } satisfies Layout)))
  }
  return (m: Message) => {
    if (pending >= 3 || !limit()) return reply([], '操作过快，请稍后重试')
    pending++
    queue = queue.then(async () => {
      try {
        reply(await act(m))
      } catch (error) {
        if (ws.readyState !== 1) return
        if (error instanceof ControlError) reply([], error.message)
        else {
          log.failure('tmux.action_failed', error)
          reply([], '终端操作失败，请刷新窗口列表后重试')
        }
      } finally {
        pending--
      }
    })
  }
}
const api = { controls }
export type API = typeof api
module.exports = api
