import { $ } from './shared.js'

export function serviceEditor() {
  const rows = $('serviceRows'),
    add = $('addService')
  let reserved
  function refresh() {
    const list = [...rows.children]
    add.disabled = list.length >= 64
    for (const [i, row] of list.entries()) {
      row.querySelector('.up').disabled = i === 0
      row.querySelector('.down').disabled = i === list.length - 1
    }
  }
  function append({ name = '', host = 'localhost', port = '', quick = true } = {}) {
    const row = $('serviceTemplate').content.firstElementChild.cloneNode(true)
    const field = (key) => row.querySelector('[name="' + key + '"]')
    field('name').value = name
    field('host').value = host
    field('port').value = port
    field('quick').checked = quick
    row.querySelector('.remove').onclick = () => {
      row.remove()
      refresh()
    }
    row.querySelector('.up').onclick = () => {
      row.previousElementSibling?.before(row)
      refresh()
    }
    row.querySelector('.down').onclick = () => {
      row.nextElementSibling?.after(row)
      refresh()
    }
    rows.append(row)
    return field('name')
  }
  add.onclick = () => {
    append().focus()
    refresh()
  }
  function load(list, port) {
    reserved = port
    rows.replaceChildren()
    list.forEach(append)
    refresh()
  }
  function read() {
    const result = [],
      ports = new Set()
    for (const row of rows.children) {
      const field = (key) => row.querySelector('[name="' + key + '"]')
      const name = field('name').value.trim(),
        host = field('host').value.trim(),
        port = field('port').valueAsNumber
      let error, invalid
      if (!name) {
        error = '请填写服务名称'
        invalid = 'name'
      } else if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host)) {
        error = '请输入主机名或 IPv4 地址，无需协议和路径'
        invalid = 'host'
      } else if (ports.has(port) || port === reserved) {
        error = port === reserved ? '不能使用 MiniDesk 自身端口' : '服务端口不能重复'
        invalid = 'port'
      }
      if (invalid) {
        const input = field(invalid)
        input.setCustomValidity(error)
        input.reportValidity()
        input.setCustomValidity('')
        return
      }
      ports.add(port)
      result.push({ name, host, port, quick: field('quick').checked })
    }
    return result
  }
  return { load, read }
}
