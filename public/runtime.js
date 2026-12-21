import { bindTrend } from './trend.js'
/** @typedef {import('../src/metrics.cts').RuntimeReport} Report */
/** @param {string} id */
function element(id) {
  const node = document.getElementById(id)
  if (!node) throw Error('Missing element ' + id)
  return node
}
/** @param {HTMLElement} parent @param {[string,string][]} rows */
function update(parent, rows) {
  rows.forEach(([label, value], index) => {
    let cell = parent.children[index]
    if (!cell) {
      cell = document.createElement('div')
      const name = document.createElement('dt')
      name.textContent = label
      cell.append(name, document.createElement('dd'))
      parent.append(cell)
    }
    const target = cell.children[1]
    if (target.textContent !== value) target.textContent = value
  })
}
/** @param {number|null} value @param {string} unit */
function format(value, unit) {
  return value === null ? '—' : value + unit
}
/** @param {Report} s @param {number} latency */
function render(s, latency) {
  const minutes = Math.floor(s.uptime / 60)
  const duration =
    minutes >= 60
      ? Math.floor(minutes / 60) + ' 时 ' + (minutes % 60) + ' 分'
      : minutes
        ? minutes + ' 分'
        : s.uptime + ' 秒'
  const os = new Map([
    ['darwin', 'macOS'],
    ['win32', 'Windows'],
    ['linux', 'Linux'],
  ])
  const rate =
    s.kbps !== null && s.kbps >= 1000
      ? (s.kbps / 1000).toFixed(2) + ' Mbps'
      : format(s.kbps, ' kbps')
  update(element('metrics'), [
    ['服务 CPU', format(s.cpu, '%')],
    ['驻留内存', s.memory + ' MiB'],
    ['事件循环占用', format(s.loop, '%')],
    ['画面发送帧率', format(s.fps, ' fps')],
    ['画面带宽', rate],
    ['画面确认', format(s.ackMs, ' ms')],
    ['请求往返', latency + ' ms'],
    ['运行时长', duration],
    ['本机端口', String(s.port)],
  ])
  update(element('modules'), [
    ['操作系统', (os.get(s.platform) ?? s.platform) + ' · ' + s.arch],
    ['服务版本', 'MiniDesk ' + s.version + ' / Node.js ' + s.node],
    ['终端', s.terminal ? s.terminal + ' · ' + s.terminals + ' 条连接' : '已关闭'],
    ['独立浏览器', s.browser ? '已启用 · ' + s.views + ' 条连接' : '已关闭'],
    ['只读下载', s.files ? '已启用' : '已关闭'],
  ])
  element('diagnostics').textContent =
    '近 ' +
    (s.windowMs / 1000).toFixed(1) +
    ' 秒合并 ' +
    s.skipped +
    ' 帧 · 启动以来编码错误 ' +
    s.errors.encoding +
    ' 次，确认超时 ' +
    s.errors.timeout +
    ' 次，通道启动失败 ' +
    s.errors.channel +
    ' 次。'
}
/** @param {()=>void} expired */
export function bindRuntime(expired) {
  const panel = element('runtime'),
    settings = element('settings'),
    status = element('sampleStatus')
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer
  /** @type {AbortController|undefined} */
  let current
  const trend = bindTrend(refresh)
  function pause() {
    clearTimeout(timer)
    current?.abort()
    current = undefined
  }
  function visible() {
    return !panel.hidden && settings.hasAttribute('open') && !document.hidden
  }
  async function refresh() {
    pause()
    if (!visible()) return
    const controller = (current = new AbortController())
    const start = performance.now()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)])
    let delay = 2000
    try {
      const response = await fetch(trend.path(), { method: 'POST', signal })
      if (current !== controller) return
      if (response.status === 403) {
        pause()
        expired()
        return
      }
      if (!response.ok) throw Error()
      const report = await response.json()
      if (current !== controller || !visible()) return
      trend.update(report.trend)
      render(report, Math.round(performance.now() - start))
      status.textContent = '已更新 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false })
      status.classList.remove('error')
    } catch {
      if (current !== controller) return
      status.textContent = '更新失败，5 秒后重试'
      status.classList.add('error')
      delay = 5000
    } finally {
      if (current === controller && visible()) timer = setTimeout(refresh, delay)
    }
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : refresh()))
  settings.addEventListener('close', pause)
  element('refreshRuntime').onclick = refresh
  return { pause, refresh }
}
