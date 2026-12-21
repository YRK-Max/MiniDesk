import type { RequestAction } from './shared.js'
import type { Preferences } from '../src/preferences.cts'
import { $, post } from './shared.js'
const numbers = ['idleMinutes', 'sessionHours', 'maxSessions'] as const
const switches = { terminal: 'allowTerminal', browser: 'allowBrowser', files: 'allowFiles' }
export function bindPreferences(request: RequestAction, expired: () => void) {
  const buttons = [...$('settingsTabs').querySelectorAll('button')]
  let editor: ReturnType<typeof import('./service-editor.js').serviceEditor> | undefined,
    dirs: ReturnType<typeof import('./folder-editor.js').folderEditor> | undefined,
    runtime: ReturnType<typeof import('./runtime.js').bindRuntime> | undefined,
    relay: ReturnType<typeof import('./remote.js').bindRemote> | undefined
  let originalShell: Preferences['runtime']['terminal'],
    original: Preferences['config'],
    revision: string,
    sequence = 0
  async function select(page: string, saved = false) {
    const id = ++sequence
    $('securityError').textContent = ''
    for (const b of buttons) {
      const active = b.dataset.page === page
      b.classList.toggle('on', active)
      b.setAttribute('aria-pressed', String(active))
      $(b.dataset.page!).hidden = !active
    }
    $('settings', 'dialog').scrollTop = 0
    relay?.hide()
    runtime?.pause()
    if (page === 'accountSettings') return
    $('saveOptions', 'button').disabled = true
    try {
      // Settings-only modules should never block the login page.
      if (page === 'runtime') {
        const { bindRuntime } = await import('./runtime.js')
        if (id !== sequence || !$('settings', 'dialog').open) return
        runtime ??= bindRuntime(expired)
        return runtime.refresh()
      }
      if (page === 'remotePanel') {
        const { bindRemote } = await import('./remote.js')
        if (id !== sequence || !$('settings', 'dialog').open) return
        relay ??= bindRemote(request, expired)
        return relay.show()
      }
      const [{ serviceEditor }, { folderEditor }] = await Promise.all([
        import('./service-editor.js'),
        import('./folder-editor.js'),
      ])
      if (id !== sequence || !$('settings', 'dialog').open) return
      editor ??= serviceEditor()
      dirs ??= folderEditor()
      const r = await post('preferences')
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const result: Preferences = await r.json()
      if (id !== sequence) return
      const { config, remote, pending } = result
      revision = result.revision
      original = config
      originalShell = result.runtime.terminal
      editor.load(config.services, result.runtime.port)
      for (const key of ['deviceName', 'fontSize'] as const)
        $(key, 'input').value = String(config[key])
      for (const key of numbers) $(key, 'input').value = String(config.security[key])
      for (const key of Object.keys(switches) as (keyof typeof switches)[]) {
        const field = switches[key]
        $(field, 'input').checked = config[key]
        $(field, 'input').disabled = remote && !config[key]
      }
      dirs.load(result)
      $('pending').textContent = pending
        ? '检测到主机配置文件已修改，请先重启 MiniDesk。'
        : saved
          ? '已保存并生效。'
          : '验证密码后立即生效。'
      $('pending').classList.toggle('changed', saved && !pending)
      $('saveOptions', 'button').disabled = pending
    } catch {
      if (sequence === id) $('securityError').textContent = '读取设置失败，请重试。'
    }
  }
  for (const b of buttons) b.onclick = () => select(b.dataset.page!)
  $('options', 'form').onsubmit = (e) => {
    e.preventDefault()
    if ($('saveOptions', 'button').disabled || !editor || !dirs) return
    const config = {
      deviceName: $('deviceName', 'input').value.trim(),
      fontSize: Number($('fontSize', 'input').value),
      security: { ...original.security },
      terminal: $(switches.terminal, 'input').checked,
      browser: $(switches.browser, 'input').checked,
      files: $(switches.files, 'input').checked,
      services: original.services,
    }
    for (const key of numbers) config.security[key] = Number($(key, 'input').value)
    if (!config.terminal && !config.browser) {
      $('securityError').textContent = '至少启用终端或浏览器之一。'
      return
    }
    const services = editor.read()
    if (!services) return
    config.services = services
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
