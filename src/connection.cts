import type { Quality } from './browser/quality.cts'
export type Mode = import('./remote/config.cts').RemoteConfig['mode'] | 'local'
type Session = { edge?: { mode: Mode; source: { verified(): boolean } } }
type Client = {
  session: Session
  readyState: number
  route: string
  preview?: ReturnType<typeof previewMetrics>
}
const counters = () => ({ frames: 0, bytes: 0, acks: 0, delay: 0 })
const round = (n: number) => Math.round(n * 10) / 10

// Keep only five samples per stream. A reconnect starts with a fresh window.
function previewMetrics(profile: () => Quality, now = () => performance.now()) {
  let start = now(),
    active = counters()
  const samples: (ReturnType<typeof counters> & { ms: number })[] = []
  return {
    sent(bytes: number) {
      active.frames++
      active.bytes += bytes
    },
    acknowledged(ms: number) {
      active.acks++
      active.delay += ms
    },
    sample() {
      const end = now()
      if (end <= start) return
      samples.push({ ...active, ms: end - start })
      if (samples.length > 5) samples.shift()
      active = counters()
      start = end
    },
    read() {
      let frames = 0,
        bytes = 0,
        acks = 0,
        delay = 0,
        ms = 0
      for (const s of samples) {
        frames += s.frames
        bytes += s.bytes
        acks += s.acks
        delay += s.delay
        ms += s.ms
      }
      return {
        fps: ms ? round((frames * 1000) / ms) : null,
        kbps: ms ? round((bytes * 8) / ms) : null,
        ackMs: acks ? round(delay / acks) : null,
        profile: profile(),
      }
    },
  }
}
function connection(session: Session, clients: Iterable<Client>, verified: boolean | null) {
  let terminal = false,
    preview = null
  for (const c of clients) {
    if (c.session !== session || c.readyState !== 1) continue
    if (c.route === '/desk/term') terminal = true
    if (c.route === '/desk/view' && c.preview) preview = c.preview.read()
  }
  const mode: Mode = session.edge?.mode ?? (verified === null ? 'local' : 'proxy')
  return {
    mode,
    verified: session.edge ? session.edge.source.verified() : verified,
    terminal,
    preview,
  }
}
export type ConnectionReport = ReturnType<typeof connection>
const api = { connection, previewMetrics }
export type API = typeof api
module.exports = api
