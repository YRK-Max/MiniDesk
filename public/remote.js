import { $, post } from './shared.js'
const titles = {
  ssh: 'ECS / SSH',
  cloudflare: 'Cloudflare Tunnel',
  proxy: '自定义反向代理',
  frp: 'FRP',
}
export function bindRemote(request, expired) {
  const form = $('remoteForm'),
    mode = $('remoteMode'),
    token = $('remoteToken'),
    note = $('remoteNote')
  let state,
    timer,
    epoch = 0
  function fields(id, visible) {
    $(id).hidden = !visible
    for (const input of $(id).querySelectorAll('input')) input.disabled = !visible
  }
  function layout() {
    const key = mode.value,
      ssh = key === 'ssh',
      frp = key === 'frp',
      cf = key === 'cloudflare'
    fields('relayFields', ssh || frp)
    fields('sshFields', ssh)
    fields('knownHostsField', ssh)
    fields('relayListenField', ssh || frp)
    fields('remoteTokenField', cf || frp)
    $('portKind').textContent = ssh ? 'SSH 端口' : 'frps 端口'
    $('tokenKind').textContent = cf ? 'Tunnel Token' : 'FRP Token'
    const upstream = 'http://127.0.0.1:' + (ssh || frp ? $('relayListen') : $('ingress')).value
    $('remoteHelp').textContent = {
      ssh:
        '请先在主机核对 ECS 的 SSH 指纹，配置专用密钥。ECS 上 Nginx 转发到 ' +
        upstream +
        '。请勿公开该端口。',
      frp: 'frps 需使用受信任的 TLS 证书，代理仅绑定回环地址。Nginx 转发到 ' + upstream + '。',
      cloudflare:
        '在 Cloudflare 控制台将该域名的服务指向 ' + upstream + '，保留原始 Host。请使用专用隧道。',
      proxy:
        '请将同机 HTTPS 反向代理的 /desk/ 转发到 ' + upstream + '，保留 Host 和 WebSocket 升级头。',
    }[key]
    const missing = key !== 'proxy' && !state?.available[key]
    $('remoteClient').textContent = state?.installing
      ? '正在下载并校验客户端…'
      : key === 'proxy'
        ? '无需隧道客户端'
        : missing
          ? ssh
            ? '请在主机安装 OpenSSH 客户端'
            : '未检测到客户端'
          : '✓ 已检测到客户端'
    $('installClient').hidden = !missing || ssh || !!state?.installing
    $('startRemote').disabled = missing || !!state?.installing || !!state?.trial
    if (state?.trial) {
      $('installClient').hidden = true
      $('startRemote').hidden = true
      token.disabled = true
      token.placeholder = '试用时无需填写凭据'
      $('remoteWarning').textContent = '试用模式仅预览配置，不保存凭据、不启动隧道。'
    }
  }
  mode.onchange = () => {
    token.value = ''
    $('relayConnect').value = mode.value === 'ssh' ? 22 : 7000
    layout()
  }
  $('relayListen').oninput = $('ingress').oninput = layout
  function hide() {
    clearTimeout(timer)
    epoch++
    token.value = ''
  }
  $('settings').addEventListener('close', hide)
  async function show(test = false) {
    const id = ++epoch
    clearTimeout(timer)
    note.textContent = ''
    try {
      const readOnly = $('remoteTab').dataset.readOnly === 'true'
      const r = await post(readOnly ? 'remote-summary' : test ? 'remote-test' : 'remote-status')
      if (id !== epoch) return
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const data = await r.json()
      if (id !== epoch) return
      if (!state && data.trial) $('relayListen').value = 19750
      state = data
      const c = data.config,
        check = data.check
      const live = data.enabled || data.saved
      form.hidden = live
      $('remoteLive').hidden = !live
      if (!$('ingress').value) $('ingress').value = data.ingress
      $('testRemote').disabled = data.checking || data.phase === 'retry'
      $('testRemote').textContent = data.checking ? '检测中…' : '测试连接'
      $('remotePhase').textContent = !live
        ? '远程访问已关闭'
        : !c
          ? '配置载入失败'
          : data.phase === 'retry'
            ? '连接中断，正在重试'
            : check?.ws
              ? '外网入口可用'
              : check
                ? '连接检查未通过'
                : '等待验证外网入口'
      note.textContent = data.readOnly
        ? '当前通过外网访问。请在部署主机打开 http://127.0.0.1:' +
          data.localPort +
          '/desk/ 登录后管理连接。'
        : data.error ||
          (live
            ? '如需切换接入方式，请先记下当前参数，再停止并移除配置。选择新方式并启用后立即生效。'
            : '')
      $('stopRemote').hidden = !!data.readOnly
      if (live) {
        $('copyRemote').hidden = !c
        $('testRemote').hidden = !c || !!data.readOnly
        $('remoteAddress').textContent = c ? c.origin + '/desk/' : '请移除旧配置后重新设置。'
        $('remoteRoute').textContent = data.readOnly
          ? titles[c.mode] + ' · 只读'
          : c
            ? titles[c.mode] +
              (c.relayPort ? ' · 中转端口 ' + c.relayPort : '') +
              ' → 127.0.0.1:' +
              c.ingress
            : ''
        $('remoteChecks').replaceChildren()
        if (c)
          for (const [label, key] of [
            ['HTTPS', 'https'],
            ['WebSocket', 'ws'],
            ['来源地址', 'source'],
          ]) {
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
            (check.https ? '' : ' · 检查 DNS、证书和代理上游端口。')
          : ''
      } else layout()
      if (data.enabled || data.installing)
        timer = setTimeout(() => show(), data.installing || data.checking || !check ? 2200 : 6000)
    } catch {
      note.textContent = '无法读取远程入口状态，请刷新。'
    }
  }
  function action(operation, extra, title, detail) {
    request('remote-change', { operation, revision: state.revision, ...extra }, title, detail)
  }
  $('remoteRefresh').onclick = () => show()
  $('testRemote').onclick = () => show(true)
  $('copyRemote').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('remoteAddress').textContent)
      note.textContent = '已复制访问地址。'
    } catch {
      note.textContent = '请手动复制访问地址。'
    }
  }
  $('installClient').onclick = () =>
    action(
      'install',
      { mode: mode.value },
      '安装客户端',
      '从官方 GitHub 发布页下载并校验文件，仅安装到 MiniDesk 数据目录。'
    )
  $('stopRemote').onclick = () =>
    action(
      'stop',
      {},
      '关闭远程访问',
      '断开所有外网会话并删除本机保存的中转配置和令牌。保留 SSH 密钥和本机登录。'
    )
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!state || state.trial) return
    const config = {
      mode: mode.value,
      origin: $('remoteOrigin').value.trim().replace(/\/$/, ''),
      ingress: Number($('ingress').value),
    }
    if (['ssh', 'frp'].includes(config.mode))
      Object.assign(config, {
        host: $('relayHost').value.trim(),
        port: Number($('relayConnect').value),
        relayPort: Number($('relayListen').value),
      })
    if (config.mode === 'ssh')
      Object.assign(config, { user: $('relayUser').value.trim(), key: $('relayKey').value.trim() })
    if (config.mode === 'ssh' && $('relayKnownHosts').value.trim())
      config.knownHosts = $('relayKnownHosts').value.trim()
    action(
      'start',
      { config, token: token.value.trim() },
      '启用远程访问',
      titles[config.mode] + ' · ' + config.origin + ' / 随 MiniDesk 启动。'
    )
    token.value = ''
  }
  return { show, hide }
}
