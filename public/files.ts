import type { ListedFile } from '../src/files/listing.cts'
type Responses = { list: ListedFile[]; prepare: { url: string; name: string } }
import { $, post, failure } from './shared.js'
const format = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
const compare = new Intl.Collator('zh-CN', { numeric: true })
function size(bytes: number) {
  const unit = Math.min(4, Math.floor(Math.log2(bytes || 1) / 10))
  return (bytes / 1024 ** unit).toFixed(unit ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit]
}
function button(text: string, click: () => void) {
  const el = document.createElement('button')
  el.textContent = text
  el.onclick = click
  return el
}
export function bindFiles(expired: () => void) {
  const panel = $('filePanel', 'dialog'),
    form = $('fileVerify', 'form'),
    browser = $('fileBrowser'),
    search = $('fileSearch', 'input'),
    order = $('fileOrder', 'select'),
    all = $('fileAll', 'input'),
    save = $('fileSave', 'button'),
    rows = $('fileRows', 'tbody')
  let root = 0,
    parts: string[] = [],
    entries: ListedFile[] = [],
    visible: ListedFile[] = [],
    limit = 200,
    version = 0,
    saving = false
  let listing: AbortController | undefined
  const selected = new Set<string>()
  function note(text: string, error = false) {
    $('fileNote').classList.toggle('error', error)
    $('fileNote').textContent = text
  }
  async function request<K extends keyof Responses>(path: K, data: object): Promise<Responses[K]> {
    const r = await fetch('files/' + path, {
      method: 'POST',
      body: JSON.stringify(data),
      signal: path === 'list' ? listing?.signal : undefined,
    })
    if (r.status === 401) expired()
    if (!r.ok)
      throw Error(
        {
          403: '无权读取，请检查主机的文件与文件夹权限。',
          404: '文件已移动或不存在，请刷新。',
          413: '项目过多，请进入子目录分批下载。',
          429: '请求较多，请稍后再试。',
          504: '读取目录超时。请检查主机上的文件访问授权弹窗或磁盘连接，也可以切换目录。',
        }[r.status] || '无法读取文件，请刷新后重试。'
      )
    return r.json()
  }
  function selection() {
    const count = visible.filter((e) => selected.has(e.name)).length
    all.checked = count > 0 && count === visible.length
    all.indeterminate = count > 0 && !all.checked
    all.disabled = !visible.length || visible.length > 500
    $('fileCount').textContent = visible.length + ' 项 · 已选 ' + selected.size
    save.disabled = saving || !selected.size
    save.textContent = saving ? '准备中…' : '下载所选'
  }
  async function download(names: string[]) {
    if (saving) return
    saving = true
    selection()
    note('正在准备下载…')
    try {
      const job = await request('prepare', { root, parts, names })
      if (!panel.open) return
      const a = document.createElement('a')
      a.href = job.url
      a.download = job.name
      a.click()
      note('已请求下载 ' + job.name + '，请在浏览器下载列表中查看进度。')
    } catch (e) {
      note(e instanceof Error ? e.message : '请求失败', true)
    } finally {
      saving = false
      selection()
    }
  }
  function render(reset = true) {
    if (reset) {
      limit = 200
      $('fileScroll').scrollTop = 0
    }
    const term = search.value.normalize().trim().toLowerCase()
    visible = entries
      .filter((e) => e.name.normalize().toLowerCase().includes(term))
      .sort((a, b) => {
        const rank =
          order.value === 'latest'
            ? b.mtime - a.mtime
            : order.value === 'largest'
              ? b.size - a.size
              : Number(b.dir) - Number(a.dir)
        return rank || compare.compare(a.name, b.name)
      })
    rows.replaceChildren()
    for (const e of visible.slice(0, limit)) {
      const tr = rows.insertRow(),
        box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = selected.has(e.name)
      box.setAttribute('aria-label', '选择 ' + e.name)
      box.onchange = () => {
        if (box.checked && selected.size >= 500) {
          box.checked = false
          return note('最多选择 500 项。', true)
        }
        if (box.checked) selected.add(e.name)
        else selected.delete(e.name)
        selection()
      }
      tr.insertCell().append(box)
      const name = tr.insertCell()
      if (e.dir) {
        const folder = button('📁 ' + e.name, () => load(root, [...parts, e.name]))
        folder.className = 'fileEntry'
        name.append(folder)
      } else name.textContent = e.name
      tr.insertCell().textContent = e.dir ? '—' : size(e.size)
      tr.insertCell().textContent = format.format(e.mtime)
      tr.insertCell().append(button(e.dir ? '打包下载' : '下载', () => download([e.name])))
    }
    $('fileMore', 'button').hidden = visible.length <= limit
    $('fileEmpty').textContent = visible.length
      ? ''
      : term
        ? '没有匹配的文件'
        : '此处没有可下载的文件'
    selection()
  }
  async function load(index: number, path: string[]) {
    const id = ++version
    listing?.abort()
    listing = new AbortController()
    root = index
    parts = path
    entries = []
    selected.clear()
    search.value = ''
    note('')
    render()
    $('fileEmpty').textContent = '正在读取…'
    const roots = [...$('fileRoots').children]
    roots.forEach((b, i) => b.classList.toggle('on', i === index))
    $('filePath').replaceChildren(
      ...[roots[index].textContent, ...parts].map((label, i) =>
        button((i ? ' / ' : '') + label, () => load(index, path.slice(0, i)))
      )
    )
    $('fileUp', 'button').disabled = !path.length
    try {
      const data = await request('list', { root, parts })
      if (id !== version) return
      entries = data
      render()
    } catch (e) {
      if (id === version) {
        $('fileEmpty').textContent = ''
        note(e instanceof Error ? e.message : '请求失败', true)
      }
    }
  }
  async function open() {
    const id = ++version
    note('正在连接…')
    try {
      const r = await post('files/roots')
      if (id !== version) return
      if (r.status === 401) return expired()
      if (r.status === 403) {
        note('')
        form.hidden = false
        $('filePassword', 'input').focus()
        return
      }
      if (!r.ok) throw Error()
      const roots: string[] = await r.json()
      if (id !== version) return
      $('fileRoots').replaceChildren(...roots.map((name, i) => button(name, () => load(i, []))))
      form.hidden = true
      browser.hidden = false
      await load(root, parts)
    } catch {
      note('无法连接文件服务，请关闭后重试。', true)
    }
  }
  $('files', 'button').onclick = () => {
    panel.showModal()
    open()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    const btn = form.querySelector('button')!
    btn.disabled = true
    try {
      const r = await post(
        'files-enable',
        JSON.stringify({ password: $('filePassword', 'input').value })
      )
      if (r.status === 401) return expired()
      if (!r.ok) return note(failure(r), true)
      if (panel.open) await open()
    } catch {
      note('验证失败，请重试。', true)
    } finally {
      btn.disabled = false
      form.reset()
    }
  }
  panel.onclose = () => {
    version++
    listing?.abort()
    form.reset()
    form.hidden = browser.hidden = true
    root = 0
    parts = []
    $('fileRoots').replaceChildren()
    entries = []
    visible = []
    selected.clear()
    rows.replaceChildren()
    $('filePath').replaceChildren()
    search.value = ''
    note('')
  }
  $('fileClose', 'button').onclick = () => panel.close()
  $('fileRefresh', 'button').onclick = () => load(root, parts)
  $('fileUp', 'button').onclick = () => load(root, parts.slice(0, -1))
  $('fileMore', 'button').onclick = () => {
    limit += 200
    render(false)
  }
  search.oninput = order.onchange = () => render()
  all.onchange = () => {
    if (all.checked && new Set([...selected, ...visible.map((e) => e.name)]).size > 500) {
      selection()
      return note('最多选择 500 项。', true)
    }
    for (const e of visible)
      if (all.checked) selected.add(e.name)
      else selected.delete(e.name)
    render(false)
  }
  save.onclick = () => download([...selected])
}
