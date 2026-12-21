import type { Workspace, SessionState } from '../src/auth.cts'
import { bindFiles } from './files.js'
import { $, post } from './shared.js'
import { start, stop, updateDisplay } from './terminal.js'
import { closeView } from './browser.js'
import { bindSecurity, failure } from './security.js'

let active = false,
  deadline = 0,
  lastActivity = 0,
  delay: import('./shared.js').Timer | undefined,
  checking = false
const cover = (on: boolean) => document.documentElement.classList.toggle('covered', on)
function expired() {
  if (!active) return
  active = false
  cover(true)
  stop()
  closeView()
  location.reload()
}
const badge = $('status')
function latency(ms: number) {
  badge.dataset.rtt = Math.round(ms) + ' ms'
  badge.dataset.health = ms < 120 ? 'good' : ms < 300 ? 'fair' : 'slow'
}
let diagnostics: (() => void) | undefined
badge.addEventListener('click', async () => {
  if (!badge.classList.contains('good') || !active) return
  try {
    const { bindDiagnostics } = await import('./diagnostics.js')
    diagnostics ??= bindDiagnostics(latency, expired)
    if (active) diagnostics()
  } catch {
    badge.title = '诊断模块未能加载，请刷新页面。'
  }
})
badge.onkeydown = (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault()
    badge.click()
  }
}
let current: Workspace
function applySettings({ remaining, workspace }: SessionState) {
  if (!active || (workspace.revision || 0) < (current.revision || 0)) return
  deadline = Date.now() + remaining
  if (current.revision === workspace.revision) return
  if (current.terminal !== workspace.terminal) return location.reload()
  if (current.fileRevision !== workspace.fileRevision) $('filePanel', 'dialog').close()
  current = workspace
  if (!workspace.browser && $('chrome', 'button').classList.contains('on'))
    $('hideChrome', 'button').click()
  if (!workspace.files) $('filePanel', 'dialog').close()
  updateDisplay(workspace)
}
async function validate(path = 'check') {
  if (!active || checking) return
  checking = true
  try {
    const started = performance.now()
    const r = await post(path)
    if (r.status === 403) return expired()
    if (!r.ok) throw Error()
    applySettings(await r.json())
    if (!document.hidden) latency(performance.now() - started)
    if (active && !document.hidden) cover(false)
  } catch {
    if (Date.now() >= deadline) cover(true)
    if (active) setTimeout(() => validate(), 3000)
  } finally {
    checking = false
  }
}
function begin({ remaining, workspace }: SessionState) {
  if (active) return
  active = true
  deadline = Date.now() + remaining
  $('settingsTabs').hidden = !workspace.settings
  $('remoteTab', 'button').hidden = !workspace.remoteView
  $('remoteTab', 'button').dataset.readOnly = String(!workspace.remoteControl)
  $('manageFolders', 'button').hidden = !workspace.settings
  current = workspace
  start(workspace)
  cover(document.hidden)
}
// Only actual input extends a session. Server output, tab focus and pings do not.
function activity(e: Event) {
  if (!e.isTrusted || !active || document.hidden || Date.now() >= deadline) return
  const elapsed = Date.now() - lastActivity
  clearTimeout(delay)
  function touch() {
    if (!active || document.hidden) return
    lastActivity = Date.now()
    validate('activity')
  }
  if (elapsed > 10000) touch()
  else delay = setTimeout(touch, Math.min(10000 - elapsed, 800))
}
for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'])
  document.addEventListener(name, activity, { capture: true, passive: true })
document.addEventListener('visibilitychange', () => {
  if (!active) return
  cover(true)
  if (!document.hidden) validate()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted && active) {
    cover(true)
    validate()
  }
})
setInterval(() => {
  if (!active || document.hidden) return
  if (Date.now() >= deadline) {
    cover(true)
    validate()
  }
}, 1000)
bindSecurity(expired, applySettings)
setInterval(() => {
  if (active && !document.hidden) validate()
}, 15000)
bindFiles(expired)
$('login', 'form').onsubmit = async (e) => {
  e.preventDefault()
  const submit = $('login', 'form').querySelector('button')!
  submit.disabled = true
  $('error').textContent = ''
  try {
    const r = await post(
      'login',
      JSON.stringify({
        username: $('username', 'input').value.trim(),
        password: $('key', 'input').value,
      })
    )
    if (r.ok) return begin(await r.json())
    $('error').textContent = failure(r)
  } catch {
    $('error').textContent = '无法连接服务'
  } finally {
    $('key', 'input').value = ''
    submit.disabled = false
  }
}
const checkStarted = performance.now()
post('check')
  .then(async (r) => {
    if (r.ok || r.status === 403) latency(performance.now() - checkStarted)
    if (r.headers.get('X-MiniDesk-Trial') === '1') {
      document.title = 'MiniDesk · 本机试用'
      $('login', 'form').querySelector('h2')!.textContent = '登录试用工作台'
    }
    if (r.ok) return begin(await r.json())
    $('login', 'form').hidden = false
  })
  .catch(() => ($('login', 'form').hidden = false))
$('logout', 'button').onclick = async () => {
  cover(true)
  try {
    const r = await post('logout')
    if (!r.ok && r.status !== 403) throw Error()
    expired()
  } catch {
    cover(false)
    alert('退出未完成，请检查网络并重试。')
  }
}
