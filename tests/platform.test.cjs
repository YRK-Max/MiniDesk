const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { windows, localPath, inside, candidates } = require('../src/platform.cts')
const { headless, checkListeners } = require('../src/browser/chrome-process.cts')
const { hostKey } = require('../src/browser/input.cts')
const { defaults, tools } = require('../src/config.cts')
const { terminal } = require('../src/terminal.cts')
const { unit } = require('../scripts/systemd')

test('local Windows paths and case-insensitive directory boundaries', () => {
  for (const p of ['C:\\Users\\Demo\\共享', 'd:/my files']) assert.ok(localPath(p, 'win32'))
  for (const p of [
    '/tmp',
    'C:relative',
    '\\\\server\\share',
    'C:\\a:file',
    'C:/dir./sub',
    'D:/test"',
    'C:/a\nb',
  ])
    assert.ok(!localPath(p, 'win32'))
  assert.ok(inside('C:/State', 'c:\\STATE\\profile', path.win32))
  assert.ok(!inside('C:/State', 'D:/State', path.win32))
  assert.ok(!inside('C:/State', 'C:/State2', path.win32))
  assert.ok(!localPath('C:/data', 'linux'))
})
test('discover platform programs and select browser mode', () => {
  assert.match(
    candidates('chrome', 'win32', { LOCALAPPDATA: 'D:\\Test' })[0],
    /Google.*chrome\.exe$/
  )
  assert.match(candidates('powershell', 'win32', {})[0], /pwsh\.exe$/)
  assert.ok(candidates('chrome', 'linux', { PATH: '/custom/bin' }).includes('/custom/bin/chromium'))
  assert.ok(headless('linux', {}))
  assert.ok(!headless('linux', { WAYLAND_DISPLAY: 'wayland-0' }))
  assert.ok(!headless('win32', {}))
  for (const platform of ['linux', 'win32'])
    assert.equal(hostKey('Meta+Shift+z', platform), 'Control+Shift+z')
  assert.equal(hostKey('Meta+a', 'darwin'), 'Meta+a')
  assert.equal(hostKey('Control+Enter', 'darwin'), 'Control+Enter')
})
test('reject empty or non-local Chrome listeners', () => {
  checkListeners(['n127.0.0.1:5678', 'n[::1]:5678'], 5678)
  for (const list of [[], ['n*:5678'], ['n127.0.0.1:5678', 'n0.0.0.0:5678'], ['n127.0.0.1:1234']])
    assert.throws(() => checkListeners(list, 5678))
})
test('systemd keeps data directory and specifier literals', () => {
  const text = unit({ socket: 'minidesk-example', dir: '/home/test/a b%u' })
  assert.ok(text.includes('Environment="MINIDESK_HOME=/home/test/a b%%u"'))
  assert.match(text, /WantedBy=default.target/)
})
test(
  'real terminal accepts resize and executes a local shell command',
  { timeout: 20000 },
  async (t) => {
    const bin = tools(defaults)
    const socket = 'md-' + randomUUID()
    const ws = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0 })
    terminal(ws, { executable: bin.tmux || bin.powershell, socket, session: 'test' })
    const message = (value) => ws.emit('message', JSON.stringify(value))
    const input = (text) => message({ type: 'input', text })
    t.after(() => {
      ws.readyState = 3
      ws.emit('close')
      if (bin.tmux) spawnSync(bin.tmux, ['-L', socket, 'kill-server'])
    })
    await new Promise((resolve, reject) => {
      let output = '',
        started = false
      ws.close = (code) => reject(Error('terminal closed ' + code))
      ws.send = (chunk) => {
        if (chunk.includes('\x1b[6n')) input('\x1b[1;1R')
        output += chunk
        if (!started) {
          started = true
          message({ type: 'resize', cols: 100, rows: 25 })
          input(windows ? "Write-Output ('MDok' + 1234)\r" : "printf 'MDok%s\\n' 1234\r")
        }
        if (output.includes('MDok1234')) resolve()
      }
      message({ type: 'resize', cols: 80, rows: 20 })
    })
  }
)
