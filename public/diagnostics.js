import { $ } from './shared.js'
/** @typedef {import('../src/connection.cts').ConnectionReport} Report */
/** @type {Record<Report['mode'],string>} */
const modes = {
  local: '本机直连',
  ssh: 'ECS / SSH',
  frp: 'FRP',
  proxy: '反向代理',
  cloudflare: 'Cloudflare Tunnel',
}
/** @param {(ms:number)=>void} latency @param {()=>void} expired */
export function bindDiagnostics(latency, expired) {
  const dialog = $('diagnosis'),
    rows = $('networkRows'),
    status = $('networkHealth')
  if (!(dialog instanceof HTMLDialogElement)) throw Error('Missing diagnosis dialog')
  const panel = dialog
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer
  /** @type {AbortController|null} */
  let request = null
  /** @param {string} key @param {string} value */
  const show = (key, value) => {
    const term = document.createElement('dt'),
      data = document.createElement('dd')
    term.textContent = key
    data.textContent = value
    rows.append(term, data)
  }
  function pause() {
    clearTimeout(timer)
    request?.abort()
    request = null
  }
  async function refresh() {
    pause()
    if (!panel.open || document.hidden) return
    const controller = (request = new AbortController())
    try {
      const start = performance.now()
      const r = await fetch('connection', {
        method: 'POST',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
      })
      if (request !== controller) return
      if (r.status === 403) {
        pause()
        panel.close()
        expired()
        return
      }
      if (!r.ok) throw Error()
      /** @type {Report} */
      const s = await r.json()
      if (request !== controller) return
      const ms = Math.round(performance.now() - start)
      latency(ms)
      status.textContent =
        (ms < 120 ? '响应良好' : ms < 300 ? '响应较慢' : '延迟较高') + ' · ' + ms + ' ms'
      rows.replaceChildren()
      show('接入方式', modes[s.mode] || '未知')
      if (s.verified !== null) show('来源地址', s.verified ? '已验证' : '未验证')
      show('终端连接', s.terminal ? '已连接' : '未连接')
      const v = s.preview
      if (!v) show('浏览器画面', '未连接')
      else {
        show('画面确认', v.ackMs === null ? '暂无回执' : v.ackMs + ' ms')
        show('发送帧率', v.fps === null ? '—' : v.fps + ' fps')
        show('画面带宽', v.kbps === null ? '—' : v.kbps + ' kbps')
        show('动态画质', Math.round(v.profile.scale * 100) + '% · 上限 ' + v.profile.fps + ' fps')
      }
    } catch {
      if (request !== controller) return
      rows.replaceChildren()
      status.textContent = '连接异常，正在重试'
    } finally {
      if (request === controller && panel.open) timer = setTimeout(refresh, 3000)
    }
  }
  $('qualityMode').addEventListener('change', () => setTimeout(refresh, 150))
  $('closeDiagnosis').onclick = () => panel.close()
  panel.onclose = pause
  document.addEventListener('visibilitychange', refresh)
  return () => {
    panel.showModal()
    rows.replaceChildren()
    status.textContent = '检测中…'
    refresh()
  }
}
