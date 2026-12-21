import type { SessionState } from '../src/auth.cts'
import { $, failure, post } from './shared.js'

const login = $('login', 'form')
const startup = $('startup')
const label = $('startupText')
const submit = login.querySelector('button')!

// Load the independent UMD bundles only when this workspace has a terminal.
function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.onload = () => resolve()
    script.onerror = reject
    document.head.append(script)
  })
}

async function enter(response: Response, latency: number) {
  login.hidden = true
  label.textContent = '正在加载工作台…'
  startup.hidden = false
  try {
    const state: SessionState = await response.json()
    const started = performance.now()
    const [{ begin }] = await Promise.all([
      import('./app.js'),
      ...(state.workspace.terminal ? ['xterm.js', 'fit.js', 'unicode.js'].map(loadScript) : []),
    ] as const)
    state.remaining -= performance.now() - started
    if (state.remaining <= 0) return location.reload()
    begin(state, latency)
    startup.hidden = true
  } catch {
    label.textContent = '工作台加载失败，请重新加载'
    startup.classList.add('failed')
  }
}

login.onsubmit = async (e) => {
  e.preventDefault()
  if (submit.disabled) return
  submit.disabled = true
  submit.textContent = '正在登录…'
  $('error').textContent = ''
  try {
    const response = await post(
      'login',
      JSON.stringify({
        username: $('username', 'input').value.trim(),
        password: $('key', 'input').value,
      })
    )
    if (response.ok) return enter(response, checkLatency)
    $('error').textContent = failure(response)
  } catch {
    $('error').textContent = '无法连接服务'
  } finally {
    $('key', 'input').value = ''
    submit.disabled = false
    submit.textContent = '进入工作台'
  }
}
let checkLatency = 0
async function check() {
  const started = performance.now()
  try {
    const response = await fetch('check', {
      method: 'POST',
      body: '',
      signal: AbortSignal.timeout(10000),
    })
    checkLatency = performance.now() - started
    if (response.headers.get('X-MiniDesk-Trial') === '1') {
      document.title = 'MiniDesk · 本机试用'
      login.querySelector('h2')!.textContent = '登录试用工作台'
    }
    if (response.ok) return enter(response, checkLatency)
    if (response.status !== 403) $('error').textContent = failure(response)
  } catch {
    $('error').textContent = '未能确认登录状态，请检查网络后重试。'
  }
  startup.hidden = true
  login.hidden = false
}
void check()
