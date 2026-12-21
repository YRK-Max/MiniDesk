import type { RemoteConfig } from './config.cts'
import type { Server } from 'node:http'
export type Check = {
  https: boolean
  ws: boolean
  time: number
  source?: boolean
  sourceHint?: string
}
export type Edge = ReturnType<typeof edge>['entry']
const http: typeof import('node:http') = require('node:http')
const { randomUUID }: typeof import('node:crypto') = require('node:crypto')
const { WebSocket, WebSocketServer }: typeof import('ws') = require('ws')
const { createSource }: import('../security/source.cts').API = require('../security/source.cts')
// Verify both transports through the configured public hostname. No login cookies leave the host.
function edge(config: RemoteConfig, server: Server, probeOnly = false) {
  const { origin, ingress } = config,
    host = new URL(origin).host
  const source = createSource(true)
  const entry = { origin, source, mode: config.mode, active: true }
  const probes = new WebSocketServer({ noServer: true, maxPayload: 128 })
  let challenge: string | undefined,
    answer: string | undefined,
    inProgress: Promise<Check> | null = null,
    controller: AbortController | undefined
  const listener = http.createServer((req, res) => {
    if (!entry.active || req.headers.host !== host) return res.writeHead(403).end()
    if (req.method === 'GET' && challenge && req.url === challenge) {
      res.setHeader('Cache-Control', 'no-store')
      return res.writeHead(204, { 'X-MiniDesk-Probe': answer }).end()
    }
    if (probeOnly) return res.writeHead(403).end()
    Object.assign(req, { edge: entry })
    server.emit('request', req, res)
  })
  listener.on('upgrade', (req, s, head) => {
    if (!entry.active || req.headers.host !== host || req.headers.origin !== origin)
      return s.destroy()
    if (challenge && req.url === challenge)
      return probes.handleUpgrade(req, s, head, (ws) => ws.close(1000, answer))
    if (probeOnly) return s.destroy()
    Object.assign(req, { edge: entry })
    server.emit('upgrade', req, s, head)
  })
  async function check() {
    const status: Check = { https: false, ws: false, time: Date.now() }
    challenge = '/desk/probe/' + randomUUID()
    answer = randomUUID()
    const current = (controller = new AbortController())
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(8000)])
    try {
      const r = await fetch(origin + challenge, { redirect: 'error', signal })
      await r.body?.cancel()
      status.https = r.status === 204 && r.headers.get('x-minidesk-probe') === answer
      if (status.https && entry.active) {
        status.ws = await new Promise<boolean>((resolve) => {
          const ws = new WebSocket(origin.replace(/^https:/, 'wss:') + challenge, {
            origin,
            handshakeTimeout: 5000,
            maxPayload: 128,
          })
          const timer = setTimeout(() => {
            ws.terminate()
            resolve(false)
          }, 6000)
          ws.on('error', () => resolve(false))
          ws.on('close', (code, text) => {
            clearTimeout(timer)
            resolve(code === 1000 && text.toString() === answer)
          })
          current.signal.addEventListener('abort', () => ws.terminate(), { once: true })
        })
        if (entry.active && !probeOnly) {
          status.sourceHint = await source.check(origin, 0)
          status.source = source.verified()
        }
      }
    } catch {
    } finally {
      challenge = answer = controller = undefined
    }
    return status
  }
  return {
    entry,
    promote() {
      probeOnly = false
    },
    listen: () =>
      new Promise<void>((resolve, reject) =>
        listener.once('error', reject).listen(ingress, '127.0.0.1', resolve)
      ),
    check: () =>
      (inProgress ??= check().finally(() => {
        inProgress = null
      })),
    close() {
      entry.active = false
      controller?.abort()
      listener.close()
      listener.closeAllConnections()
      for (const ws of probes.clients) ws.terminate()
      probes.close()
    },
  }
}
const api = { edge }
export type API = typeof api
module.exports = api
