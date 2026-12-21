const { performance: clock }: typeof import('node:perf_hooks') = require('node:perf_hooks')
// Counters belong to one service instance. No samples contain request or frame contents.
type Reading = { time: number; cpu: number; active: number }
function readProcess(): Reading {
  const { user, system } = process.cpuUsage()
  return {
    time: clock.now(),
    cpu: (user + system) / 1000,
    active: clock.eventLoopUtilization().active,
  }
}
const counters = () => ({ frames: 0, bytes: 0, acks: 0, ackMs: 0, skipped: 0 })
const rounded = (n: number) => Math.round(n * 10) / 10
function createMetrics(read = readProcess) {
  let previous = read()
  let current = counters()
  const history: Array<ReturnType<typeof counters> & { ms: number; cpu: number; active: number }> =
    []
  const errors = { encoding: 0, timeout: 0, channel: 0 }
  function sample() {
    const next = read()
    const ms = next.time - previous.time
    if (ms <= 0) return
    history.push({
      ...current,
      ms,
      cpu: next.cpu - previous.cpu,
      active: next.active - previous.active,
    })
    if (history.length > 5) history.shift()
    current = counters()
    previous = next
  }
  function snapshot(clients: Iterable<{ readyState: number; route: string }>) {
    let terminals = 0,
      views = 0
    for (const c of clients) {
      if (c.readyState !== 1) continue
      if (c.route === '/desk/term') terminals++
      if (c.route === '/desk/view') views++
    }
    const total = { ...counters(), ms: 0, cpu: 0, active: 0 }
    for (const row of history) {
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key]
    }
    const rate = (value: number) => (total.ms ? rounded(value / total.ms) : null)
    return {
      terminals,
      views,
      windowMs: Math.round(total.ms),
      cpu: rate(total.cpu * 100),
      loop: rate(total.active * 100),
      fps: rate(total.frames * 1000),
      kbps: rate(total.bytes * 8),
      ackMs: total.acks ? rounded(total.ackMs / total.acks) : null,
      skipped: total.skipped,
      errors: { ...errors },
    }
  }
  return {
    sample,
    snapshot,
    sent(bytes: number) {
      current.frames++
      current.bytes += bytes
    },
    acknowledged(ms: number) {
      current.acks++
      current.ackMs += ms
    },
    skipped() {
      current.skipped++
    },
    failure(kind: keyof typeof errors) {
      errors[kind]++
    },
  }
}
export type Metrics = ReturnType<typeof createMetrics>
type ActiveConfig = {
  server: { port: number }
  terminal: { enabled: boolean }
  browser: { enabled: boolean }
  files: { enabled: boolean }
}
const version: string = require('../package.json').version
const terminalName: string = require('./platform').terminalName
function runtimeInfo(active: ActiveConfig) {
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    version,
    uptime: Math.floor(process.uptime()),
    memory: Math.round(process.memoryUsage.rss() / 1048576),
    port: active.server.port,
    terminal: active.terminal.enabled ? terminalName : null,
    browser: active.browser.enabled,
    files: active.files.enabled,
  }
}
export type RuntimeReport = ReturnType<Metrics['snapshot']> & ReturnType<typeof runtimeInfo>
module.exports = { createMetrics, runtimeInfo }
