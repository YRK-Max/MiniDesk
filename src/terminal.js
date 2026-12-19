const { redact } = require('./security/redact')
const pty = require('node-pty')
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.floor(Number(v) || 0)))
function terminal(c, tmux) {
  let p
  c.on('message', (raw) => {
    if (c.readyState !== 1) return
    try {
      const m = JSON.parse(raw)
      if (m.type === 'resize') {
        const cols = clamp(m.cols, 10, 500),
          rows = clamp(m.rows, 3, 200)
        if (p) return p.resize(cols, rows)
        const env = {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          LANG: 'en_US.UTF-8',
        }
        delete env.TMUX
        delete env.TMUX_PANE
        p = pty.spawn(
          tmux.executable,
          ['-L', tmux.socket, 'new-session', '-A', '-s', tmux.session],
          {
            cols,
            rows,
            cwd: env.HOME,
            env,
            name: 'xterm-256color',
          }
        )
        p.onData((chunk) => {
          if (c.bufferedAmount > 4000000) c.terminate()
          else if (c.readyState === 1) c.send(redact(chunk))
        })
        p.onExit(() => {
          p = null
          c.close(4000)
        })
      } else if (m.type === 'input' && typeof m.text === 'string') p?.write(m.text)
    } catch {
      c.close(1011)
    }
  })
  c.on('close', () => {
    try {
      p?.kill()
    } catch {}
  })
}

module.exports = { terminal }
