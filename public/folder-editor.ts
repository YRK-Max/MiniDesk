import { $ } from './shared.js'
export function folderEditor() {
  const rows = $('folderRows'),
    add = $('addFolder', 'button'),
    toggle = $('allowFiles', 'input')
  let remote: boolean, locked: boolean, initial: string
  function refresh() {
    add.disabled = rows.childElementCount >= 32
    toggle.disabled = locked || !rows.childElementCount
    if (!rows.childElementCount) toggle.checked = false
  }
  function append({ name = '', path = '' }: { name?: string; path?: string }, index?: number) {
    const row = $('folderTemplate', 'template').content.firstElementChild?.cloneNode(true)
    if (!(row instanceof HTMLElement)) throw Error('Missing folder row')
    const [label, dir] = row.querySelectorAll('input')
    label.value = name
    dir.value = path
    if (remote) {
      row.dataset.index = String(index)
      label.readOnly = true
      dir.remove()
    }
    row.querySelector('button')!.onclick = () => {
      row.remove()
      refresh()
    }
    rows.append(row)
    refresh()
    return label
  }
  add.onclick = () => {
    if (remote || add.disabled) return
    append({}).focus()
    if (rows.childElementCount === 1) toggle.checked = true
  }
  function read() {
    const list = [...rows.children]
    if (remote) return { keepRoots: list.map((row) => Number(row.getAttribute('data-index'))) }
    return {
      roots: list.map((row) => {
        const [name, path] = row.querySelectorAll('input')
        return { name: name.value.trim(), path: path.value.trim() }
      }),
    }
  }
  return {
    load(data: import('../src/preferences.cts').Preferences) {
      remote = data.remote
      locked = remote && !data.config.files
      add.hidden = remote
      rows.replaceChildren()
      const dirs = remote ? data.folders.map((name) => ({ name })) : (data.roots ?? [])
      dirs.forEach(append)
      refresh()
      initial = JSON.stringify(read())
      $('folderSummary').textContent =
        (remote
          ? '可在这里撤销授权。新增或编辑目录，请在部署主机打开 http://127.0.0.1:' +
            data.runtime.port +
            '/desk/ 进入工作台设置。'
          : '填写主机上具体文件夹的绝对路径，不支持磁盘根目录。') + '移除授权不会删除文件。'
    },
    changes() {
      const value = read()
      return JSON.stringify(value) === initial ? null : value
    },
  }
}
