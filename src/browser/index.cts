import type { Payloads, BrowserEvent } from './messages.cts'
import type { BrowserContext, Page, Dialog, FileChooser, Download } from 'playwright-core'
import type { FrameStream } from './frames.cts'
import type { Channel as BrowserSocket, Message } from '../channel.cts'
const { readMessage }: import('../channel.cts').API = require('../channel.cts')
type Viewport = { width?: unknown; height?: unknown }
type BrowserRequest = Message & Viewport
type Owner = {
  socket: BrowserSocket
  select: (page: Page) => Promise<void>
  metadata: () => Promise<void>
  blank: () => void
  warn: (message: string) => void
  dialog: (d: Dialog) => void
  upload: (f: FileChooser) => void
  download: (d: Download) => Promise<void>
}
type Options = Parameters<typeof startChrome>[1] &
  Parameters<typeof createAddress>[0] & { previousShutdown?: Promise<void> }
const {
  redact,
  displayUrl,
}: import('../security/redact.cts').API = require('../security/redact.cts')
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path')
const { startChrome }: import('./chrome-process.cts').API = require('./chrome-process.cts')
const { createAddress }: import('./address.cts').API = require('./address.cts')
const { createCapture }: import('./capture.cts').API = require('./capture.cts')
const { createTransfers }: import('./transfers.cts').API = require('./transfers.cts')
const { createInput }: import('./input.cts').API = require('./input.cts')
const clamp = (n: unknown, a: number, b: number) =>
  Math.max(a, Math.min(b, Math.round(Number(n) || 0)))
