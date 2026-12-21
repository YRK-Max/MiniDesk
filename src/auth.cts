import type { RemoteStatus } from './remote/index.cts'
export type RemoteSummary = Pick<RemoteStatus, 'phase' | 'check' | 'checking'> & {
  readOnly: true
  enabled: true
  localPort: string
  config: Pick<import('./remote/config.cts').RemoteConfig, 'mode' | 'origin'>
}
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ConnectionReport } from './connection.cts'
import type { Metrics } from './metrics.cts'
const { isIP }: typeof import('node:net') = require('node:net')
import type { Edge } from './remote/edge.cts'
type Request = IncomingMessage & { edge?: Edge }
type Client = { device: string; source: string; edge?: Edge }
export type Session = Client & {
  token: string
  id: string
  active: number
  created: number
  expires: number
  connect: ReturnType<typeof bucket>
  filesEnabled?: boolean
  files?: {
    jobs: Map<string, import('./files/listing.cts').DownloadJob>
    limit: ReturnType<typeof bucket>
  }
}
type Settings = import('./config.cts').Config
export type Workspace = AuthOptions['workspace'] & {
  settings: boolean
  remoteControl: boolean
  remoteView: boolean
}
export type SessionState = { workspace: Workspace; remaining: number; idleMs: number }
type Payload = Record<string, unknown>
export type AuthOptions = {
  secure: boolean
  localPort: string
  store: ReturnType<import('./security/store.cts').API['openStore']>
  maxSessions?: number
  idleMs?: number
  ttlMs?: number
  workspace: {
    deviceName: string
    fontSize: number
    terminal: boolean
    browser: boolean
    files: boolean
    miSans: boolean
    terminalName: string
    fileRevision?: number
    revision?: number
  }
  preferences?: {
    save(data: Payload, session: Session): string | void
    read(edge: boolean): unknown
    runtime(): object
  }
  readMetrics?: (long: boolean) => ReturnType<Metrics['snapshot']>
  connection?: (session: Session) => ConnectionReport
  remote?: null | {
    change(data: Payload): Promise<string | void>
    test(): void
    status(): RemoteStatus
  }
  onRevoke?: (session: Session) => void
}
const crypto: typeof import('node:crypto') = require('node:crypto')
const {
  credentials,
  validPassword,
  passwordHint,
}: import('./security/password.cts').API = require('./security/password.cts')
const {
  createLimits,
  bucket,
}: import('./security/limits.cts').API = require('./security/limits.cts')

