const run = require('node:util').promisify(require('node:child_process').execFile)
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
function tmuxScroll(ws, pty, { executable, socket }) {
  let timer,
    busy = false,
    queued,
    closed = false
  const invoke = async (...args) =>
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
      app: !mode && alt === '1' && mouse === '1',
      x: Number(left) + Number(width) / 2,
      y: Number(top) + Number(height) / 2,
    }
  }
  async function seek(state, fraction) {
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
    timer = null
    busy = true
    const msg = queued
    queued = null
    try {
      let state = await inspect()
      if (!state || closed) return
      if (
        msg.pane === state.pane &&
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
  return (msg) => {
    if (closed || ws.readyState !== 1) return
    if (!queued || msg.fraction !== undefined) queued = msg
    schedule()
  }
}
module.exports = { tmuxScroll }
