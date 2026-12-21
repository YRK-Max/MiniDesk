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
  let editor,
    state,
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
    const first = !state?.profiles?.length
    const reuse = editor?.profile?.config.mode === key
    token.required = (cf || frp) && !reuse
    token.placeholder = reuse ? '留空保留原 Token' : '填写 Token'
    $('startRemote').hidden = !first || !!state?.trial
    $('startRemote').disabled = missing || !!state?.installing
    $('saveProfile').hidden = !!state?.trial
    $('saveProfile').textContent = first ? '仅保存' : '保存配置'
    $('saveProfile').disabled = !!state?.installing
    $('saveProfile').classList.toggle('primary', !first)
    $('profileHead').hidden = $('profileNameField').hidden = !!state?.trial
    $('cancelProfile').hidden = first
    $('profileName').required = !first
    $('remoteWarning').textContent = first
      ? '启用后可从公网登录。请先准备好域名、证书及代理。'
      : '保存不会改变当前连接。请在列表中测试或切换。'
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
  function edit(profile) {
    editor = { profile, revision: state.revision }
    form.reset()
    const c = profile?.config
    mode.value = c?.mode || 'ssh'
    $('profileTitle').textContent = profile ? '编辑配置' : '新建配置'
    $('profileName').value = profile?.name || ''
    $('remoteOrigin').value = c?.origin || ''
    let port = state.ingress
    const used = new Set([
      state.localPort,
      state.config?.ingress,
      ...state.profiles.map((p) => p.config.ingress),
    ])
    while (used.has(port)) port++
    $('ingress').value = c?.ingress ?? port
    $('relayHost').value = c?.host || ''
    $('relayConnect').value = c?.port || 22
    $('relayListen').value = c?.relayPort || (state.trial ? 19750 : 18750)
    $('relayUser').value = c?.user || ''
    $('relayKey').value = c?.key || 'id_ed25519'
    $('relayKnownHosts').value = c?.knownHosts || ''
    form.hidden = false
    $('remoteLive').hidden = $('profileLibrary').hidden = true
    layout()
  }
  $('newProfile').onclick = () => {
    edit()
    $('profileName').focus()
  }
  $('cancelProfile').onclick = () => {
    editor = null
    token.value = ''
    show()
  }
  let rendered
  function library(data) {
    const rows = $('profileRows')
    $('profileLibrary').hidden = !data.profiles?.length
    if (!data.profiles?.length) return
    const locked = !!data.job || !!data.installing
    $('newProfile').disabled = locked
    const key = JSON.stringify([data.revision, data.enabled, locked, data.profiles])
    if (rendered === key) return
    rendered = key
    rows.replaceChildren()
    for (const p of data.profiles) {
      const row = document.createElement('article'),
        title = document.createElement('strong'),
        details = document.createElement('small'),
        actions = document.createElement('div')
      title.textContent = p.name
      if (p.current)
        title.append(
          p.pending ? ' · 当前配置有待应用修改' : data.enabled ? ' · 使用中' : ' · 未连接'
        )
      row.classList.toggle('selected', p.current)
      details.textContent =
        titles[p.config.mode] + ' · ' + p.config.origin + ' · ' + p.config.ingress
      if (p.check)
        details.append(
          ' · ' +
            (p.check.ws ? '测试通过' : '测试失败') +
            ' ' +
            new Date(p.check.time).toLocaleTimeString()
        )
      if (p.pause) details.append(' · 需暂停当前连接')
      row.append(title, details, actions)
      actions.className = 'profileActions'
      function button(text, click, style = '') {
        const btn = document.createElement('button')
        btn.textContent = text
        btn.disabled = locked
        btn.onclick = click
        btn.className = style
        actions.append(btn)
      }
      function run(op) {
        const test = op === 'probe'
        const warning = p.pause ? '端口或隧道共用，将暂时断开当前公网连接。' : ''
        action(
          op,
          { id: p.id, allowPause: !!p.pause },
          test ? '测试配置' : '启用配置',
          p.name +
            ' · ' +
            warning +
            (test
              ? '仅检测 HTTPS 和 WebSocket，完成后保留原配置。'
              : '检测通过后启用，原公网会话将下线。失败时保留或恢复原配置。')
        )
      }
      if (!p.current || p.pending || !data.enabled) {
        button(p.pending ? '应用修改' : data.enabled ? '切换' : '启用', () => run('switch'), 'on')
        button('测试', () => run('probe'))
      }
      button('编辑', () => edit(p))
      if (p.pending)
        button('撤销修改', () =>
          action('discard', { id: p.id }, '撤销修改', '恢复已启用的参数，放弃尚未应用的改动。')
        )
      if (!p.current)
        button(
          '删除',
          () =>
            action(
              'delete',
              { id: p.id },
              '删除配置',
              p.name + ' · 将清除本机保存的参数及专用令牌，保留 SSH 密钥。'
            ),
          'danger'
        )
      rows.append(row)
    }
  }
  function hide() {
    editor = null
    form.hidden = $('profileLibrary').hidden = $('remoteLive').hidden = true
    clearTimeout(timer)
    epoch++
    token.value = ''
  }
  $('settings').addEventListener('close', hide)
  async function show(test = false) {
    const id = ++epoch
    clearTimeout(timer)
    try {
      const readOnly = $('remoteTab').dataset.readOnly === 'true'
      const r = await post(readOnly ? 'remote-summary' : test ? 'remote-test' : 'remote-status')
      if (id !== epoch) return
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const data = await r.json()
      if (id !== epoch) return
      state = data
      const c = data.config,
        check = data.check
      const live = data.enabled || data.saved
      const locked = !!data.job || !!data.installing
      $('testRemote').disabled =
        locked || data.enabled === false || data.checking || data.phase === 'retry'
      $('stopRemote').disabled = locked
      $('testRemote').textContent = data.checking ? '检测中…' : '测试连接'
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
      note.classList.toggle('error', !!data.error)
      note.textContent = data.readOnly
        ? '当前通过外网访问。请在部署主机打开 http://127.0.0.1:' +
          data.localPort +
          '/desk/ 登录后管理连接。'
        : data.job?.phase || [data.error, data.notice].filter(Boolean).join(' ')
      if (data.invalid) {
        form.hidden = $('remoteLive').hidden = $('profileLibrary').hidden = true
        return
      }
      if (!editor && !data.readOnly && !data.profiles.length) edit()
      if (editor) {
        layout()
        if (data.installing) timer = setTimeout(() => show(), 1200)
        if (editor.revision !== data.revision) {
          $('startRemote').disabled = $('saveProfile').disabled = true
          note.textContent = '配置已变更，请重新打开远程访问设置。'
        }
        return
      }
      form.hidden = true
      $('remoteLive').hidden = !live
      library(data)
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
            (check.https
              ? check.sourceHint
                ? ' · ' + check.sourceHint
                : ''
              : ' · 检查 DNS、证书和代理上游端口。')
          : ''
      }
      if (data.enabled || locked)
        timer = setTimeout(
          () => show(),
          data.job ? 850 : data.installing || data.checking || !check ? 2200 : 6000
        )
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
    action('stop', {}, '关闭远程访问', '断开所有外网会话，保留已保存的配置和令牌。可随时重新启用。')
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!state || state.trial || !editor || editor.revision !== state.revision) return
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
    const start = e.submitter === $('startRemote')
    const name = $('profileName').value.trim() || titles[config.mode]
    action(
      start ? 'start' : 'save',
      { id: editor.profile?.id, config, token: token.value.trim(), name },
      start ? '启用远程访问' : '保存配置',
      name + ' · ' + config.origin + (start ? ' · 随 MiniDesk 启动。' : ' · 不影响当前连接。')
    )
    token.value = ''
  }
  return { show, hide }
}
