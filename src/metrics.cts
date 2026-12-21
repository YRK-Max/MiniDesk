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
type Interval = ReturnType<typeof counters> & {
  ms: number
  cpu: number
  active: number
  memory: number
  time: number
}
function summarize(rows: Interval[]) {
  const total = { ...counters(), ms: 0, cpu: 0, active: 0 }
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key]
  }
  const rate = (value: number) => (total.ms ? rounded(value / total.ms) : null)
  return {
    cpu: rate(total.cpu * 100),
    loop: rate(total.active * 100),
    fps: rate(total.frames * 1000),
    kbps: rate(total.bytes * 8),
    ackMs: total.acks ? rounded(total.ackMs / total.acks) : null,
    skipped: total.skipped,
    windowMs: Math.round(total.ms),
  }
}
function createMetrics(read = readProcess) {
  let previous = read()
  let current = counters()
  const history: Interval[] = []
  const errors = { encoding: 0, timeout: 0, channel: 0 }
  function sample() {
    const next = read()
    const ms = next.time - previous.time
    if (ms <= 0) return
    history.push({
      ...current,
      ms,
      time: next.time,
      memory: Math.round(process.memoryUsage.rss() / 1048576),
      cpu: next.cpu - previous.cpu,
      active: next.active - previous.active,
    })
    while (history.length > 300 || (history.length && next.time - history[0].time >= 300000))
      history.shift()
    current = counters()
    previous = next
  }
  function trend(long: boolean) {
    const step = long ? 5 : 1
    const points = []
    for (let end = history.length; end > 0 && points.length < 60; end -= step) {
      const row = history[end - 1]
      const age = Math.round(previous.time - row.time)
      if (age >= 60000 * step) break
      const { cpu, loop, fps, kbps, ackMs } = summarize(history.slice(Math.max(0, end - step), end))
      points.push({ age, cpu, loop, fps, kbps, ackMs, memory: row.memory })
    }
    return points.reverse()
  }
  function snapshot(
    clients: Iterable<{ readyState: number; route: string }>,
    long = false,
    includeTrend = true
  ) {
    let terminals = 0,
      views = 0
    for (const c of clients) {
      if (c.readyState !== 1) continue
      if (c.route === '/desk/term') terminals++
      if (c.route === '/desk/view') views++
    }
    return {
      terminals,
      views,
      ...summarize(history.slice(-5)),
      trend: includeTrend ? trend(long) : [],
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
const { terminalName }: import('./platform.cts').API = require('./platform.cts')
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
const api = { createMetrics, runtimeInfo }
export type API = typeof api
module.exports = api
