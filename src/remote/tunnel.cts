import type { Profile } from './profiles.cts'
import type { Server } from 'node:http'
import type { Check, Edge } from './edge.cts'
export type Command = ReturnType<import('./config.cts').API['command']>
export type Tunnel = Awaited<ReturnType<typeof openTunnel>>
const { spawn }: typeof import('node:child_process') = require('node:child_process')
const { edge }: import('./edge.cts').API = require('./edge.cts')

// A candidate exposes only a random readiness challenge until the controller promotes it.
async function openTunnel(
  item: Profile,
  cmd: Command,
  server: Server,
  revoke: (entry: Edge) => void,
  probing = false
) {
  const listener = edge(item.config, server, probing)
  try {
    await listener.listen()
  } catch (e) {
    listener.close()
    throw e
  }
  let timer: NodeJS.Timeout | undefined,
    child: import('node:child_process').ChildProcess | null = null,
    exposed = !probing,
    closed = false,
    closing: Promise<void> | undefined
  const state = {
    item,
    phase: 'off',
    result: null as Check | null,
    retry: 0,
    error: '',
    checking: false,
    probe,
    close,
    expose,
    promote,
  }
  function schedule(ms: number) {
    clearTimeout(timer)
    if (!closed && !probing) timer = setTimeout(() => probe(), ms)
  }
  async function probe() {
    if (closed || state.checking || state.phase === 'retry' || state.phase === 'failed') return
    state.checking = true
    const current = child
    clearTimeout(timer)
    const result = await listener.check()
    state.checking = false
    if (closed || child !== current) {
      if (child) schedule(500)
      return
    }
    if (
      !probing &&
      (state.result?.https !== result.https ||
        state.result?.ws !== result.ws ||
        state.result?.source !== result.source ||
        state.result?.sourceHint !== result.sourceHint)
    ) {
      if (result.sourceHint) console.log('MiniDesk source check', result.sourceHint)
      console.log('MiniDesk remote check', {
        https: result.https,
        ws: result.ws,
        source: result.source,
      })
    }
    state.result = result
    if (result.https && result.ws) {
      state.retry = 0
      state.error = ''
    }
    schedule(result.ws ? 120000 : 30000)
    return result
  }
  function start() {
    if (closed) return
    if (cmd) {
      const [exe, args] = cmd
      const proc = (child = spawn(exe, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      }))
      let reason = ''
      proc.stderr.on('data', (chunk) => {
        const text = String(chunk)
        if (/host key verification|REMOTE HOST IDENTIFICATION/i.test(text))
          reason = '服务器指纹未核验或已变化，请在主机重新核对。'
        else if (/permission denied|bad permissions/i.test(text))
          reason = 'SSH 认证失败，请检查账号、密钥与权限。'
        else if (/forwarding failed|cannot listen/i.test(text))
          reason = 'ECS 转发失败，请检查端口占用与转发权限。'
      })
      proc.on('error', () => {
        reason = '客户端无法启动，请检查安装。'
      })
      proc.once('close', () => {
        child = null
        if (closed) return
        clearTimeout(timer)
        state.phase = probing ? 'failed' : 'retry'
        state.result = null
        state.error = reason || '客户端已退出，请检查连接参数和凭据。'
        if (!probing)
          timer = setTimeout(start, Math.min(60000, 2000 * 2 ** Math.min(5, state.retry++)))
      })
    }
    state.phase = cmd ? 'running' : 'proxy'
    schedule(3500)
  }
  function expose() {
    listener.promote()
    exposed = true
  }
  function promote() {
    probing = false
    schedule(500)
  }
  function close() {
    if (closed) return closing
    closed = true
    clearTimeout(timer)
    listener.close()
    if (exposed) revoke(listener.entry)
    if (child) {
      const proc = child
      closing = new Promise<void>((resolve) => {
        const kill = setTimeout(() => proc.kill('SIGKILL'), 3000)
        proc.once('close', () => {
          clearTimeout(kill)
          resolve()
        })
        proc.kill()
      })
    }
    return closing
  }
  try {
    start()
  } catch (e) {
    await close()
    throw e
  }
  return state
}
const api = { openTunnel }
export type API = typeof api
module.exports = api
