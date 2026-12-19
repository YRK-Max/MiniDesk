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
  let revision,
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
    if (page === 'accountSettings') return
    $('saveOptions').disabled = true
    try {
      const r = await post('preferences')
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const result = await r.json()
      if (id !== sequence) return
      if (page === 'runtime') return render(result.runtime)
      const { config, folders, remote, pending } = result
      revision = result.revision
      for (const key of ['deviceName', 'fontSize']) $(key).value = config[key]
      for (const key of numbers) $(key).value = config.security[key]
      for (const [key, field] of Object.entries(switches)) {
        $(field).checked = config[key]
        $(field).disabled = (remote && !config[key]) || (key === 'files' && !folders.length)
      }
      $('folderSummary').textContent =
        (folders.length ? '授权目录 · ' + folders.join('、') : '请先在主机配置中授权下载目录。') +
        (remote ? ' 新增访问权限请在主机上配置。' : '')
      $('pending').textContent =
        (saved ? '已保存。' : '') +
        (pending
          ? '有待生效的修改，请在主机重启 MiniDesk。'
          : '保存后需在主机上重启 MiniDesk 才能生效。')
      $('pending').classList.toggle('changed', pending || saved)
      $('saveOptions').disabled = false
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
    request(
      'configure',
      { config, revision },
      '确认保存设置',
      '重启 MiniDesk 后配置生效，所有设备都需重新登录。'
    )
  }
  return select
}
