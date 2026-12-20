const { isIP } = require('node:net')
const { randomUUID } = require('node:crypto')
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
function createSource(secure) {
  let trusted = null,
    probeId
  function value(req, header) {
    const raw = req.headers[header]
    if (typeof raw !== 'string') return ''
    const ip = raw.split(',').at(-1).trim()
    return isIP(ip) ? ip : ''
  }
  function get(req) {
    const local = req.socket.remoteAddress
    let source = local
    if (secure) {
      source = local === '127.0.0.1' && trusted ? value(req, trusted) : ''
    }
    return { source: source || 'unknown', device: deviceName(req.headers['user-agent']) }
  }
  const marker = '192.0.2.123'
  function observe(req) {
    if (
      !probeId ||
      req.headers['x-minidesk-check'] !== probeId ||
      req.socket.remoteAddress !== '127.0.0.1'
    )
      return
    probeId = null
    for (const header of ['x-real-ip', 'x-forwarded-for']) {
      const ip = value(req, header)
      if (ip && ![marker, '127.0.0.1', '::1'].includes(ip)) {
        trusted = header
        break
      }
    }
  }
  async function check(origin, retries = 3) {
    if (!secure) return
    const previous = trusted
    trusted = null
    probeId = randomUUID()
    try {
      const response = await fetch(origin + '/desk/', {
        redirect: 'error',
        signal: AbortSignal.timeout(6500),
        headers: { 'x-minidesk-check': probeId, 'x-real-ip': marker, 'x-forwarded-for': marker },
      })
      await response.body?.cancel()
    } catch {
    } finally {
      probeId = null
    }
    if (!trusted && retries > 0) setTimeout(() => check(origin, retries - 1), 30000).unref()
    if (previous !== trusted || retries > 0)
      console.error('MiniDesk client address:', trusted || 'unverified; account throttling only')
  }
  return { get, observe, check, verified: () => !!trusted }
}
module.exports = { createSource, deviceName }
