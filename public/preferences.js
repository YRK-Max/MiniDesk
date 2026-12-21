import { $, post } from './shared.js'
const numbers = ['idleMinutes', 'sessionHours', 'maxSessions']
const switches = { terminal: 'allowTerminal', browser: 'allowBrowser', files: 'allowFiles' }
export function bindPreferences(request, expired) {
  const buttons = [...$('settingsTabs').querySelectorAll('button')]
  let editor, dirs, runtime, relay
  let originalShell,
    original,
    revision,
    sequence = 0
  async function select(page, saved = false) {
    const id = ++sequence
    $('securityError').textContent = ''
    for (const b of buttons) {
      const active = b.dataset.page === page
      b.classList.toggle('on', active)
      b.setAttribute('aria-pressed', String(active))
      $(b.dataset.page).hidden = !active
    }
    $('settings').scrollTop = 0
    relay?.hide()
    runtime?.pause()
    if (page === 'accountSettings') return
    $('saveOptions').disabled = true
    try {
      // Settings-only modules should never block the login page.
      if (page === 'runtime') {
        const { bindRuntime } = await import('./runtime.js')
        if (id !== sequence || !$('settings').open) return
        runtime ??= bindRuntime(expired)
        return runtime.refresh()
      }
      if (page === 'remotePanel') {
        const { bindRemote } = await import('./remote.js')
        if (id !== sequence || !$('settings').open) return
        relay ??= bindRemote(request, expired)
        return relay.show()
      }
      const [{ serviceEditor }, { folderEditor }] = await Promise.all([
        import('./service-editor.js'),
        import('./folder-editor.js'),
      ])
      if (id !== sequence || !$('settings').open) return
      editor ??= serviceEditor()
      dirs ??= folderEditor()
      const r = await post('preferences')
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const result = await r.json()
      if (id !== sequence) return
      const { config, remote, pending } = result
      revision = result.revision
      original = config
      originalShell = result.runtime.terminal
      editor.load(config.services, result.runtime.port)
      for (const key of ['deviceName', 'fontSize']) $(key).value = config[key]
      for (const key of numbers) $(key).value = config.security[key]
      for (const [key, field] of Object.entries(switches)) {
        $(field).checked = config[key]
        $(field).disabled = remote && !config[key]
      }
      dirs.load(result)
      $('pending').textContent = pending
        ? '检测到主机配置文件已修改，请先重启 MiniDesk。'
        : saved
          ? '已保存并生效。'
          : '验证密码后立即生效。'
      $('pending').classList.toggle('changed', saved && !pending)
      $('saveOptions').disabled = pending
    } catch {
      if (sequence === id) $('securityError').textContent = '读取设置失败，请重试。'
    }
  }
  for (const b of buttons) b.onclick = () => select(b.dataset.page)
  $('options').onsubmit = (e) => {
    e.preventDefault()
    if ($('saveOptions').disabled) return
    const config = {
      deviceName: $('deviceName').value.trim(),
      fontSize: Number($('fontSize').value),
      security: {},
    }
    for (const key of numbers) config.security[key] = Number($(key).value)
    for (const [key, field] of Object.entries(switches)) config[key] = $(field).checked
    if (!config.terminal && !config.browser) {
      $('securityError').textContent = '至少启用终端或浏览器之一。'
      return
    }
    config.services = editor.read()
    if (!config.services) return
    const warnings = []
    const changes = dirs.changes()
    if (changes) {
      Object.assign(config, changes)
      if (changes.roots?.some((r) => /^(?:\/|[a-z]:[\\/])$/i.test(r.path))) {
        $('securityError').textContent = '不能授权磁盘根目录，请选择具体的子目录。'
        return
      }
      warnings.push('目录变更将使现有下载授权及链接失效。')
    }
    if (original.terminal && !config.terminal)
      warnings.push(
        originalShell === 'PowerShell'
          ? '将结束当前 PowerShell 会话，请先保存工作。'
          : '将断开终端，tmux 会话会保留。'
      )
    if (original.browser && !config.browser) warnings.push('将关闭独立浏览器，请先保存网页内容。')
    if (original.files && !config.files) warnings.push('将停止正在进行的下载。')
    if (numbers.some((key) => config.security[key] < original.security[key]))
      warnings.push('收紧登录限制可能使部分设备下线。')
    request(
      'configure',
      { config, revision },
      '确认保存设置',
      '保存后立即生效。' + warnings.join('')
    )
  }
  return select
}
