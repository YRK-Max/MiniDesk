const { log }: import('../log.cts').API = require('../log.cts')
import type { Profile } from './profiles.cts'
import type { Edge, Check } from './edge.cts'
import type { Server } from 'node:http'
import type { Tunnel, Command } from './tunnel.cts'
type Job = { id: string; phase: string }
const { randomUUID }: typeof import('node:crypto') = require('node:crypto')
const { setTimeout: wait }: typeof import('node:timers/promises') = require('node:timers/promises')
const { profiles, same, conflicts }: import('./profiles.cts').API = require('./profiles.cts')
const { openTunnel }: import('./tunnel.cts').API = require('./tunnel.cts')
const clients: import('./clients.cts').API = require('./clients.cts')
function message(e: unknown) {
  if (!(e instanceof Error)) return '远程连接失败。'
  if ('code' in e && e.code === 'EADDRINUSE') return '本机转发入口端口已占用。'
  return 'code' in e || e instanceof SyntaxError ? '请检查主机配置、文件和权限。' : e.message
}

function createRemote(dir: string, port: number, { trial = false } = {}) {
  const store = profiles(dir, port),
    results = new Map<string, Check>()
  let server: Server | undefined,
    revoke: ((entry: Edge) => void) | undefined,
    active: Tunnel | null = null,
    candidate: Tunnel | null = null,
    task: Promise<void> | undefined,
    job: Job | null = null,
    revision = randomUUID()
  let busy = false,
    installing = '',
    fault = '',
    notice = '',
    invalid = false
  const shutdown = new AbortController()
  const stopping = () => shutdown.signal.aborted
  function status() {
    const current = store.active
    return {
      revision,
      trial,
      enabled: !!active,
      saved: !!current,
      localPort: port,
      config: active?.item.config ?? current?.config,
      runningId: current?.id,
      profiles: store.list().map((p) => ({
        id: p.id,
        name: p.name,
        config: p.config,
        current: current?.id === p.id,
        pending: current?.id === p.id && !same(current, p),
        pause: !!active && !same(current, p) && conflicts(current, p),
        check: results.get(p.id),
      })),
      ingress: trial ? (port === 9751 ? 9752 : 9751) : port === 8751 ? 8752 : 8751,
      phase: active?.phase || 'off',
      retry: active?.retry || 0,
      checking: !!active?.checking,
      check: active?.result,
      error: fault || active?.error || '',
      notice,
      job,
      invalid,
      installing,
      available: Object.fromEntries(
        (['ssh', 'cloudflare', 'frp'] as const).map((k) => [k, !!clients.locate(dir, k)])
      ),
    }
  }
  async function launch(item: Profile, cmd: Command, probe = false) {
    if (!server || !revoke) throw Error('远程入口尚未初始化。')
    const state = await openTunnel(item, cmd, server, revoke, probe)
    if (stopping()) {
      await state.close()
      throw Error('服务正在停止。')
    }
    return state
  }
  const delay = (ms: number) => wait(ms, undefined, { signal: shutdown.signal })
  async function verify(state: Tunnel, attempts: number) {
    for (let i = 0; i < attempts; i++) {
      if (state.error || stopping()) break
      if (i || state.item.config.mode !== 'proxy') await delay(i ? 1300 : 750)
      if (state.error || stopping()) break
      const check = await state.probe()
      if (check) results.set(state.item.id, check)
      if (check?.https && check.ws) return
    }
    throw Error(
      state.error ||
        (state.result?.https
          ? 'WebSocket 检测未通过。'
          : 'HTTPS 检测未通过，请检查域名、证书和代理。')
    )
  }
  // Independent endpoints stay live through preflight. For exclusive ports, the original
  // snapshot stays on disk and is relaunched in finally, even if a probe throws.
  async function transition(
    item: Profile,
    cmd: Command,
    switching: boolean,
    pause: boolean,
    job: Job
  ) {
    const previous = active,
      original = store.active
    let paused = false,
      committed = false
    try {
      if (pause && previous && original) {
        store.command(original)
        job.phase = '正在暂停原入口'
        paused = true
        active = null
        await previous.close()
        if (stopping()) return
      }
      job.phase = '正在检测 HTTPS 和 WebSocket'
      candidate = await launch(item, cmd, true)
      await verify(candidate, item.config.mode === 'proxy' ? 2 : 6)
      if (!switching) {
        notice = '「' + item.name + '」连接测试通过。'
        return
      }
      job.phase = '正在复核新连接'
      await delay(1500)
      await verify(candidate, 1)
      if (stopping() || candidate.error) throw Error('新连接已中断。')
      if (previous && !paused && original) {
        store.command(original)
        paused = true
        active = null
        await previous.close()
      }
      if (stopping() || candidate.error) throw Error('新连接已中断。')
      job.phase = '正在确认切换后的连接'
      candidate.expose()
      active = candidate
      await delay(2500)
      await verify(candidate, 1)
      if (stopping() || candidate.error) throw Error('新连接已中断。')
      store.activate(item)
      committed = true
      candidate = null
      active.promote()

      notice = '已启用「' + item.name + '」。'
    } catch (e) {
      if (!stopping()) {
        fault =
          '「' + item.name + '」' + message(e) + (previous && !paused ? ' 原入口保持运行。' : '')
        if (!results.has(item.id) || results.get(item.id)?.ws)
          results.set(item.id, { time: Date.now(), https: false, ws: false })
      }
    } finally {
      if (active === candidate) active = null
      await candidate?.close()
      candidate = null
      if (original && paused && !committed && !stopping()) {
        job.phase = '正在恢复原入口'
        try {
          active = await launch(original, store.command(original))
          notice += ' 已重新启动原入口。'
        } catch (e) {
          fault += ' 原入口未能启动：' + message(e)
        }
      }
    }
  }
  async function change(data: Record<string, unknown>) {
    if (trial) return '试用模式仅可预览远程设置。'
    if (invalid) return '请先在主机修复远程配置文件。'
    if (data.revision !== revision || busy || job || installing || stopping())
      return '状态已变化，请刷新后重试。'
    busy = true
    try {
      const op = data.operation
      fault = notice = ''
      if (op === 'save' || op === 'start') {
        if (op === 'start' && (store.list().length || data.id)) return '请先保存配置，再进行切换。'
        const item = store.save(data)
        results.delete(item.id)
        notice = '已保存「' + item.name + '」。'
        if (op === 'start') {
          let next
          try {
            next = await launch(item, store.command(item))
            store.activate(item)
            active = next
          } catch (e) {
            await next?.close()
            fault = '入口未启动。' + message(e)
          }
        }
      } else if (op === 'stop') {
        store.activate(null)
        const old = active
        active = null
        await old?.close()
        notice = '入口已停止，配置已保留。'
      } else if (op === 'delete' || op === 'discard') {
        if (op === 'delete') store.remove(data.id)
        else store.discard(data.id)
        if (typeof data.id === 'string') results.delete(data.id)
        notice = op === 'delete' ? '已删除配置。' : '已撤销待应用修改。'
      } else if (op === 'probe' || op === 'switch') {
        const item = store.find(data.id)
        if (active && same(store.active, item)) return '该配置已启用，请使用当前入口的测试连接。'
        const pause = !!active && conflicts(store.active, item)
        if (pause && data.allowPause !== true) return '端口或隧道冲突，需确认短暂断开原入口。'
        const cmd = store.command(item)
        results.delete(item.id)
        job = { id: item.id, phase: '正在准备连接' }
        task = transition(item, cmd, op === 'switch', pause, job)
          .catch((e) => {
            fault = message(e)
          })
          .finally(() => {
            job = null
            revision = randomUUID()
          })
      } else if (op === 'install') {
        if (data.mode !== 'cloudflare' && data.mode !== 'frp') return '请选择需要安装的客户端。'
        installing = data.mode
        clients
          .install(dir, data.mode)
          .catch((e) => {
            fault = message(e)
          })
          .finally(() => {
            installing = ''
          })
      } else return '未知操作。'
      revision = randomUUID()
    } catch (e) {
      return message(e)
    } finally {
      busy = false
    }
  }
  return {
    status,
    change,
    test() {
      if (!job && active) void active.probe()
    },
    async bind(app: Server, onRevoke: (entry: Edge) => void) {
      if (trial) return
      server = app
      revoke = onRevoke
      try {
        store.load()
      } catch {
        invalid = true
        fault = '无法读取 remote.json，已保留原文件。'
        return
      }
      if (store.active) {
        try {
          active = await launch(store.active, store.command(store.active))
        } catch (e) {
          fault = message(e)
          log.failure('remote.start_failed', e)
        }
      }
    },
    async stop() {
      shutdown.abort()
      await Promise.all([candidate?.close(), active?.close(), task])
    },
  }
}
export type RemoteStatus = ReturnType<ReturnType<typeof createRemote>['status']>
const api = { createRemote }
export type API = typeof api
module.exports = api
