const { redact } = require('./security/redact')
const { windows } = require('./platform')
const os = require('node:os')
const pty = require('node-pty')
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.floor(Number(v) || 0)))
function terminal(c, backend) {
  let p, scroll, sessions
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
          LANG: process.platform === 'linux' ? 'C.UTF-8' : 'en_US.UTF-8',
        }
        delete env.TMUX
        delete env.TMUX_PANE
        p = pty.spawn(
          backend.executable,
          windows
            ? ['-NoLogo']
            : [
                '-L',
                backend.socket,
                ...require('./tmux-sessions').attach(backend.session, m.resume),
              ],
          {
            cols,
            rows,
            cwd: os.homedir(),
            env,
            name: 'xterm-256color',
          }
        )
        if (!windows) {
          scroll = require('./tmux-scroll').tmuxScroll(c, p, backend)
          sessions = require('./tmux-sessions').sessions(c, p, backend)
        }
        p.onData((chunk) => {
          if (c.bufferedAmount > 4000000) c.terminate()
          else if (c.readyState === 1) c.send(redact(chunk))
        })
        p.onExit(() => {
          p = null
          c.close(4000)
        })
      } else if (m.type === 'sessions') void sessions?.(m)
      else if (m.type === 'scroll' || m.type === 'find') scroll?.(m)
      else if (m.type === 'input' && typeof m.text === 'string') p?.write(m.text)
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
