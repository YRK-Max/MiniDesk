import type { SessionState } from '../src/auth.cts'
import { validPassword, passwordHint } from './password-policy.mjs'
import { bindPreferences } from './preferences.js'
import { $, post } from './shared.js'
function time(value: number) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}
function row(
  container: HTMLElement,
  title: string,
  detail: string,
  label = '',
  action?: (() => void) | null
) {
  const div = document.createElement('div'),
    caption = document.createElement('div'),
    name = document.createElement('strong'),
    description = document.createElement('small')
  div.className = 'securityRow'
  name.textContent = title
  description.textContent = detail
  caption.append(name, description)
  div.append(caption)
  if (action) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = action
    div.append(button)
  }
  container.append(div)
}
function source(s: string) {
  return s === 'unknown' ? '来源未核实' : s
}
export function failure(r: Response) {
  if (r.status === 429)
    return '尝试过于频繁，请在 ' + (Number(r.headers.get('Retry-After')) || 1) + ' 秒后重试。'
  if (r.status === 403) return '用户名或密码错误。'
  if (r.status === 400) return '请检查输入内容。'
  return '服务暂时不可用，请稍后重试。'
}
export function bindSecurity(expired: () => void, applySettings: (state: SessionState) => void) {
  const settings = $('settings', 'dialog'),
    confirm = $('confirmAction', 'dialog'),
    form = $('verifyAction', 'form')
  const tabs = bindPreferences(request, expired)
  let pending: { action: string; data: Record<string, unknown> } | null = null
  async function refresh() {
    $('securityError').textContent = ''
    try {
      const r = await post('security')
      if (r.status === 403) return expired()
      if (!r.ok) throw Error()
      const { username, devices, blocked, events, maxSessions, idleMinutes, sessionHours } =
        await r.json()
      $('securitySummary').textContent =
        username +
        '　·　' +
        devices.length +
        '/' +
        maxSessions +
        ' 台设备　·　空闲 ' +
        idleMinutes +
        ' 分钟自动锁定　·　登录有效期 ' +
        sessionHours +
        ' 小时'
      $('devices').replaceChildren()
      $('revokeOthers', 'button').disabled = devices.length < 2
      for (const d of devices) {
        row(
          $('devices'),
          d.device + (d.current ? ' · 当前设备' : ''),
          source(d.source) + ' · 最近操作 ' + time(d.active),
          '下线',
          d.current
            ? null
            : () => request('revoke', { id: d.id }, '下线设备', d.device + ' · ' + source(d.source))
        )
      }
      $('blocks').textContent = blocked.length ? '' : '暂无受限来源'
      for (const f of blocked)
        row(
          $('blocks'),
          source(f.source),
          f.count + ' 次失败 · ' + time(f.until) + ' 解除',
          '解除',
          () => request('unblock', { source: f.source }, '解除临时限制', source(f.source))
        )
      $('events').replaceChildren()
      for (const e of events)
        row($('events'), e.action, time(e.at) + ' · ' + e.device + ' · ' + source(e.source))
    } catch {
      $('securityError').textContent = '无法读取安全设置，请重试。'
    }
  }
  function request(action: string, data: Record<string, unknown>, title: string, detail: string) {
    pending = { action, data }
    form.reset()
    $('actionTitle').textContent = title
    $('actionInfo').textContent = detail
    $('actionError').textContent = ''
    $('passwordFields').hidden = action !== 'password'
    $('newPassword', 'input').disabled = $('confirmPassword', 'input').disabled =
      action !== 'password'
    $('newPassword', 'input').required = $('confirmPassword', 'input').required =
      action === 'password'
    confirm.showModal()
    $('currentPassword', 'input').focus()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (!pending) return
    const { action, data } = pending,
      button = form.querySelector<HTMLButtonElement>('.primary')!
    const next = $('newPassword', 'input').value
    if (action === 'password') {
      if (!validPassword(next)) {
        $('actionError').textContent = passwordHint
        return
      }
      if (
        next !== $('confirmPassword', 'input').value ||
        next === $('currentPassword', 'input').value
      ) {
        $('actionError').textContent = '两次新密码需一致，且不能与旧密码相同。'
        return
      }
    }
    button.disabled = true
    try {
      const r = await post(
        action,
        JSON.stringify({ ...data, password: $('currentPassword', 'input').value, next })
      )
      if (r.status === 401) return expired()
      if (!r.ok) {
        $('actionError').textContent = r.status === 422 ? (await r.json()).error : failure(r)
        return
      }
      confirm.close()
      if (action === 'password') return expired()
      if (action === 'remote-change') return tabs('remotePanel', true)
      if (action === 'configure') {
        applySettings(await r.json())
        return tabs('options', true)
      }
      await refresh()
    } catch {
      $('actionError').textContent = '请求失败，请检查连接。'
    } finally {
      button.disabled = false
      $('currentPassword', 'input').value = ''
    }
  }
  confirm.onclose = () => {
    form.reset()
    pending = null
  }
  $('security', 'button').onclick = () => {
    tabs('accountSettings')
    settings.showModal()
    refresh()
  }
  $('manageFolders', 'button').onclick = async () => {
    $('filePanel', 'dialog').close()
    settings.showModal()
    await tabs('options')
    if (settings.open) $('folderSettings').scrollIntoView({ block: 'start' })
  }
  $('dismiss', 'button').onclick = () => settings.close()
  $('cancelAction', 'button').onclick = () => confirm.close()
  $('refreshSecurity', 'button').onclick = refresh
  $('revokeOthers', 'button').onclick = () =>
    request('revoke', { id: 'others' }, '注销其他设备', '当前登录将保留。')
  $('changePassword', 'button').onclick = () =>
    request('password', {}, '修改密码', passwordHint + '修改后所有设备均需重新登录。')
}
