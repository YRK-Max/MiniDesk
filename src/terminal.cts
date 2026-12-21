import type { IPty } from 'node-pty'
import type { Channel } from './channel.cts'
const { readMessage }: import('./channel.cts').API = require('./channel.cts')
const {
  sessions: createSessions,
  attach,
}: import('./tmux-sessions.cts').API = require('./tmux-sessions.cts')
const { tmuxScroll }: import('./tmux-scroll.cts').API = require('./tmux-scroll.cts')
export type Backend = { executable: string; socket: string; session: string }
export type TerminalSocket = Channel & {
  terminate(): void
  on(event: 'close', fn: () => void): void
}
const { redact }: import('./security/redact.cts').API = require('./security/redact.cts')
const { windows }: { windows: boolean } = require('./platform')
const os: typeof import('node:os') = require('node:os')
const pty: typeof import('node-pty') = require('node-pty')
const clamp = (v: unknown, a: number, b: number) =>
  Math.max(a, Math.min(b, Math.floor(Number(v) || 0)))
function terminal(c: TerminalSocket, backend: Backend) {
  let p: IPty | null = null,
    scroll: ReturnType<typeof tmuxScroll> | undefined,
    sessions: ReturnType<typeof createSessions> | undefined
  c.on('message', (raw) => {
    if (c.readyState !== 1) return
    try {
      const m = readMessage(raw)
      if (!m) return
      if (m.type === 'resize') {
        const cols = clamp(m.cols, 10, 500),
          rows = clamp(m.rows, 3, 200)
        if (p) return p.resize(cols, rows)
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          LANG: process.platform === 'linux' ? 'C.UTF-8' : 'en_US.UTF-8',
        }
        delete env.TMUX
        delete env.TMUX_PANE
        p = pty.spawn(
          backend.executable,
          windows ? ['-NoLogo'] : ['-L', backend.socket, ...attach(backend.session, m.resume)],
          {
            cols,
            rows,
            cwd: os.homedir(),
            env,
            name: 'xterm-256color',
          }
        )
        if (!windows) {
          scroll = tmuxScroll(c, p, backend)
          sessions = createSessions(c, p, backend)
        }
        p.onData((chunk) => {
          if (c.bufferedAmount > 4000000) c.terminate()
          else if (c.readyState === 1) c.send(redact(chunk))
        })
        p.onExit(() => {
          p = null
          c.close(4000)
        })
      } else if (m.type === 'sessions')
        void sessions?.({ type: m.type, op: m.op, id: m.id, name: m.name })
      else if (m.type === 'scroll') scroll?.({ type: m.type, pane: m.pane, fraction: m.fraction })
      else if (m.type === 'find') scroll?.({ type: m.type, query: m.query, id: m.id })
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

const api = { terminal }
export type API = typeof api
module.exports = api
