import type { IPty } from 'node-pty'
import type { TerminalSocket, Backend } from './terminal.cts'
export type PaneBounds = { left: number; top: number; right: number; bottom: number }
export type PaneState = {
  panes: PaneBounds[]
  pane: string
  history: number
  offset: number
  rows: number
  mode: string
  alternate: boolean
  app: boolean
  x: number
  y: number
}
export type Scroll = { type: 'scroll'; pane?: unknown; fraction?: unknown }
const { promisify }: typeof import('node:util') = require('node:util')
const { execFile }: typeof import('node:child_process') = require('node:child_process')
const run = promisify(execFile)
const fields = [
  'client_pid',
  'pane_id',
  'history_size',
  'scroll_position',
  'pane_height',
  'pane_mode',
  'alternate_on',
  'mouse_any_flag',
  'pane_left',
  'pane_top',
  'pane_width',
  'status-position',
  'status',
  'window_zoomed_flag',
]
// Expand the current window in the same client snapshot as the scroll position.
const format =
  fields.map((k) => '#{' + k + '}').join(':') +
  ':#{P:#{pane_left}/#{pane_top}/#{pane_width}/#{pane_height};}'
function bounds(layout: string, statusRows: number): PaneBounds[] {
  return layout
    .split(';')
    .filter(Boolean)
    .map((entry) => {
      const [left, y, width, height] = entry.split('/').map(Number)
      const top = y + statusRows
      return { left, top, right: left + width, bottom: top + height }
    })
}

// Resolve the pane from the PTY's tmux client. Never take a command target from the browser.
function tmuxScroll(ws: TerminalSocket, pty: Pick<IPty, 'pid'>, { executable, socket }: Backend) {
  let timer: NodeJS.Timeout | undefined,
    busy = false,
    queued: Scroll | undefined,
    closed = false
  const invoke = async (...args: string[]) =>
    (await run(executable, ['-L', socket, ...args], { timeout: 1600, maxBuffer: 65536 })).stdout
  async function inspect(): Promise<PaneState | undefined> {
    const list = await invoke('list-clients', '-F', format)
    const row = list.split('\n').find((line) => line.startsWith(pty.pid + ':'))
    if (!row) return
    const [
      ,
      pane,
      size,
      position,
      height,
      mode,
      alt,
      mouse,
      left,
      top,
      width,
      statusPosition,
      status,
      zoomed,
      layout,
    ] = row.split(':')
    if (!/^%\d+$/.test(pane) || !Number(height)) return
    const statusRows = statusPosition === 'top' ? (status === 'on' ? 1 : Number(status) || 0) : 0
    return {
      panes: zoomed === '1' || !layout ? [] : bounds(layout, statusRows),
      pane,
      history: Number(size) || 0,
      offset: Number(position) || 0,
      rows: Number(height),
      mode,
      alternate: alt === '1',
      app: !mode && alt === '1' && mouse === '1',
      x: Number(left) + Number(width) / 2,
      y: Number(top) + Number(height) / 2,
    }
  }
  async function seek(state: PaneState, fraction: number) {
    const { pane, mode, history, offset } = state
    if (!history || (mode && mode !== 'copy-mode')) return
    const target = Math.round((1 - fraction) * history)
    if (!target) {
      if (mode) await invoke('send-keys', '-t', pane, '-X', 'cancel')
      return
    }
    const delta = target - offset
    if (!delta) return
    const enter = mode ? [] : ['copy-mode', '-e', '-t', pane, ';']
    await invoke(
      ...enter,
      'send-keys',
      '-t',
      pane,
      '-N',
      String(Math.abs(delta)),
      '-X',
      delta > 0 ? 'scroll-up' : 'scroll-down'
    )
  }
  function schedule() {
    if (!closed && !busy && !timer && queued) timer = setTimeout(flush, 55)
  }
  async function flush() {
    timer = undefined
    busy = true
    const msg = queued
    queued = undefined
    try {
      let state = await inspect()
      if (!state || closed) return
      if (
        msg?.pane === state.pane &&
        typeof msg.fraction === 'number' &&
        Number.isFinite(msg.fraction) &&
        msg.fraction >= 0 &&
        msg.fraction <= 1
      ) {
        await seek(state, msg.fraction)
        state = await inspect()
      }
      if (!closed && state && ws.readyState === 1) ws.send(Buffer.from(JSON.stringify(state)))
    } catch {
      // The PTY can detach or change panes between requests. Keep terminal input independent.
    } finally {
      busy = false
      schedule()
    }
  }
  ws.once('close', () => {
    closed = true
    clearTimeout(timer)
  })
  return (msg: Scroll) => {
    if (closed || ws.readyState !== 1) return
    if (!queued || msg.fraction !== undefined) queued = msg
    schedule()
  }
}
const api = { tmuxScroll }
export type API = typeof api
module.exports = api
