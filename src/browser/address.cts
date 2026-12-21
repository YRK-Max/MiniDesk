'use strict'
const net: typeof import('node:net') = require('node:net')
function createAddress({
  services = [],
  reservedPorts = [],
}: { services?: { port: number; host: string }[]; reservedPorts?: number[] } = {}) {
  function allowed(raw: string) {
    try {
      const u = new URL(raw)
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol) || u.username || u.password)
        return false
      if (reservedPorts.includes(Number(u.port))) return false
      const host = u.hostname.replace(/^\[|\]$|\.$/g, '')
      return !['0.0.0.0', '::', '169.254.169.254', 'metadata.google.internal'].includes(host)
    } catch {
      return false
    }
  }
  function address(value: unknown, engine = 'home') {
    let s = String(value || '')
      .trim()
      .slice(0, 8192)
    if (!s) return
    if (/^\d+$/.test(s)) {
      const port = Number(s)
      if (port < 1 || port > 65535) return
      s =
        'http://' +
        (services.find((entry) => entry.port === port)?.host || 'localhost') +
        ':' +
        port +
        '/'
    } else if (!/^https?:\/\//i.test(s)) {
      if (/^[a-z][\w+.-]*:/i.test(s) && !/^[-\w.]+:\d+(?:[/?#]|$)/.test(s)) return
      const host = s.split(/[/?#]/)[0].replace(/:\d+$/, '')
      if (
        !/\s/.test(s) &&
        (net.isIP(host) ||
          /^\[.+\]$/.test(host) ||
          /^(localhost|.+\.(local|lan|home|internal))$/i.test(host) ||
          /^[\w.-]+:\d+/.test(s))
      )
        s = 'http://' + s
      else if (/^[^\s/]+\.\S+$/.test(s)) s = 'https://' + s
      else
        s =
          (engine === 'bing'
            ? 'https://www.bing.com/search?q='
            : 'https://www.google.com/search?q=') + encodeURIComponent(s)
    }
    if (allowed(s)) return new URL(s).href
  }
  return { allowed, address }
}
const api = { createAddress }
export type API = typeof api
module.exports = api