function size(m: Viewport) {
  const w = clamp(m.width, 1, 16384),
    h = clamp(m.height, 1, 16384)
  const scale = Math.min(1, 1920 / w, 1200 / h)
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

// The profile and tabs survive WebSocket reconnects. Only one client owns input.
function createBrowser(profile: string, options: Options) {
  const { address, allowed } = createAddress(options)
  let desktop: Awaited<ReturnType<typeof startChrome>> | null = null,
    context: BrowserContext | null = null,
    launching: Promise<BrowserContext> | null = null,
    owner: Owner | null = null,
    current: Page | null | undefined,
    next = 0
  const tabs = new Map<Page, number>()
  const snapshot = path.join(profile, 'minidesk-tabs.json')
  let closing = false,
    saveTimer: NodeJS.Timeout | undefined
  function saveTabs() {
    if (!context || closing) return
    const pages = [...tabs.keys()]
    const state = {
      active: current ? pages.indexOf(current) : -1,
      urls: pages.map((p) => {
        const url = p.url()
        return /^https?:/.test(url) && url.length <= 8192 && displayUrl(url) === url ? url : ''
      }),
    }
    try {
      fs.writeFileSync(snapshot + '.tmp', JSON.stringify(state), { mode: 0o600 })
      fs.renameSync(snapshot + '.tmp', snapshot)
    } catch {
      owner?.warn('标签页状态未能保存')
    }
  }
  function changed() {
    if (closing || !context) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveTabs, 250)
  }
  async function restore(ctx: BrowserContext) {
    let state: { urls?: unknown; active?: unknown } | null
    try {
      state = JSON.parse(fs.readFileSync(snapshot, 'utf8'))
    } catch {
      return
    }
    if (!Array.isArray(state?.urls) || !state.urls.length) return
    const urls = state.urls.slice(0, 24)
    while (ctx.pages().length < urls.length) await ctx.newPage()
    const pages = ctx.pages()
    current = (typeof state.active === 'number' && pages[state.active]) || pages[0]
    for (const [i, url] of urls.entries()) {
      if (
        typeof url === 'string' &&
        /^https?:/.test(url) &&
        !/^https?:\/\/(www\.)?google\.com\/(sorry|search)([/?#]|$)/i.test(url)
      ) {
        pages[i].goto(url, { waitUntil: 'commit', timeout: 30000 }).catch(() => {})
      }
    }
  }

  function register(p: Page) {
    if (tabs.has(p)) return
    if (tabs.size >= 24) {
      p.close().catch(() => {})
      owner?.warn('最多打开 24 个标签页')
      return
    }
    tabs.set(p, ++next)
    p.on('close', () => {
      tabs.delete(p)
      changed()
      if (current === p) {
        current = [...tabs.keys()].at(-1)
        if (current) owner?.select(current)
        else if (owner && !closing) owner.blank()
      }
      owner?.metadata()
    })
    p.on('dialog', (d) => {
      if (owner && p === current) owner.dialog(d)
      else d.dismiss().catch(() => {})
    })
    p.on('download', (d) => {
      if (owner && p === current) owner.download(d)
      else d.cancel().catch(() => {})
    })
    p.on('filechooser', (f) => {
      if (owner && p === current) owner.upload(f)
    })
    p.on('framenavigated', (f) => {
      if (f === p.mainFrame()) {
        changed()
        owner?.metadata()
      }
    })
    p.on('load', () => owner?.metadata())
  }
  async function start() {
    // A rapid disable/enable must not launch two Chrome processes on one profile.
    await options.previousShutdown
    if (closing) throw Error('浏览器正在关闭')
    fs.mkdirSync(profile, { recursive: true, mode: 0o700 })
    const session = await startChrome(profile, options)
    const { ctx, port } = session
    desktop = session
    function permitted(url: string) {
      try {
        return Number(new URL(url).port) !== port && allowed(url)
      } catch {
        return false
      }
    }
    ctx.on('close', () => {
      if (context !== ctx) return
      context = null
      current = null
      tabs.clear()
      owner?.socket.close(4010)
    })
    await ctx.route('**/*', async (r) => {
      try {
        if (permitted(r.request().url())) await r.continue()
        else await r.abort('blockedbyclient')
      } catch {}
    })
    await ctx.routeWebSocket('**/*', async (r) => {
      try {
        if (permitted(r.url())) r.connectToServer()
        else await r.close()
      } catch {}
    })
    await restore(ctx)
    for (const p of ctx.pages()) register(p)
    current = current || ctx.pages()[0]
    ctx.on('page', (p) => {
      register(p)
      if (tabs.has(p)) {
        current = p
        changed()
        owner?.select(p)
      }
    })
    context = ctx
    return ctx
  }
  async function ensure() {
    if (context) return context
    if (!launching)
      launching = start()
        .catch(async (err) => {
          await desktop?.close().catch(() => {})
          desktop = null
          throw err
        })
        .finally(() => {
          launching = null
        })
    return launching
  }
  async function shutdown() {
    saveTabs()
    closing = true
    clearTimeout(saveTimer)
    try {
      if (launching) await launching.catch(() => {})
      await desktop?.close()
    } finally {
      desktop = null
      closing = false
    }
  }
  function attach(socket: BrowserSocket, initial: Viewport, frames: FrameStream) {
    if (owner) owner.socket.close(4003)
    let viewport = size(initial),
      meta = '',
      busy = false,
      queue = Promise.resolve(),
      pendingDialog: Dialog | null = null

    const alive = () => owner === client && socket.readyState === 1
    function send<T extends keyof Payloads>(type: T, data: Payloads[T]) {
      if (alive()) socket.send(JSON.stringify({ type, ...data }))
    }
    function warn(text: string) {
      send('notice', { text })
    }
    async function metadata() {
      if (!alive() || busy) return
      busy = true
      try {
        const list = await Promise.all(
          [...tabs].map(async ([p, id]) => ({
            id,
            url: displayUrl(p.url()).slice(0, 8192),
            title: redact(await p.title().catch(() => '')).slice(0, 100),
          }))
        )
        const state = JSON.stringify({
          type: 'tabs',
          active: current ? tabs.get(current) : undefined,
          list,
        } satisfies BrowserEvent<'tabs'>)
        if (state !== meta && alive()) {
          meta = state
          socket.send(state)
        }
      } finally {
        busy = false
      }
    }

    const capture = createCapture({ frames, alive, warn })
    const input = createInput({ frames, capture, warn, send })
    const transfers = createTransfers({ socket, alive, send, warn, getPage: () => current })
    async function select(p: Page) {
      if (!alive() || !context || !tabs.has(p)) return
      input.release(current)
      current = p
      metadata()
      changed()
      await capture.start(p, viewport, context)
    }
    function blank() {
      context?.newPage().catch(() => warn('无法新建标签页'))
    }
    function dialog(d: Dialog) {
      pendingDialog = d
      send('dialog', {
        kind: d.type(),
        text: d.message().slice(0, 500),
        value: d.defaultValue().slice(0, 500),
      })
    }
    const client = (owner = {
      socket,
      select,
      metadata,
      blank,
      warn,
      dialog,
      upload: transfers.pick,
      download: transfers.offer,
    })
    const timer = setInterval(metadata, 1400)
    socket.once('close', () => {
      clearInterval(timer)
      capture.close()
      if (owner === client) {
        owner = null
        input.release(current)
      }
      pendingDialog?.dismiss().catch(() => {})
      transfers.close()
    })
    async function handle(m: BrowserRequest) {
      if (!alive() || !context) return
      if (m.type === 'dialogReply') {
        const d = pendingDialog
        pendingDialog = null
        if (d) await (m.ok ? d.accept(String(m.value || '')) : d.dismiss())
        return
      }
      if (m.type === 'resize') {
        const next = size(m)
        if (next.width === viewport.width && next.height === viewport.height) return
        viewport = next
        if (current) await select(current)
        return
      }
      if (m.type === 'release') {
        input.release(current)
        return
      }
      if (m.type === 'newTab') {
        if (!m.value) return blank()
        if (
          typeof m.value === 'string' &&
          allowed(m.value) &&
          Number(new URL(m.value).port) !== desktop?.port &&
          tabs.size < 24
        ) {
          const tab = await context.newPage()
          tab.goto(m.value, { waitUntil: 'commit' }).catch(() => warn('无法打开链接'))
        }
        return
      }
      if (m.type === 'tab' || m.type === 'closeTab') {
        const p = [...tabs.keys()].find((p) => tabs.get(p) === m.id)
        if (p) {
          if (m.type === 'tab') {
            if (m.width && m.height) viewport = size(m)
            await select(p)
          } else {
            if (tabs.size === 1) await context.newPage()
            await p.close()
          }
        }
        return
      }
      const p = current
      if (!p || p.isClosed()) return
      if (m.type === 'go') {
        const url = address(m.value, m.engine === 'bing' ? 'bing' : 'home')
        if (!url || !allowed(url) || Number(new URL(url).port) === desktop?.port)
          return warn('请输入有效网址或端口，工作台内部端口不可用')
        p.goto(url, { waitUntil: 'commit', timeout: 30000 }).catch((e) => {
          if (current === p && !e.message.includes('ERR_ABORTED'))
            warn('打开失败：' + (e.message.match(/ERR_[A-Z_]+/)?.[0] || '请检查地址和网络'))
        })
      } else if (m.type === 'goBack' || m.type === 'goForward' || m.type === 'reload') {
        p[m.type]({ waitUntil: 'commit', timeout: 25000 }).catch(() => warn('导航未完成'))
      } else if (m.type === 'file' || m.type === 'save')
        await transfers.handle(
          { type: m.type, id: m.id, data: m.data, name: m.name, mime: m.mime, last: m.last },
          p
        )
      else await input.handle(m, p)
    }
    queue = ensure()
      .then(() => {
        if (alive()) return current ? select(current) : blank()
      })
      .catch(() => {
        frames.startupFailed()
        warn('专用 Chrome 启动失败')
        socket.close(4010)
      })
    socket.on('message', (raw) => {
      if (socket.readyState !== 1) return
      let m: BrowserRequest | null
      try {
        m = readMessage(raw)
      } catch {
        return socket.close(1008)
      }
      if (!m) return
      if (m.type === 'quality') return frames.setQuality(m.mode)
      if (m.type === 'ack') return typeof m.id === 'number' && frames.ack(m.id)
      queue = queue.then(() => handle(m)).catch(() => warn('该操作未完成，请重试'))
    })
  }

  return { attach, shutdown }
}
const api = { createBrowser, size }
export type API = typeof api
module.exports = api
