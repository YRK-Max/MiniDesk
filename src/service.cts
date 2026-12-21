const { log }: import('./log.cts').API = require('./log.cts')
import type { IncomingMessage } from 'node:http'
import type { Config } from './config.cts'
import type { Session, AuthOptions } from './auth.cts'
import type { Edge } from './remote/edge.cts'
import type { FrameStream } from './browser/frames.cts'
import type { RawData } from 'ws'
const { terminalName }: import('./platform.cts').API = require('./platform.cts')
const { createFiles }: import('./files/index.cts').API = require('./files/index.cts')
type Browser = ReturnType<import('./browser/index.cts').API['createBrowser']>
type Options = {
  origin: string
  trial?: boolean
  remote?: ReturnType<import('./remote/index.cts').API['createRemote']> | null
  miSans?: Buffer | null
  services?: Config['services']
  deviceName?: string
  fontSize?: number
  terminal: ((client: Client) => void) | null
  browser?: Browser | null
  security: Pick<AuthOptions, 'preferences' | 'store' | 'idleMs' | 'ttlMs' | 'maxSessions'>
  fileRoots?: Config['files']['roots']
}
export type Modules = {
  terminal: Options['terminal']
  browser: ((shutdown?: Promise<void>) => Browser) | null
  fileRoots: Config['files']['roots']
}
function asBuffer(raw: RawData) {
  return Buffer.isBuffer(raw) ? raw : Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw)
}
const { connection: reportConnection }: import('./connection.cts').API = require('./connection.cts')
const { readMessage }: import('./channel.cts').API = require('./channel.cts')
const http: typeof import('node:http') = require('node:http')
const { WebSocketServer, WebSocket }: typeof import('ws') = require('ws')
class Client extends WebSocket {
  declare session: Session
  declare route: string
  declare preview?: FrameStream['preview']
}
const { createAuth }: import('./auth.cts').API = require('./auth.cts')
const { createSource }: import('./security/source.cts').API = require('./security/source.cts')
const { bucket }: import('./security/limits.cts').API = require('./security/limits.cts')
const { serve }: import('./assets.cts').API = require('./assets.cts')
const { createMetrics }: import('./metrics.cts').API = require('./metrics.cts')
const { stream }: import('./browser/frames.cts').API = require('./browser/frames.cts')
function createService({
  origin,
  trial = false,
  remote,
  miSans,
  services = [],
  deviceName = 'MiniDesk',
  fontSize = 15,
  terminal,
  browser,
  security,
  fileRoots = [],
}: Options) {
  const url = new URL(origin)
  const secure = url.protocol === 'https:'
  if (!secure && url.hostname !== '127.0.0.1') throw Error('HTTP only permitted on loopback')
  const source = createSource(secure)
  const metrics = createMetrics()
  const auth = createAuth({
    ...security,
    connection(session) {
      return reportConnection(session, ws.clients, secure ? source.verified() : null)
    },
    readMetrics: (long) => metrics.snapshot(ws.clients, long),
    localPort: url.port,
    remote,
    secure,
    workspace: {
      miSans: !!miSans,
      terminalName: terminalName,
      deviceName,
      fontSize,
      terminal: !!terminal,
      browser: !!browser,
      files: fileRoots.length > 0,
    },
    onRevoke(session) {
      files.revoke(session)
      for (const s of ws.clients)
        if (s.session === session) {
          s.removeAllListeners('message')
          s.close(4001)
        }
    },
  })
  let files = createFiles(auth, fileRoots)
  const policy = (address: string) =>
    "default-src 'none'; script-src 'self'; font-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self' " +
    address.replace(/^http/, 'ws') +
    "; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  const ws = new WebSocketServer<typeof Client>({
    WebSocket: Client,
    noServer: true,
    maxPayload: 131072,
  })
  const server = http.createServer(async (req: IncomingMessage & { edge?: Edge }, res) => {
    if (!req.url) return res.writeHead(400).end()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (trial && req.url === '/desk/check') res.setHeader('X-MiniDesk-Trial', '1')
    const expected = req.edge?.origin || origin
    const clientSource = req.edge?.source || source
    res.setHeader('Content-Security-Policy', policy(expected))
    const fail = () => res.writeHead(403).end()
    if (req.headers.host !== new URL(expected).host) return fail()
    clientSource.observe(req)
    if (req.method === 'GET' && req.url.startsWith('/desk/download/')) {
      if (!fileRoots.length) return fail()
      if (
        req.headers['sec-fetch-site'] &&
        req.headers['sec-fetch-site'] !== 'same-origin' &&
        req.headers['sec-fetch-site'] !== 'none'
      )
        return fail()
      return files.handle(req, res)
    }
    if (req.method === 'GET' && req.url === '/desk/terminal-font.woff2') {
      if (!miSans || !auth.get(req)) return fail()
      res.writeHead(200, {
        'Content-Type': 'font/woff2',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      return res.end(miSans)
    }
    if (req.method === 'GET' && serve(req.url, res, req.headers)) return
    if (req.method !== 'POST' || req.headers.origin !== expected) return fail()
    if (!req.url.startsWith('/desk/')) return fail()
    try {
      if (
        !fileRoots.length &&
        (req.url.startsWith('/desk/files/') || req.url === '/desk/files-enable')
      )
        return fail()
      if (req.url.startsWith('/desk/files/')) return await files.handle(req, res)
      await auth.api(req, res, clientSource.get(req))
    } catch (err) {
      log.failure('account.request_failed', err)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  const serviceList = () =>
    JSON.stringify({
      type: 'services',
      list: services.map(({ port, name, quick }) => ({ port, name, quick })),
    } satisfies import('./browser/messages.cts').BrowserEvent<'services'>)
  // Isolate a failed handler to its own socket, including asynchronous startup errors.
  async function startChannel(socket: Client, start: (client: Client) => unknown, code: number) {
    try {
      await start(socket)
    } catch (error) {
      metrics.failure('channel')
      log.failure('channel.start_failed', error)
      socket.close(code)
    }
  }
  function preview(socket: Client) {
    socket.on('message', function startBrowser(raw) {
      if (socket.readyState !== 1) return
      let m
      try {
        m = readMessage(asBuffer(raw))
      } catch {
        return socket.close(1008)
      }
      const current = browser
      if (!current) return socket.close(4004)
      if (m?.type !== 'chrome') return socket.close(1008)
      socket.off('message', startBrowser)
      const frames = stream(socket, metrics, m.protocol === 2)
      frames.setQuality(m.quality)
      socket.preview = frames.preview
      socket.send(serviceList())
      startChannel(
        socket,
        () => current.attach(socket, { width: m.width, height: m.height }, frames),
        4010
      )
    })
  }
  const handlers = new Map([
    ['/desk/term', terminal],
    ['/desk/view', browser ? preview : null],
  ])
  server.on('upgrade', (req: IncomingMessage & { edge?: Edge }, s, head) => {
    const route = req.url ?? ''
    const expected = req.edge?.origin || origin
    const session = auth.get(req),
      handle = handlers.get(route)
    if (
      !session ||
      !handle ||
      req.headers.origin !== expected ||
      req.headers.host !== new URL(expected).host
    )
      return s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    if (!session.connect() || [...ws.clients].filter((c) => c.session === session).length >= 8)
      return s.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n')
    ws.handleUpgrade(req, s, head, (c) => {
      const messages = bucket(240, 480),
        bytes = bucket(6 * 1024 * 1024, 24 * 1024 * 1024)
      c.on('message', (raw) => {
        if (!auth.valid(session)) return c.close(4001)
        if (!messages() || !bytes(asBuffer(raw).length)) {
          auth.audit('连接频率受限', session)
          c.close(1008)
        }
      })
      c.route = route
      c.session = session
      c.on('error', () => c.terminate())
      startChannel(c, () => handle(c), 1011)
    })
  })
  let shutdown = Promise.resolve()
  function update(next: Config, modules: Modules, editor: Session) {
    const changed = JSON.stringify(services) !== JSON.stringify(next.services)
    // The browser address resolver holds this array, including during active tab sessions.
    services.splice(0, services.length, ...next.services)
    handlers.set('/desk/term', modules.terminal)
    handlers.set('/desk/view', modules.browser ? preview : null)
    const rootsChanged = JSON.stringify(fileRoots) !== JSON.stringify(modules.fileRoots)
    if (rootsChanged) {
      files.stop()
      fileRoots = modules.fileRoots
      files = createFiles(auth, fileRoots)
    }
    if (!browser && modules.browser) browser = modules.browser(shutdown)
    for (const client of ws.clients) {
      if (!handlers.get(client.route)) {
        client.removeAllListeners('message')
        client.close(4004)
      } else if (changed && client.preview && client.readyState === 1) client.send(serviceList())
    }
    if (browser && !modules.browser) {
      shutdown = Promise.all([
        shutdown,
        browser.shutdown().catch((err) => log.failure('browser.shutdown_failed', err)),
      ]).then(() => {})
      browser = null
    }
    auth.update(next, editor, rootsChanged)
  }
  let ticks = 0
  const timer = setInterval(() => {
    metrics.sample()
    for (const client of ws.clients) client.preview?.sample()
    auth.expire()
    if (++ticks % 10) return
    for (const s of ws.clients) {
      if (s.session.expires <= Date.now()) s.close(4001)
      else if (s.readyState === 1) s.ping()
    }
  }, 1000)
  timer.unref()
  async function stop() {
    clearInterval(timer)
    const closing = remote?.stop()
    files.stop()
    const closed = new Promise((resolve) => server.close(resolve))
    for (const c of ws.clients) c.close(1001)
    ws.close()
    await Promise.all([closing, closed, shutdown, browser?.shutdown()])
    auth.close()
  }
  return {
    server,
    stop,
    update,
    startRemote: () => remote?.bind(server, auth.revokeEdge),
    checkProxy: () => source.check(origin),
  }
}
const api = { createService }
export type API = typeof api
module.exports = api
