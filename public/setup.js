const byId = (id) => document.getElementById(id)
const token = location.hash.slice(1)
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
  if (r.status === 403) throw Error('请使用终端打印的完整初始化链接。')
  const result = await r.json()
  if (!r.ok) throw Error(result.error || '无法初始化，请检查输入。')
  return result
}
function step(second) {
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
  if (password !== byId('repeat').value || password.trim() !== password || password.length < 15) {
    notice.textContent = '请使用相同的密码，至少 15 个字符，首尾不能有空格。'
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
    wizard.reset()
    wizard.replaceChildren()
    const label = document.createElement('h1'),
      link = document.createElement('a')
    label.textContent = '账号已创建'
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
  .then(({ shell, chrome, terminalName, port }) => {
    byId('term').checked = shell
    byId('term').disabled = !shell
    byId('browser').disabled = !chrome
    byId('browser').checked = !shell && chrome
    byId('shellName').textContent = terminalName + ' 终端' + (shell ? '' : ' · 未安装')
    byId('browserName').textContent =
      '独立浏览器' + (chrome ? '' : ' · 未检测到 Chrome 或 Chromium')
    byId('port').value = port
    next.disabled = false
  })
  .catch((e) => (notice.textContent = e.message))
