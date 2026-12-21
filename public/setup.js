import { validPassword, passwordHint } from './password-policy.mjs'
const byId = (id) => document.getElementById(id)
const key = 'minidesk.setup'
let token = location.hash.slice(1)
try {
  if (token) sessionStorage.setItem(key, token)
  else token = sessionStorage.getItem(key)
} catch {}
function forgetToken() {
  try {
    sessionStorage.removeItem(key)
  } catch {}
}
history.replaceState(null, '', '/')
const wizard = byId('wizard'),
  next = byId('next'),
  back = byId('back'),
  notice = byId('notice')
async function api(path, data = {}) {
  const r = await fetch('/' + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (r.status === 403) {
    forgetToken()
    throw Error('请使用终端打印的完整初始化链接。')
  }
  const result = await r.json()
  if (!r.ok) throw Error(result.error || '无法初始化，请检查输入。')
  return result
}
const portInput = byId('port'),
  statusLine = byId('portStatus')
let timer,
  revision = 0,
  trialMode = false
function previewPort() {
  clearTimeout(timer)
  const current = ++revision
  statusLine.textContent = '正在检查本机端口…'
  timer = setTimeout(async () => {
    const port = Number(portInput.value)
    try {
      const { available } = await api('port', { port })
      if (current !== revision) return
      statusLine.classList.toggle('error', !available)
      statusLine.textContent = available
        ? '可用 · http://127.0.0.1:' + port + '/desk/'
        : '端口已占用或不可用，请更换。'
    } catch (e) {
      if (current === revision) {
        statusLine.classList.add('error')
        statusLine.textContent = e.message
      }
    }
  }, 250)
}
portInput.oninput = previewPort
function step(second) {
  if (second) previewPort()
  byId('account').hidden = second
  byId('features').hidden = back.hidden = !second
  byId('progress').classList.toggle('active', second)
  next.textContent = second ? '创建并启动' : '下一步 →'
  notice.textContent = ''
  byId(second ? 'device' : 'user').focus()
}
back.onclick = () => step(false)
byId('share').onchange = () => {
  byId('directory').hidden = !byId('share').checked
}
wizard.noValidate = true
wizard.onsubmit = async (e) => {
  e.preventDefault()
  notice.textContent = ''
  const second = byId('account').hidden
  for (const input of byId(second ? 'features' : 'account').querySelectorAll('input'))
    if (!input.reportValidity()) return
  const password = byId('secret').value
  if (!validPassword(password)) {
    notice.textContent = passwordHint
    return
  }
  if (password !== byId('repeat').value) {
    notice.textContent = '两次输入的密码不一致。'
    return
  }
  if (!second) return step(true)
  const folder = byId('share').checked ? byId('folder').value : ''
  if (byId('share').checked && !folder) {
    notice.textContent = '请填写完整的分享目录。'
    return
  }
  next.disabled = back.disabled = true
  try {
    const { url } = await api('create', {
      username: byId('user').value,
      password,
      port: Number(byId('port').value),
      deviceName: byId('device').value,
      terminal: byId('term').checked,
      browser: byId('browser').checked,
      folder,
    })
    clearTimeout(timer)
    revision++
    forgetToken()
    wizard.reset()
    wizard.replaceChildren()
    const label = document.createElement('h1'),
      link = document.createElement('a')
    label.textContent = trialMode ? '试用工作台已就绪' : '账号已创建'
    link.href = url
    link.textContent = '打开 MiniDesk →'
    link.className = 'brand'
    wizard.append(label, link)
  } catch (err) {
    notice.textContent = err.message
    next.disabled = back.disabled = false
  }
}
api('info')
  .then(({ shell, chrome, terminalName, port, trial }) => {
    if (trial) {
      trialMode = true
      document.title = 'MiniDesk · 本机试用'
      byId('setupMode').textContent = '本机试用'
      byId('device').value = 'MiniDesk 试用'
      byId('accountHint').textContent =
        '独立账号和浏览器数据，仅限本机。关闭后保留进度，终端仍使用当前系统账号。'
    }
    byId('term').checked = shell
    byId('term').disabled = !shell
    byId('browser').disabled = !chrome
    byId('browser').checked = (!shell || trial) && chrome
    byId('shellName').textContent = terminalName + ' 终端' + (shell ? '' : ' · 未安装')
    byId('browserName').textContent =
      '独立浏览器' + (chrome ? '' : ' · 未检测到 Chrome 或 Chromium')
    byId('port').value = port
    next.disabled = false
  })
  .catch((e) => (notice.textContent = e.message))
