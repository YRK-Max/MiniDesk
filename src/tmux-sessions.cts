import type { IPty } from 'node-pty'
import type { TerminalSocket, Backend } from './terminal.cts'
export type SessionRequest = { type: 'sessions'; op: unknown; id?: unknown; name?: unknown }
export type SessionReply = {
  type: 'sessions'
  op?: 'create' | 'rename' | 'switch' | 'list'
  current?: string
  items?: { id: string; name: string }[]
  error?: string
}
const { promisify }: typeof import('node:util') = require('node:util')
const { execFile }: typeof import('node:child_process') = require('node:child_process')
const run = promisify(execFile)
const { bucket }: import('./security/limits.cts').API = require('./security/limits.cts')
const valid = (name: unknown): name is string =>
  typeof name === 'string' && /^[\p{L}\p{N}_-]{1,32}$/u.test(name)
const prefix = (base: string) => base + '--desk--'
function attach(base: string, name: unknown) {
  return valid(name)
    ? ['attach-session', '-t', '=' + prefix(base) + name]
    : ['new-session', '-A', '-s', base]
}
// Only the primary session and its named children belong to this workspace.
function sessions(
  ws: TerminalSocket,
  pty: Pick<IPty, 'pid'>,
  { executable, socket, session: base }: Backend
) {
  const allow = bucket(2, 5)
  const invoke = async (...args: string[]) =>
    (
      await run(executable, ['-L', socket, ...args], { timeout: 2500, maxBuffer: 65536 })
    ).stdout.trimEnd()
  const list = async () => {
    const entries = await invoke('list-sessions', '-F', '#{session_id}\t#{session_name}')
    return entries.split('\n').flatMap((line) => {
      const [id, name] = line.split('\t')
      if (!/^\$\d+$/.test(id) || !name) return []
      if (name === base) return [{ id, name: '' }]
      const label = name.slice(prefix(base).length)
      return name.startsWith(prefix(base)) && valid(label) ? [{ id, name: label }] : []
    })
  }
  async function client() {
    const line = (
      await invoke('list-clients', '-F', '#{client_pid}\t#{client_name}\t#{session_id}')
    )
      .split('\n')
      .find((row) => row.startsWith(pty.pid + '\t'))
    if (!line || ws.readyState !== 1) throw Error()
    const [, tty, id] = line.split('\t')
    return { tty, id }
  }
  let busy = false
  return async (msg: SessionRequest) => {
    if (busy || ws.readyState !== 1) return
    busy = true
    const reply: SessionReply = { type: 'sessions' }
    try {
      if (!allow()) throw Error()
      let items = await list()
      const { tty } = await client()
      const target = items.find((i) => i.id === msg.id)
      if (msg.op === 'create' || msg.op === 'rename') {
        if (!valid(msg.name) || items.some((i) => i.name === msg.name)) {
          reply.error = '请输入不重复的名称，支持 1–32 个字母、汉字、数字、短横线或下划线。'
          return
        }
        const full = prefix(base) + msg.name
        if (msg.op === 'create') {
          if (items.length >= 32) throw Error()
          await invoke('new-session', '-d', '-s', full)
          await invoke('switch-client', '-c', tty, '-t', '=' + full)
        } else {
          if (!target?.name) throw Error()
          await invoke('rename-session', '-t', target.id, full)
        }
        items = await list()
      } else if (msg.op === 'switch') {
        if (!target) throw Error()
        await invoke('switch-client', '-c', tty, '-t', target.id)
      } else if (msg.op !== 'list') throw Error()
      reply.current = (await client()).id
      reply.items = items
      reply.op = msg.op
    } catch {
      reply.error = '会话操作未完成，请稍后刷新重试。'
    } finally {
      busy = false
      if (ws.readyState === 1) ws.send(Buffer.from(JSON.stringify(reply)))
    }
  }
}
const api = { sessions, attach }
export type API = typeof api
module.exports = api
