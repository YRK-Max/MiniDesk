import { folderEditor } from './folder-editor.js'
import { bindRemote } from './remote.js'
import { serviceEditor } from './service-editor.js'
import { $, post } from './shared.js'
const numbers = ['idleMinutes', 'sessionHours', 'maxSessions']
const switches = { terminal: 'allowTerminal', browser: 'allowBrowser', files: 'allowFiles' }
function metric(parent, label, value) {
  const item = document.createElement('div'),
    name = document.createElement('dt'),
    data = document.createElement('dd')
  name.textContent = label
  data.textContent = value
  item.append(name, data)
  parent.append(item)
}
function render({ platform, arch, node, version, uptime, memory, port, terminal, browser, files }) {
  const cards = $('metrics'),
    list = $('modules')
  cards.replaceChildren()
  list.replaceChildren()
  const duration =
    uptime < 60
      ? uptime + ' 秒'
      : Math.floor(uptime / 3600) + ' 时 ' + Math.floor((uptime % 3600) / 60) + ' 分'
  metric(cards, '运行时长', duration)
  metric(cards, '服务内存', memory + ' MB')
  metric(cards, '本机端口', port)
  metric(
    list,
    '操作系统',
    { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[platform] + ' · ' + arch
  )
  metric(list, '服务版本', 'MiniDesk ' + version + ' / Node.js ' + node)
  metric(list, '终端', terminal || '已关闭')
  metric(list, '独立浏览器', browser ? '已启用' : '已关闭')
  metric(list, '只读下载', files ? '已启用' : '已关闭')
}
export function bindPreferences(request, expired) {
  const buttons = [...$('settingsTabs').querySelectorAll('button')]
  const editor = serviceEditor()
  const dirs = folderEditor()
  const remote = bindRemote(request, expired)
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
    remote.hide()
    if (page === 'remotePanel') return remote.show()
    if (page === 'accountSettings') return
    $('saveOptions').disabled = true
    try {
      const r = await post('preferences')
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const result = await r.json()
      if (id !== sequence) return
      if (page === 'runtime') return render(result.runtime)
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
  $('refreshRuntime').onclick = () => select('runtime')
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
