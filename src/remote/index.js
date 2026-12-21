const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { parse, credentials, command, writePrivate, privateFile } = require('./config')
const { edge } = require('./edge')
const clients = require('./clients')

function createRemote(dir, port, { trial = false } = {}) {
  const file = path.join(dir, 'remote.json')
  let server,
    revoke,
    active,
    fault = '',
    busy = false,
    installing = '',
    stopping = false,
    revision = randomUUID()
  function status() {
    return {
      revision,
      trial,
      enabled: !!active,
      saved: !trial && fs.existsSync(file),
      config: active?.config,
      ingress: trial ? (port === 9751 ? 9752 : 9751) : port === 8751 ? 8752 : 8751,
      phase: active?.phase || 'off',
      retry: active?.retry || 0,
      checking: !!active?.checking,
      check: active?.result,
      error: fault,
      installing,
      available: Object.fromEntries(
        ['ssh', 'cloudflare', 'frp'].map((k) => [k, !!clients.locate(dir, k)])
      ),
    }
  }
  async function verify(state) {
    if (!state || state !== active || state.checking || state.phase === 'retry') return
    state.checking = true
    const child = state.child
    clearTimeout(state.timer)
    const result = await state.listener.check()
    state.checking = false
    if (state !== active || child !== state.child) {
      if (state === active && state.child) void verify(state)
      return
    }
    if (state.result?.ws !== result.ws || state.result?.https !== result.https)
      console.log('MiniDesk remote check', { https: result.https, ws: result.ws })
    state.result = result
    if (result.https && result.ws) {
      state.retry = 0
      fault = ''
    }
    state.timer = setTimeout(() => verify(state), result.ws ? 120000 : 30000)
    state.timer.unref()
  }
  function start(state) {
    if (active !== state) return
    if (state.cmd) {
      const [exe, args] = state.cmd
      const child = (state.child = spawn(exe, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      }))
      let reason = ''
      child.stderr.on('data', (chunk) => {
        const text = String(chunk)
        if (/host key verification|REMOTE HOST IDENTIFICATION/i.test(text))
          reason = '服务器指纹未核验或已变化，请在主机重新核对。'
        else if (/permission denied|bad permissions/i.test(text))
          reason = 'SSH 认证失败，请检查账号、密钥与权限。'
        else if (/forwarding failed|cannot listen/i.test(text))
          reason = 'ECS 转发失败，请检查端口占用与转发权限。'
      })
      child.on('error', () => {
        reason = '客户端无法启动，请检查安装。'
      })
      child.once('close', () => {
        if (active !== state) return
        clearTimeout(state.timer)
        state.child = null
        state.phase = 'retry'
        state.result = null
        fault = reason || '客户端已退出，请检查连接参数和凭据。'
        state.retry++
        state.restart = setTimeout(
          () => start(state),
          Math.min(60000, 2000 * 2 ** Math.min(5, state.retry - 1))
        )
      })
    }
    state.phase = state.cmd ? 'running' : 'proxy'
    state.timer = setTimeout(() => verify(state), 3500)
  }
  async function disable(erase) {
    const state = active
    active = null
    if (state) {
      clearTimeout(state.restart)
      clearTimeout(state.timer)
      state.listener.close()
      revoke(state.listener.entry)
      if (state.child) {
        const child = state.child
        const closed = new Promise((resolve) => child.once('close', resolve))
        child.kill()
        setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        }, 3000).unref()
        await closed
      }
    }
    if (erase)
      for (const name of ['remote.json', 'minidesk-cloudflare.token', 'minidesk-frpc.toml'])
        fs.rmSync(path.join(dir, name), { force: true })
  }
  async function enable(c, fresh) {
    const cmd = command(dir, c)
    const listener = edge(c, server)
    try {
      await listener.listen()
      if (stopping) throw Error('服务正在停止。')
      if (fresh) writePrivate(file, JSON.stringify(c, null, 2) + '\n')
      active = { config: c, listener, cmd, retry: 0 }
      start(active)
    } catch (e) {
      if (active) await disable(false)
      else listener.close()
      throw e
    }
  }
  const message = (e) =>
    e.code === 'EADDRINUSE'
      ? '本机转发入口端口已占用。'
      : e.code || e instanceof SyntaxError
        ? '请检查主机配置、文件和权限。'
        : e.message
  async function change(data) {
    if (trial) return '试用模式仅可预览远程设置。'
    if (data.revision !== revision || busy || installing || stopping)
      return '状态已变化，请刷新后重试。'
    busy = true
    try {
      if (data.operation === 'stop') {
        await disable(true)
        fault = ''
      } else if (data.operation === 'install') {
        if (active || !['cloudflare', 'frp'].includes(data.mode)) return '请选择需要安装的客户端。'
        installing = data.mode
        fault = ''
        clients
          .install(dir, data.mode)
          .catch((e) => {
            fault = message(e)
          })
          .finally(() => {
            installing = ''
          })
      } else if (data.operation === 'start') {
        if (active || fs.existsSync(file)) return '请先停止旧配置。'
        const c = parse(data.config, port)
        credentials(dir, c, data.token)
        try {
          await enable(c, true)
        } catch (e) {
          await disable(true)
          throw e
        }
        fault = ''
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
      if (active) void verify(active)
    },
    async bind(app, onRevoke) {
      if (trial) return
      server = app
      revoke = onRevoke
      if (fs.existsSync(file)) {
        try {
          await enable(parse(JSON.parse(fs.readFileSync(privateFile(file), 'utf8')), port), false)
        } catch (e) {
          fault = message(e)
          console.error('远程入口未启动，请在本机设置中检查。')
        }
      }
    },
    stop() {
      stopping = true
      return disable(false)
    },
  }
}
module.exports = { createRemote }
