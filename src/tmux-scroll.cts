import type { IPty } from 'node-pty'
import type { TerminalSocket, Backend } from './terminal.cts'
type Scroll = { type: 'scroll'; pane?: unknown; fraction?: unknown }
type Find = { type: 'find'; query: unknown; id: unknown }
type SearchResult = {
  type: 'found'
  id: number
  pane?: string
  matches: { text: string; fraction: number }[]
  more?: boolean
  error?: string
}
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
]
const format = fields.map((k) => '#{' + k + '}').join(':')

// Resolve the pane from the PTY's tmux client. Never take a command target from the browser.
function tmuxScroll(ws: TerminalSocket, pty: Pick<IPty, 'pid'>, { executable, socket }: Backend) {
  let timer: NodeJS.Timeout | undefined,
    busy = false,
    queued: Scroll | undefined,
    closed = false
  const invoke = async (...args: string[]) =>
    (await run(executable, ['-L', socket, ...args], { timeout: 1600, maxBuffer: 65536 })).stdout
  async function inspect() {
    const list = await invoke('list-clients', '-F', format)
    const row = list.split('\n').find((line) => line.startsWith(pty.pid + ':'))
    if (!row) return
    const [, pane, size, position, height, mode, alt, mouse, left, top, width] = row.split(':')
    if (!/^%\d+$/.test(pane) || !Number(height)) return
    return {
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
  async function seek(state: NonNullable<Awaited<ReturnType<typeof inspect>>>, fraction: number) {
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
  // User text stays in this process. It never becomes a tmux argument or command.
  const { bucket }: import('./security/limits.cts').API = require('./security/limits.cts')
  const allowSearch = bucket(2, 4)
  let searching = false
  async function find(msg: Find) {
    if (
      typeof msg.query !== 'string' ||
      !msg.query.trim() ||
      msg.query.length > 128 ||
      typeof msg.id !== 'number' ||
      !Number.isSafeInteger(msg.id)
    )
      return
    const response: SearchResult = { type: 'found', id: msg.id, matches: [] }
    if (searching || !allowSearch()) {
      response.error = '搜索过于频繁，请稍后重试。'
      ws.send(Buffer.from(JSON.stringify(response)))
      return
    }
    searching = true
    try {
      const state = await inspect()
      if (!state || closed) throw Error()
      const { pane, history, rows } = state
      const limit = Math.min(history, 5000)
      const { stdout } = await run(
        executable,
        ['-L', socket, 'capture-pane', '-p', '-t', pane, '-S', String(-limit)],
        { maxBuffer: 8 * 1024 * 1024, timeout: 3000 }
      )
      if (closed || (await inspect())?.pane !== pane) throw Error()
      const lines = stdout.split('\n')
      const { redact }: import('./security/redact.cts').API = require('./security/redact.cts')
      const needle = msg.query.toLowerCase()
      response.pane = pane
      for (let i = lines.length - 1; i >= 0; i--) {
        const text = redact(lines[i])
        const pos = text.toLowerCase().indexOf(needle)
        if (pos < 0) continue
        if (response.matches.length === 100) {
          response.more = true
          break
        }
        const offset = Math.min(history, Math.max(0, limit - i + Math.floor(rows / 2)))
        response.matches.push({
          text: text.slice(Math.max(0, pos - 36), pos + needle.length + 60),
          fraction: history ? 1 - offset / history : 1,
        })
      }
    } catch {
      response.error = '无法读取当前窗格历史，请稍后重试。'
    } finally {
      searching = false
      if (!closed && ws.readyState === 1) ws.send(Buffer.from(JSON.stringify(response)))
    }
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
  return (msg: Scroll | Find) => {
    if (closed || ws.readyState !== 1) return
    if (msg.type === 'find') {
      void find(msg)
      return
    }
    if (!queued || msg.fraction !== undefined) queued = msg
    schedule()
  }
}
const api = { tmuxScroll }
export type API = typeof api
module.exports = api