const { body, respond }: import('./http.cts').API = require('./http.cts')
function createAuth({
  secure,
  localPort,
  store,
  maxSessions = 2,
  workspace,
  preferences,
  readMetrics,
  connection,
  remote,
  idleMs = 900000,
  ttlMs = 8 * 3600000,
  onRevoke,
}: AuthOptions) {
  const { db, audit } = store
  let password = credentials(db)
  const { username } = password
  const limits = createLimits(db)
  const cookieName = (edge?: Edge) =>
    secure || edge ? '__Host-minidesk' : 'minidesk-local-' + localPort
  const sessions = new Map<string, Session>()
  const attempts = bucket(4, 12)
  const token = () => crypto.randomBytes(32).toString('hex')
  function cookie(res: ServerResponse, value: string, age: number, edge?: Edge) {
    const name = cookieName(edge)
    res.setHeader(
      'Set-Cookie',
      name +
        '=' +
        value +
        '; Path=/; ' +
        (secure || edge ? 'Secure; ' : '') +
        'HttpOnly; SameSite=Strict; Max-Age=' +
        age
    )
  }
  function revoke(session: Session, reason: string) {
    if (!sessions.delete(session.token)) return
    session.expires = 0
    onRevoke?.(session)
    audit(reason, session)
  }
  function valid(s: Session | null | undefined, now = Date.now()): s is Session {
    if (!s || !sessions.has(s.token)) return false
    if (now >= s.expires || now >= s.active + idleMs) {
      revoke(s, now >= s.expires ? '登录到期' : '空闲超时')
      return false
    }
    return true
  }
  function synchronize() {
    if (password.current()) return
    password = credentials(db)
    for (const s of sessions.values()) revoke(s, '本机已重置密码')
  }
  function expire() {
    synchronize()
    for (const s of sessions.values()) valid(s)
  }
  function get(req: Request) {
    synchronize()
    const name = cookieName(req.edge)
    const pair = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='))
    const s = pair ? sessions.get(pair.slice(name.length + 1)) : undefined
    return valid(s) && s.edge === req.edge ? s : null
  }
  function remaining(s: Session): SessionState {
    return {
      workspace: {
        ...workspace,
        settings: !!preferences,
        remoteControl: !!remote && !s.edge,
        remoteView: !!remote,
      },
      remaining: Math.min(s.expires, s.active + idleMs) - Date.now(),
      idleMs,
    }
  }
  function signIn(res: ServerResponse, old: Session | null, client: Client) {
    expire()
    if (old) revoke(old, '重新登录')
    if (sessions.size >= maxSessions) {
      const oldest = [...sessions.values()].sort((a, b) => a.active - b.active)[0]
      revoke(oldest, '会话达到上限，已下线')
    }
    const now = Date.now()
    const s = {
      ...client,
      id: crypto.randomUUID(),
      token: token(),
      created: now,
      active: now,
      expires: now + ttlMs,
      connect: bucket(2, 12),
    }
    sessions.set(s.token, s)
    cookie(res, s.token, Math.ceil(ttlMs / 1000), s.edge)
    audit('登录成功', s)
    respond(res, 200, remaining(s))
  }
  function denied(res: ServerResponse, delay: number) {
    res.setHeader('Retry-After', Math.max(1, Math.ceil(delay / 1000)))
    respond(res, 429)
  }
  async function protectedAction(
    req: Request,
    res: ServerResponse,
    s: Session | null,
    client: Client,
    action: string
  ) {
    if (!attempts()) return denied(res, 1000)
    const data = await body(req, ['configure', 'remote-change'].includes(action) ? 65536 : 4096)
    const login = action === 'login'
    if (!data || typeof data.password !== 'string' || data.password.length > 512)
      return respond(res, 400)
    const key = login ? client.source : s ? 'session:' + s.id : null
    if (key === null) return respond(res, 403)
    const wait = limits.retry(key, Date.now())
    if (wait > 0) return denied(res, wait)
    limits.setBusy(true)
    try {
      if (
        !(await password.verify(
          login ? (typeof data.username === 'string' ? data.username : '') : username,
          data.password
        ))
      ) {
        const cooldown = limits.failed(key, Date.now())
        audit(login ? '登录失败' : '敏感操作验证失败', client)
        if (s && !login && cooldown >= 300000) {
          limits.clear(key)
          revoke(s, '验证失败次数过多')
        }
        return cooldown ? denied(res, cooldown) : respond(res, 403)
      }
      limits.success(key)
      if (req.edge && !req.edge.active) return respond(res, 403)
      if (login) return signIn(res, s, { ...client, edge: req.edge })
      if (!valid(s)) return respond(res, 401)
      if (action === 'remote-change') {
        if (!remote || s.edge || typeof data.operation !== 'string') return respond(res, 403)
        const error = await remote.change(data)
        if (error) return respond(res, 422, { error })
        const actions: Record<string, string> = {
          save: '保存远程配置',
          switch: '请求切换远程入口',
          probe: '测试远程配置',
          delete: '删除远程配置',
          discard: '撤销远程配置修改',
          start: '启用远程入口',
          stop: '关闭远程入口',
          install: '安装隧道客户端',
        }
        audit(actions[data.operation] ?? '更新远程配置', s)
        return respond(res, 204)
      }
      if (action === 'configure') {
        if (!preferences) return respond(res, 403)
        const error = preferences.save(data, s)
        if (error) return respond(res, 422, { error })
        audit('已更新系统设置', s)
        if (!valid(s)) return respond(res, 401)
        return respond(res, 200, remaining(s))
      } else if (action === 'files-enable') {
        s.filesEnabled = true
        audit('文件访问已验证', s)
      } else if (action === 'password') {
        const next = data.next
        if (typeof next !== 'string' || !validPassword(next))
          return respond(res, 422, { error: passwordHint })
        if (next === data.password) return respond(res, 422, { error: '新密码不能与旧密码相同。' })
        await password.change(next)
        audit('密码已修改', client)
        for (const other of sessions.values()) revoke(other, '密码已修改，已下线')
        cookie(res, '', 0, s.edge)
      } else if (action === 'revoke') {
        for (const other of sessions.values()) {
          if (other !== s && (data.id === 'others' || data.id === other.id))
            revoke(other, '远程下线')
        }
      } else if (action === 'unblock') {
        if (
          typeof data.source !== 'string' ||
          !isIP(data.source) ||
          !limits.blocked().some((item) => item.source === data.source)
        )
          return respond(res, 400)
        limits.clear(data.source)
        audit('解除临时限制', { ...client, source: data.source })
      }
      respond(res, 204)
    } finally {
      limits.setBusy(false)
    }
  }
  async function api(req: Request, res: ServerResponse, client: Client) {
    const s = get(req)
    const action = (req.url ?? '').slice('/desk/'.length)
    if (action === 'login') return protectedAction(req, res, s, client, action)
    if (!s) return respond(res, 403)
    if (action === 'connection' && connection) return respond(res, 200, connection(s))
    if (remote && s.edge && action === 'remote-summary') {
      const { config, phase, check, checking } = remote.status()
      if (!config || !s.edge.active) return respond(res, 403)
      return respond(res, 200, {
        enabled: true,
        readOnly: true,
        phase,
        check,
        checking,
        config: { mode: config.mode, origin: s.edge.origin },
        localPort,
      } satisfies RemoteSummary)
    }
    if (remote && !s.edge) {
      if (action === 'remote-change') return protectedAction(req, res, s, client, action)
      if (action === 'remote-status' || action === 'remote-test') {
        if (action === 'remote-test') remote.test()
        return respond(res, 200, remote.status())
      }
    }
    if (action === 'logout') {
      revoke(s, '主动退出')
      cookie(res, '', 0, s.edge)
      return respond(res, 204)
    }
    if (action === 'activity') s.active = Date.now()
    if (action === 'activity' || action === 'check') return respond(res, 200, remaining(s))
    if ((action === 'runtime' || action === 'runtime/5m') && preferences && readMetrics)
      return respond(res, 200, {
        ...preferences.runtime(),
        ...readMetrics(action === 'runtime/5m'),
      })
    if (action === 'preferences' && preferences)
      return respond(res, 200, preferences.read(!!s.edge))
    if (action === 'configure' && preferences) return protectedAction(req, res, s, client, action)
    if (action === 'security') {
      expire()
      const devices = [...sessions.values()].map(({ id, source, device, created, active }) => ({
        id,
        source,
        device,
        created,
        active,
        current: s.id === id,
      }))
      return respond(res, 200, {
        username,
        devices,
        maxSessions,
        idleMinutes: idleMs / 60000,
        sessionHours: ttlMs / 3600000,
        blocked: limits.blocked(),
        events: db
          .prepare('SELECT at,action,source,device FROM events ORDER BY id DESC LIMIT 50')
          .all(),
      })
    }
    if (['password', 'revoke', 'unblock', 'files-enable'].includes(action))
      return protectedAction(req, res, s, client, action)
    respond(res, 403)
  }
  function update(next: Settings, editor: Session, rootsChanged: boolean) {
    if (rootsChanged || workspace.files !== next.files.enabled) {
      workspace.fileRevision = (workspace.fileRevision || 0) + 1
      for (const s of sessions.values()) {
        delete s.files
        delete s.filesEnabled
      }
    }
    Object.assign(workspace, {
      deviceName: next.deviceName,
      fontSize: next.terminal.fontSize,
      terminal: next.terminal.enabled,
      browser: next.browser.enabled,
      files: next.files.enabled,
      revision: (workspace.revision || 0) + 1,
    })
    idleMs = next.security.idleMinutes * 60000
    ttlMs = next.security.sessionHours * 3600000
    maxSessions = next.security.maxSessions
    // Tighten existing deadlines, but do not extend previously issued sessions.
    for (const s of sessions.values()) s.expires = Math.min(s.expires, s.created + ttlMs)
    expire()
    const oldest = [...sessions.values()]
      .filter((s) => s !== editor)
      .sort((a, b) => a.active - b.active)
    for (const session of oldest) {
      if (sessions.size <= maxSessions) break
      revoke(session, '会话达到上限，已下线')
    }
  }
  function revokeEdge(edge: Edge) {
    for (const session of sessions.values())
      if (session.edge === edge) revoke(session, '远程入口已关闭')
  }
  return { revokeEdge, update, get, valid, expire, api, audit, close: () => db.close() }
}
const api = { createAuth }
export type API = typeof api
module.exports = api
