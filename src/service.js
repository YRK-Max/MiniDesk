const http = require('node:http')
const { WebSocketServer } = require('ws')
const { createAuth } = require('./auth')
const { createSource } = require('./security/source')
const { bucket } = require('./security/limits')
const { serve } = require('./assets')
const { createMetrics } = require('./metrics.cts')
const { stream } = require('./browser/frames.cts')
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
}) {
  const url = new URL(origin)
  const secure = url.protocol === 'https:'
  if (!secure && url.hostname !== '127.0.0.1') throw Error('HTTP only permitted on loopback')
  const source = createSource(secure)
  const metrics = createMetrics()
  const auth = createAuth({
    ...security,
    connection(session) {
      const clients = [...ws.clients].filter((c) => c.session === session && c.readyState === 1)
      const view = clients.find((c) => c.previewReady)
      const { fps, kbps, ackMs } = metrics.snapshot([], false, false)
      return {
        mode: session.edge?.mode ?? (secure ? 'proxy' : 'local'),
        verified: session.edge ? session.edge.source.verified() : secure ? source.verified() : null,
        terminal: clients.some((c) => c.route === '/desk/term'),
        preview: view ? { fps, kbps, ackMs, profile: view.profile() } : null,
      }
    },
    readMetrics: (long) => metrics.snapshot(ws.clients, long),
    localPort: url.port,
    remote,
    secure,
    workspace: {
      miSans: !!miSans,
      terminalName: require('./platform').terminalName,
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
  let files = require('./files').createFiles(auth, fileRoots)
  const policy = (address) =>
    "default-src 'none'; script-src 'self'; font-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob:; connect-src 'self' " +
    address.replace(/^http/, 'ws') +
    "; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  const ws = new WebSocketServer({ noServer: true, maxPayload: 131072 })
  const server = http.createServer(async (req, res) => {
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
    if (req.method === 'GET' && serve(req.url, res)) return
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
      console.error('Account request failed', err.code || err.name)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  const serviceList = () =>
    JSON.stringify({
      type: 'services',
      list: services.map(({ port, name, quick }) => ({ port, name, quick })),
    })
  // Isolate a failed handler to its own socket, including asynchronous startup errors.
  async function startChannel(socket, start, code) {
    try {
      await start(socket)
    } catch (error) {
      metrics.failure('channel')
      console.error('Channel startup failed', error?.code || error?.name)
      socket.close(code)
    }
  }
  function preview(socket) {
    socket.on('message', function startBrowser(raw) {
      if (socket.readyState !== 1) return
      let m
      try {
        m = JSON.parse(raw)
      } catch {
        return socket.close(1008)
      }
      if (m?.type !== 'chrome') return socket.close(1008)
      socket.off('message', startBrowser)
      const frames = stream(socket, metrics, m.protocol === 2)
      frames.setQuality(m.quality)
      socket.profile = frames.quality
      socket.previewReady = true
      socket.send(serviceList())
      startChannel(
        socket,
        () => browser.attach(socket, { width: m.width, height: m.height }, frames),
        4010
      )
    })
  }
  const handlers = new Map([
    ['/desk/term', terminal],
    ['/desk/view', browser ? preview : null],
  ])
  server.on('upgrade', (req, s, head) => {
    const expected = req.edge?.origin || origin
    const session = auth.get(req),
      handle = handlers.get(req.url)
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
        if (!messages() || !bytes(raw.length)) {
          auth.audit('连接频率受限', session)
          c.close(1008)
        }
      })
      c.route = req.url
      c.session = session
      c.on('error', () => c.terminate())
      startChannel(c, () => handle(c), 1011)
    })
  })
  let shutdown = Promise.resolve()
  function update(next, modules, editor) {
    const changed = JSON.stringify(services) !== JSON.stringify(next.services)
    // The browser address resolver holds this array, including during active tab sessions.
    services.splice(0, services.length, ...next.services)
    handlers.set('/desk/term', modules.terminal)
    handlers.set('/desk/view', modules.browser ? preview : null)
    const rootsChanged = JSON.stringify(fileRoots) !== JSON.stringify(modules.fileRoots)
    if (rootsChanged) {
      files.stop()
      fileRoots = modules.fileRoots
      files = require('./files').createFiles(auth, fileRoots)
    }
    if (!browser && modules.browser) browser = modules.browser(shutdown)
    for (const client of ws.clients) {
      if (!handlers.get(client.route)) {
        client.removeAllListeners('message')
        client.close(4004)
      } else if (changed && client.previewReady && client.readyState === 1)
        client.send(serviceList())
    }
    if (browser && !modules.browser) {
      shutdown = Promise.all([
        shutdown,
        browser.shutdown().catch(() => console.error('Chrome shutdown failed')),
      ]).then(() => {})
      browser = null
    }
    auth.update(next, editor, rootsChanged)
  }
  let ticks = 0
  const timer = setInterval(() => {
    metrics.sample()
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
    startRemote: () => remote.bind(server, auth.revokeEdge),
    checkProxy: () => source.check(origin),
  }
}
module.exports = { createService }
