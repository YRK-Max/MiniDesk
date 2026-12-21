import type { Controls } from './browser.js'
import type { BrowserEvent } from '../src/browser/messages.cts'
import { $ } from './shared.js'
export function bindTransfers({ chromeSend, toast, getView }: Controls) {
  let chunks: BlobPart[] = []
  function transfer(label: string, callback: () => void) {
    $('transfer').hidden = false
    $('transferBtn', 'button').textContent = label
    $('transferBtn', 'button').onclick = () => {
      $('transfer').hidden = true
      callback()
    }
  }
  $('cancelTransfer', 'button').onclick = () => {
    $('transfer').hidden = true
  }
  function chooseFile(id: number) {
    const input = $('fileInput', 'input'),
      v = getView()
    if (!v) return
    input.value = ''
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      if (file.size > 20 * 1024 * 1024) return toast('单个文件上限 20 MB')
      toast('正在传输文件…')
      for (let i = 0; i <= file.size; i += 49152) {
        const part = new Uint8Array(await file.slice(i, i + 49152).arrayBuffer())
        while (getView() === v && v.readyState === 1 && v.bufferedAmount > 524288)
          await new Promise((r) => setTimeout(r, 25))
        if (getView() !== v || v.readyState !== 1) return
        const last = i + part.length === file.size
        chromeSend('file', {
          id,
          name: file.name,
          mime: file.type,
          data: btoa(String.fromCharCode(...part)),
          last,
        })
        if (last) break
      }
    }
    input.click()
  }

  function receive(m: BrowserEvent<'choose' | 'download' | 'chunk' | 'saved'>) {
    switch (m.type) {
      case 'choose':
        transfer('从本机选择文件（上限 20 MB）', () => chooseFile(m.id))
        break
      case 'download':
        transfer('下载到本机 · ' + m.name, () => {
          chunks = []
          chromeSend('save', { id: m.id })
        })
        break
      case 'chunk':
        chunks.push(Uint8Array.from(atob(m.data), (ch) => ch.charCodeAt(0)))
        break
      case 'saved': {
        const a = document.createElement('a')
        a.download = m.name
        a.href = URL.createObjectURL(new Blob(chunks))
        chunks = []
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 60000)
        break
      }
    }
  }

  function reset() {
    chunks = []
    $('fileInput', 'input').onchange = $('transferBtn', 'button').onclick = null
  }
  return { receive, reset }
}
