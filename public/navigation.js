import { $ } from './shared.js'
export function bindNavigation({
  addr,
  toast,
  chromeSend,
  focusWeb,
  dimensionsChrome,
  getView,
  reconnect,
}) {
  let activeId,
    lastUrl = ''
  function services(list) {
    $('services').replaceChildren()
    $('quick').replaceChildren()
    for (const { port, name, quick } of list) {
      const option = document.createElement('option')
      option.value = port
      option.label = name
      $('services').append(option)
      if (quick) {
        const button = document.createElement('button')
        button.dataset.service = port
        button.textContent = name + ' · ' + port
        $('quick').append(button)
      }
    }
  }
  const engine = $('engine')
  try {
    if (localStorage.getItem('miniDesk.engine') === 'bing') engine.value = 'bing'
  } catch {}
  engine.onchange = () => {
    try {
      localStorage.setItem('miniDesk.engine', engine.value === 'bing' ? 'bing' : 'home')
    } catch {}
    addr.focus()
  }
  $('nav').onsubmit = (e) => {
    e.preventDefault()
    let value = addr.value.trim()
    if (!value) return
    if (value === lastUrl && value.includes('***')) chromeSend('reload')
    else chromeSend('go', { value, engine: engine.value })
    addr.blur()
    focusWeb()
  }
  function searchHelp(url) {
    $('searchHelp').hidden = true
    try {
      const u = new URL(url)
      if (u.origin !== 'https://www.google.com' || !u.pathname.startsWith('/sorry/')) return
      const next = new URL(u.searchParams.get('continue'))
      if (
        next.origin !== 'https://www.google.com' ||
        next.pathname !== '/search' ||
        !next.searchParams.has('q')
      )
        return
      $('searchHelp').hidden = false
      $('retrySearch').onclick = () => {
        addr.value = next.searchParams.get('q')
        addr.focus()
        addr.select()
        toast('选择地址栏左侧的搜索方式，再按回车')
      }
    } catch {}
  }
  $('quick').onclick = (e) => {
    if (e.target.dataset.service) {
      addr.value = e.target.dataset.service
      $('nav').requestSubmit()
    }
  }
  $('startSearch').onclick = () => addr.focus()
  addr.onfocus = () => addr.select()
  addr.onkeydown = (e) => {
    if (e.key === 'Escape') {
      addr.value = lastUrl
      addr.blur()
      focusWeb()
    }
  }
  for (const [id, type] of [
    ['back', 'goBack'],
    ['forward', 'goForward'],
    ['reload', 'reload'],
    ['addTab', 'newTab'],
  ]) {
    $(id).onclick = () => {
      if (getView()?.readyState !== 1) return reconnect()
      chromeSend(type)
      focusWeb()
    }
  }
  function tabs(m) {
    $('welcome').hidden = true
    const bar = $('tabs'),
      scroll = bar.scrollLeft,
      changed = activeId !== m.active
    bar.replaceChildren()
    for (const item of m.list) {
      const wrap = document.createElement('div'),
        tab = document.createElement('button'),
        close = document.createElement('button')
      const url = item.url === 'about:blank' ? '' : item.url
      tab.textContent = item.title || url || '新标签页'
      tab.title = url
      tab.onclick = () => {
        chromeSend('tab', { id: item.id, ...dimensionsChrome() })
        focusWeb()
      }
      close.textContent = '×'
      close.title = '关闭标签页'
      close.onclick = () => chromeSend('closeTab', { id: item.id })
      wrap.append(tab, close)
      bar.append(wrap)
      if (item.id === m.active) {
        wrap.className = 'active'
        lastUrl = url
        searchHelp(url)
        $('welcome').hidden = !!url || !!item.title
        if (changed || document.activeElement !== addr) addr.value = url
        if (changed && !url) addr.focus()
      }
    }
    activeId = m.active
    if (changed)
      bar.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    else bar.scrollLeft = scroll
  }

  return {
    services,
    tabs,
    getTab: () => activeId,
    reset() {
      activeId = null
      lastUrl = ''
      $('tabs').replaceChildren()
    },
  }
}
