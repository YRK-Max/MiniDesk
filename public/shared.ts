export function $(id: string): HTMLElement
export function $<K extends keyof HTMLElementTagNameMap>(
  id: string,
  tag: K
): HTMLElementTagNameMap[K]
export function $(id: string, tag?: string) {
  const el = document.getElementById(id)
  if (!el || (tag && el.localName !== tag)) throw Error('Missing element ' + id)
  return el
}
export function q(selector: string) {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) throw Error('Missing element ' + selector)
  return el
}
export const post = (path: string, body = '') => fetch(path, { method: 'POST', body })
export const socket = (path: string) =>
  new WebSocket(new URL(path, document.baseURI).href.replace(/^http/, 'ws'))
export function send(s: WebSocket | null | undefined, m: object) {
  if (s?.readyState === 1) s.send(JSON.stringify(m))
}
export type Timer = ReturnType<typeof setTimeout>
export type Expired = () => void
export type RequestAction = (
  action: string,
  data: Record<string, unknown>,
  title: string,
  detail: string
) => void
