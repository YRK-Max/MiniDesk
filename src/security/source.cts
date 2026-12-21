const { log }: import('../log.cts').API = require('../log.cts')
type RequestInfo = Pick<import('node:http').IncomingMessage, 'headers' | 'socket'>
const { isIP }: typeof import('node:net') = require('node:net')
const { randomUUID }: typeof import('node:crypto') = require('node:crypto')
function deviceName(ua = '') {
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '其他设备'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : '浏览器'
  return os + ' · ' + browser
}
// Only trust the edge's last hop after a same-origin probe confirms it replaces
// or appends to a caller-supplied value. Fail closed to account-only throttling.
function createSource(secure: boolean) {
  let trusted: 'x-real-ip' | 'x-forwarded-for' | null = null,
    probeId: string | null = null,
    reason: string | undefined
  function value(req: RequestInfo, header: string) {
    const raw = req.headers[header]
    if (typeof raw !== 'string') return ''
    const ip = raw.split(',').at(-1)?.trim() ?? ''
    return isIP(ip) ? ip : ''
  }
  function get(req: RequestInfo) {
    const local = req.socket.remoteAddress
    let source = local
    if (secure) {
      source = local === '127.0.0.1' && trusted ? value(req, trusted) : ''
    }
    return { source: source || 'unknown', device: deviceName(req.headers['user-agent']) }
  }
  const marker = '192.0.2.123'
  function observe(req: RequestInfo) {
    if (
      !probeId ||
      req.headers['x-minidesk-check'] !== probeId ||
      req.socket.remoteAddress !== '127.0.0.1'
    )
      return
    probeId = null
    reason = undefined
    for (const header of ['x-real-ip', 'x-forwarded-for'] as const) {
      const ip = value(req, header)
      if (!ip) continue
      if (ip === marker) reason ??= '代理原样转发了测试地址，请检查来源地址头覆盖设置。'
      else if (ip === '127.0.0.1' || ip === '::1') reason = '代理传回了本机回环地址，请检查代理链。'
      else {
        reason = undefined
        trusted = header
        return
      }
    }
    reason ??= '代理未提供有效的来源地址头。'
  }
  async function check(origin: string, retries = 3) {
    if (!secure) return
    const previous = trusted
    trusted = null
    reason = '未收到带检测标识的回访请求，请检查代理转发、缓存和前置登录页。'
    probeId = randomUUID()
    try {
      const response = await fetch(origin + '/desk/', {
        redirect: 'error',
        signal: AbortSignal.timeout(6500),
        headers: { 'x-minidesk-check': probeId, 'x-real-ip': marker, 'x-forwarded-for': marker },
      })
      if (probeId && !response.ok)
        reason = '回访返回 HTTP ' + response.status + '，请检查重定向和网关限制。'
      await response.body?.cancel()
    } catch {
      if (probeId) reason = '公网回访未能完成，请检查网络、域名和证书。'
    } finally {
      probeId = null
    }
    if (!trusted && retries > 0) setTimeout(() => check(origin, retries - 1), 30000).unref()
    if (previous !== trusted || retries > 0) log.source(trusted)
    return reason
  }
  return { get, observe, check, verified: () => !!trusted }
}
const api = { createSource, deviceName }
export type API = typeof api
module.exports = api
