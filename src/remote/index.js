const { randomUUID } = require('node:crypto')
const { setTimeout: wait } = require('node:timers/promises')
const { profiles, same, conflicts } = require('./profiles')
const { openTunnel } = require('./tunnel')
const clients = require('./clients')
const message = (e) =>
  e.code === 'EADDRINUSE'
    ? '本机转发入口端口已占用。'
    : e.code || e instanceof SyntaxError
      ? '请检查主机配置、文件和权限。'
      : e.message

function createRemote(dir, port, { trial = false } = {}) {
  const store = profiles(dir, port),
    results = new Map()
  let server,
    revoke,
    active,
    candidate,
    task,
    job,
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
        ['ssh', 'cloudflare', 'frp'].map((k) => [k, !!clients.locate(dir, k)])
      ),
    }
  }
  async function launch(item, cmd, probe = false) {
    const state = await openTunnel(item, cmd, server, revoke, probe)
    if (stopping()) {
      await state.close()
      throw Error('服务正在停止。')
    }
    return state
  }
  const delay = (ms) => wait(ms, undefined, { signal: shutdown.signal })
  async function verify(state, attempts) {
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
  async function transition(item, cmd, switching, pause) {
    const previous = active,
      original = store.active
    let paused = false,
      committed = false
    try {
      if (pause) {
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
      if (previous && !paused) {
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
      if (paused && !committed && !stopping()) {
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
  async function change(data) {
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
        results.delete(data.id)
        notice = op === 'delete' ? '已删除配置。' : '已撤销待应用修改。'
      } else if (op === 'probe' || op === 'switch') {
        const item = store.find(data.id)
        if (active && same(store.active, item)) return '该配置已启用，请使用当前入口的测试连接。'
        const pause = !!active && conflicts(store.active, item)
        if (pause && data.allowPause !== true) return '端口或隧道冲突，需确认短暂断开原入口。'
        const cmd = store.command(item)
        results.delete(item.id)
        job = { id: item.id, phase: '正在准备连接' }
        task = transition(item, cmd, op === 'switch', pause)
          .catch((e) => {
            fault = message(e)
          })
          .finally(() => {
            job = null
            revision = randomUUID()
          })
      } else if (op === 'install') {
        if (!['cloudflare', 'frp'].includes(data.mode)) return '请选择需要安装的客户端。'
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
    async bind(app, onRevoke) {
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
          console.error('远程入口未启动，请在本机设置中检查。')
        }
      }
    },
    async stop() {
      shutdown.abort()
      await Promise.all([candidate?.close(), active?.close(), task])
    },
  }
}
module.exports = { createRemote }
