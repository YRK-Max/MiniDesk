import { $ } from './shared.js'
import type { RemoteStatus } from '../src/remote/index.cts'
import type { RemoteSummary } from '../src/auth.cts'
export type Status = RemoteSummary | (RemoteStatus & { readOnly?: false })
export const titles = {
  ssh: 'ECS / SSH',
  cloudflare: 'Cloudflare Tunnel',
  proxy: '自定义反向代理',
  frp: 'FRP',
}
export function renderStatus(data: Status) {
  const note = $('remoteNote')
  const c = data.config,
    check = data.check
  const live = data.enabled || (!data.readOnly && data.saved)
  const locked = !data.readOnly && (!!data.job || !!data.installing)
  $('testRemote', 'button').disabled =
    locked || data.enabled === false || data.checking || data.phase === 'retry'
  $('stopRemote', 'button').disabled = locked
  $('testRemote', 'button').textContent = data.checking ? '检测中…' : '测试连接'
  $('remotePhase').textContent = !live
    ? '远程访问已关闭'
    : !c
      ? '配置载入失败'
      : data.enabled === false
        ? '入口未启动'
        : data.phase === 'retry'
          ? '连接中断，正在重试'
          : check?.ws
            ? '外网入口可用'
            : check
              ? '连接检查未通过'
              : '等待验证外网入口'
  note.classList.toggle('error', !data.readOnly && !!data.error)
  note.textContent = data.readOnly
    ? '当前通过外网访问。请在部署主机打开 http://127.0.0.1:' +
      data.localPort +
      '/desk/ 登录后管理连接。'
    : data.job?.phase || [data.error, data.notice].filter(Boolean).join(' ')
  $('stopRemote', 'button').hidden = !!data.readOnly
  if (live) {
    $('copyRemote', 'button').hidden = !c
    $('testRemote', 'button').hidden = !c || !!data.readOnly
    $('remoteAddress').textContent = c ? c.origin + '/desk/' : '请移除旧配置后重新设置。'
    $('remoteRoute').textContent = data.readOnly
      ? titles[data.config.mode] + ' · 只读'
      : c && 'ingress' in c
        ? titles[c.mode] +
          ('relayPort' in c ? ' · 中转端口 ' + c.relayPort : '') +
          ' → 127.0.0.1:' +
          c.ingress
        : ''
    $('remoteChecks').replaceChildren()
    if (c)
      for (const [label, key] of [
        ['HTTPS', 'https'],
        ['WebSocket', 'ws'],
        ['来源地址', 'source'],
      ] as const) {
        const box = document.createElement('div'),
          value = document.createElement('strong')
        value.textContent = check?.[key] ? '通过' : check ? '未验证' : '检测中'
        value.className = check?.[key] ? 'pass' : ''
        box.append(label, value)
        $('remoteChecks').append(box)
      }
    $('checkTime').textContent = check
      ? '上次检测 ' +
        new Date(check.time).toLocaleTimeString() +
        (check.https
          ? check.sourceHint
            ? ' · ' + check.sourceHint
            : ''
          : ' · 检查 DNS、证书和代理上游端口。')
      : ''
  }
  return { live, locked }
}
